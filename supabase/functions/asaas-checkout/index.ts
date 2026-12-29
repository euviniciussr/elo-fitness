// POST /functions/v1/asaas-checkout
// Gera o link de checkout hospedado do Asaas pra um trainer assinar um dos
// planos em planos_assinatura. Chamado autenticado (JWT do trainer) do
// frontend (assinatura.html). Ver design em
// docs/superpowers/specs/2026-09-07-assinatura-asaas-design.md.
//
// Regra do teste grátis: quem assina dentro dos 30 dias só é cobrado quando
// eles acabam. Quem já passou dos 30 dias (inclusive quem ficou no plano
// grátis de até 5 alunos) é cobrado no dia seguinte.
//
// { acao: "confirmar" } — chamado na volta do checkout: confere no Asaas se
// o cartão foi cadastrado e grava a assinatura na conta.

import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { callerClient, serviceClient } from "../_shared/supabase.ts";
import { asaasFetch } from "../_shared/asaas.ts";
import { avisarAdmin } from "../_shared/alerta.ts";

function amanha(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

// Assinatura já registrada ainda vale no Asaas? (cancelada/removida = pode
// assinar de novo)
async function assinaturaViva(id: string): Promise<boolean> {
  try {
    const s = await asaasFetch(`/subscriptions/${id}`);
    return !s.deleted && s.status === "ACTIVE";
  } catch (err) {
    if (String(err).includes("(404)")) return false;
    throw err;
  }
}

// Cobrança da assinatura criada pelo checkout (só existe depois que o cartão
// foi cadastrado).
async function pagamentoDoCheckout(checkoutId: string | null): Promise<any> {
  if (!checkoutId) return null;
  const lista = await asaasFetch(`/payments?checkoutSession=${encodeURIComponent(checkoutId)}&limit=10`);
  return (lista.data || []).find((p: any) => p.subscription && !p.deleted) || null;
}

async function gravarAssinatura(userId: string, pagamento: any): Promise<void> {
  const { error } = await serviceClient().from("trainers")
    .update({ asaas_subscription_id: pagamento.subscription, asaas_customer_id: pagamento.customer }).eq("id", userId);
  if (error) throw error;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  let trainerId: string | null = null;
  try {
    const body = await req.json().catch(() => ({}));
    if (body.acao === "confirmar") return await confirmar(req);
    const { plano_id, cpf_cnpj, successUrl, cancelUrl, expiredUrl } = body;
    if (!plano_id || !cpf_cnpj || !successUrl || !cancelUrl || !expiredUrl) {
      return jsonResponse({ error: "Campos obrigatórios: plano_id, cpf_cnpj, successUrl, cancelUrl, expiredUrl." }, 400);
    }

    const supabase = callerClient(req);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return jsonResponse({ error: "Não autenticado." }, 401);
    trainerId = user.id;

    const { data: trainer } = await supabase.from("trainers")
      .select("status_assinatura, trial_termina_em, asaas_subscription_id, asaas_checkout_id").eq("id", user.id).single();
    if (!trainer) return jsonResponse({ error: "Trainer não encontrado." }, 404);

    const { data: plano } = await supabase.from("planos_assinatura").select("nome, valor").eq("id", plano_id).eq("ativo", true).single();
    if (!plano || Number(plano.valor) <= 0) return jsonResponse({ error: "Plano inválido." }, 400);

    // Uma segunda assinatura não substitui a primeira no Asaas: as duas
    // cobrariam o cartão todo mês.
    // A pessoa pode ter cadastrado o cartão e fechado a aba antes de voltar
    // pra tela de sucesso, então confere também o último checkout no Asaas.
    let jaAssinou = false;
    if (["trial", "ativo"].includes(trainer.status_assinatura)) {
      jaAssinou = !!trainer.asaas_subscription_id && await assinaturaViva(trainer.asaas_subscription_id);
      if (!jaAssinou) {
        const pagamento = await pagamentoDoCheckout(trainer.asaas_checkout_id);
        if (pagamento && await assinaturaViva(pagamento.subscription)) {
          await gravarAssinatura(user.id, pagamento);
          jaAssinou = true;
        }
      }
    }
    if (jaAssinou) {
      return jsonResponse({ aviso: "Você já tem uma assinatura com cartão cadastrado. Pra trocar de plano, fale com o suporte da Elo — assim você não é cobrado duas vezes." });
    }

    const primeiraCobranca = trainer.status_assinatura === "trial" && trainer.trial_termina_em > amanha()
      ? trainer.trial_termina_em : amanha();

    await supabase.from("trainers").update({ cpf_cnpj }).eq("id", user.id);

    const checkout = await asaasFetch("/checkouts", {
      method: "POST",
      body: JSON.stringify({
        billingTypes: ["CREDIT_CARD"],
        chargeTypes: ["RECURRENT"],
        minutesToExpire: 60,
        callback: { successUrl, cancelUrl, expiredUrl },
        items: [{ name: `Elo Fitness · ${plano.nome}`.slice(0, 30), description: "Assinatura Elo Fitness", value: plano.valor, quantity: 1 }],
        // Sem customerData: em produção o Asaas exige endereço e telefone
        // completos quando ele é enviado. Sem ele, o próprio checkout pede os
        // dados ao pagador.
        subscription: { cycle: "MONTHLY", nextDueDate: primeiraCobranca },
        externalReference: `elofitness:${user.id}:${plano_id}`,
      }),
    });

    // Campos travados pro próprio usuário (lock_trainer_billing_fields).
    const { error: erroVinculo } = await serviceClient().from("trainers")
      .update({ asaas_checkout_id: checkout.id, asaas_checkout_plano_id: plano_id }).eq("id", user.id);
    if (erroVinculo) throw erroVinculo;

    return jsonResponse({ link: checkout.link, primeira_cobranca: primeiraCobranca });
  } catch (err) {
    console.error("[asaas-checkout] falhou:", err);
    // Só de quem está logado, e uma vez por dia por pessoa.
    if (trainerId) {
      await avisarAdmin(serviceClient(), {
        chave: `checkout:${trainerId}:${new Date().toISOString().slice(0, 10)}`, tipo: "checkout_falhou", trainerId,
        mensagem: "Um personal tentou assinar e o link de pagamento falhou", detalhe: String(err),
      });
    }
    return jsonResponse({ error: "Não foi possível gerar o checkout." }, 500);
  }
});

async function confirmar(req: Request): Promise<Response> {
  const { data: { user } } = await callerClient(req).auth.getUser();
  if (!user) return jsonResponse({ error: "Não autenticado." }, 401);
  const { data: trainer } = await serviceClient().from("trainers").select("asaas_checkout_id").eq("id", user.id).maybeSingle();
  const pagamento = await pagamentoDoCheckout(trainer ? trainer.asaas_checkout_id : null);
  if (!pagamento) return jsonResponse({ cadastrado: false });

  await gravarAssinatura(user.id, pagamento);
  return jsonResponse({ cadastrado: true, primeira_cobranca: pagamento.dueDate });
}
