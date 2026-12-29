// POST /functions/v1/asaas-webhook
// Recebe eventos de pagamento do Asaas. Endpoint público — verify_jwt
// desligado no deploy (não é uma chamada de um usuário logado no Supabase
// Auth, é o servidor do Asaas chamando direto). Autenticação é o header
// asaas-access-token, configurado igual no Asaas e como secret aqui. Ver
// design em docs/superpowers/specs/2026-09-07-assinatura-asaas-design.md.

import { jsonResponse } from "../_shared/cors.ts";
import { serviceClient } from "../_shared/supabase.ts";
import { asaasFetch } from "../_shared/asaas.ts";
import { avisarAdmin } from "../_shared/alerta.ts";

const WEBHOOK_TOKEN = Deno.env.get("ASAAS_WEBHOOK_TOKEN")!;

function somarUmMes(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

interface Conta { trainerId: string; planoId: string | null }

async function contaDoPagamento(svc: any, payment: any): Promise<Conta | null> {
  const partes = String(payment.externalReference || "").split(":");
  if (partes[0] === "elofitness" && partes[1]) return { trainerId: partes[1], planoId: partes[2] || null };
  // O Asaas não documenta se o externalReference do checkout chega nos
  // pagamentos da assinatura: acha a conta pelo checkout ou assinatura.
  for (const [coluna, valor] of [["asaas_checkout_id", payment.checkoutSession], ["asaas_subscription_id", payment.subscription]]) {
    if (!valor) continue;
    const { data: t, error } = await svc.from("trainers").select("id, asaas_checkout_plano_id").eq(coluna, valor).maybeSingle();
    if (error) throw error;
    if (t) return { trainerId: t.id, planoId: t.asaas_checkout_plano_id };
  }
  return null;
}

async function confirmarPagamento(svc: any, payment: any, conta: Conta): Promise<void> {
  const { error: pagErr } = await svc.from("assinatura_pagamentos").upsert({
    trainer_id: conta.trainerId,
    asaas_payment_id: payment.id,
    valor: payment.value,
    valor_liquido: payment.netValue ?? null,
    status: payment.status,
    data_pagamento: new Date().toISOString().slice(0, 10),
  }, { onConflict: "asaas_payment_id" });
  if (pagErr) throw pagErr;

  // Comissão do afiliado que indicou o profissional (migration 0069).
  // Idempotente por pagamento; falha aqui nunca derruba a ativação.
  const { error: comissaoErr } = await svc.rpc("registrar_comissao_afiliado", { p_asaas_payment_id: payment.id });
  if (comissaoErr) console.error("[asaas-webhook] comissão de afiliado falhou:", comissaoErr);

  const { error } = await svc.from("trainers").update({
    status_assinatura: "ativo",
    assinatura_valida_ate: somarUmMes(),
    asaas_customer_id: payment.customer,
    asaas_subscription_id: payment.subscription,
    plano_id: conta.planoId,
  }).eq("id", conta.trainerId);
  if (error) throw error;
}

async function marcarAtraso(svc: any, payment: any, trainerId: string): Promise<void> {
  const { error } = await svc.from("trainers").update({ status_assinatura: "inadimplente" }).eq("id", trainerId);
  if (error) throw error;
  await avisarAdmin(svc, {
    chave: `atraso:${payment.id}`, tipo: "cobranca_recusada", trainerId,
    mensagem: "A cobrança de um personal não passou (cartão recusado ou vencido)",
    detalhe: `Pagamento ${payment.id}, vencimento ${payment.dueDate}`,
  });
}

// Conferência diária (pg_cron, migration 0081). Cobre o aviso do Asaas que
// não chegou: quem pagou e não foi liberado é liberado aqui.
async function conferirCobrancas(svc: any): Promise<Record<string, number>> {
  const r = { conferidos: 0, liberados: 0, atrasados: 0, erros: 0 };
  const { data: trainers, error } = await svc.from("trainers")
    .select("id, status_assinatura, plano_id, asaas_checkout_id, asaas_checkout_plano_id, asaas_subscription_id")
    .or("asaas_checkout_id.not.is.null,asaas_subscription_id.not.is.null");
  if (error) throw error;
  const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  for (const t of trainers || []) {
    try {
      r.conferidos++;
      let assinatura = t.asaas_subscription_id;
      if (!assinatura) {
        // Cadastrou o cartão e fechou a aba antes de voltar pro app.
        const lista = await asaasFetch(`/payments?checkoutSession=${encodeURIComponent(t.asaas_checkout_id)}&limit=10`);
        const p = (lista.data || []).find((x: any) => x.subscription && !x.deleted);
        if (!p) continue; // abriu o checkout e desistiu
        assinatura = p.subscription;
        const { error: e } = await svc.from("trainers")
          .update({ asaas_subscription_id: p.subscription, asaas_customer_id: p.customer }).eq("id", t.id);
        if (e) throw e;
      }

      const pagamentos = ((await asaasFetch(`/payments?subscription=${encodeURIComponent(assinatura)}&limit=10`)).data || [])
        .filter((p: any) => !p.deleted)
        .sort((a: any, b: any) => (a.dueDate < b.dueDate ? 1 : -1));
      const ultimoPago = pagamentos.find((p: any) => ["CONFIRMED", "RECEIVED"].includes(p.status));
      if (ultimoPago) {
        const { data: registrado, error: e } = await svc.from("assinatura_pagamentos")
          .select("id").eq("asaas_payment_id", ultimoPago.id).maybeSingle();
        if (e) throw e;
        if (!registrado) {
          await confirmarPagamento(svc, ultimoPago, { trainerId: t.id, planoId: t.asaas_checkout_plano_id || t.plano_id });
          r.liberados++;
          await avisarAdmin(svc, {
            chave: `recuperado:${ultimoPago.id}`, tipo: "pagamento_recuperado", trainerId: t.id,
            mensagem: "Um pagamento não tinha chegado no app; o plano já foi liberado automaticamente",
            detalhe: `Pagamento ${ultimoPago.id}. Vale conferir o webhook no Asaas.`,
          });
          continue;
        }
      }

      const vencido = pagamentos.find((p: any) => p.status === "OVERDUE" && (!ultimoPago || p.dueDate > ultimoPago.dueDate));
      if (vencido) {
        r.atrasados++;
        if (t.status_assinatura !== "inadimplente") await marcarAtraso(svc, vencido, t.id);
        continue;
      }
      const parado = pagamentos.find((p: any) => p.status === "PENDING" && p.dueDate < ontem);
      if (parado) {
        r.atrasados++;
        await avisarAdmin(svc, {
          chave: `parado:${parado.id}`, tipo: "cobranca_parada", trainerId: t.id,
          mensagem: "Uma cobrança passou da data e o Asaas ainda não cobrou",
          detalhe: `Pagamento ${parado.id}, vencimento ${parado.dueDate}`,
        });
      }
    } catch (err) {
      r.erros++;
      console.error("[conferência] falhou pra", t.id, err);
      await avisarAdmin(svc, {
        chave: `conferencia:${t.id}:${new Date().toISOString().slice(0, 10)}`, tipo: "conferencia_falhou", trainerId: t.id,
        mensagem: "Não foi possível conferir a cobrança de um personal no Asaas", detalhe: String(err),
      });
    }
  }
  return r;
}

Deno.serve(async (req) => {
  const senhaConferencia = req.headers.get("x-elo-conferencia");
  if (senhaConferencia) {
    const svc = serviceClient();
    const { data: s } = await svc.from("segredos_internos").select("valor").eq("nome", "conferencia_cobranca").maybeSingle();
    if (!s || s.valor !== senhaConferencia) return jsonResponse({ error: "Não autorizado." }, 401);
    try {
      return jsonResponse(await conferirCobrancas(svc));
    } catch (err) {
      console.error("[conferência] falhou:", err);
      await avisarAdmin(svc, {
        chave: `conferencia:geral:${new Date().toISOString().slice(0, 10)}`, tipo: "conferencia_falhou",
        mensagem: "A conferência diária das cobranças falhou", detalhe: String(err),
      });
      return jsonResponse({ error: "Conferência falhou." }, 500);
    }
  }
  if (req.headers.get("asaas-access-token") !== WEBHOOK_TOKEN) {
    return jsonResponse({ error: "Token inválido." }, 401);
  }

  let pagamentoId: string | null = null;
  try {
    const body = await req.json().catch(() => ({}));

    // Produtos digitais (migration 0068). CHECKOUT_PAID chega com o id do
    // checkout que gravamos em compras_produto; PAYMENT_* chega com o
    // externalReference "elofitness-produto:<compra_id>" e é revalidado
    // buscando o pagamento direto na API do Asaas. Os dois caminhos caem
    // na mesma RPC idempotente — evento repetido não libera duas vezes.
    if (body.event === "CHECKOUT_PAID" && body.checkout && body.checkout.id) {
      const svc = serviceClient();
      const { data: compra } = await svc.from("compras_produto")
        .select("id").eq("asaas_checkout_id", body.checkout.id).maybeSingle();
      if (!compra) return jsonResponse({ ignored: true });
      const { data, error } = await svc.rpc("confirmar_compra_produto", { p_compra: compra.id });
      if (error) throw error;
      return jsonResponse({ ok: true, produto: data });
    }

    if (["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(body.event) && body.payment && body.payment.id
        && String(body.payment.externalReference || "").startsWith("elofitness-produto:")) {
      pagamentoId = body.payment.id;
      const payment = await asaasFetch(`/payments/${body.payment.id}`);
      const ref = String(payment.externalReference || "");
      if (!ref.startsWith("elofitness-produto:") || !["CONFIRMED", "RECEIVED", "RECEIVED_IN_CASH"].includes(payment.status)) {
        return jsonResponse({ ignored: true });
      }
      const compraId = ref.split(":")[1];
      const { data, error } = await serviceClient().rpc("confirmar_compra_produto", {
        p_compra: compraId, p_payment_id: payment.id, p_valor: payment.value,
      });
      if (error) throw error;
      // Líquido (depois da taxa do Asaas) — é o que precisa ser repassado.
      if (payment.netValue != null) {
        await serviceClient().from("compras_produto").update({ valor_liquido: payment.netValue }).eq("id", compraId);
      }
      return jsonResponse({ ok: true, produto: data });
    }

    const eventosConfirmacao = ["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"];
    const eventosAtraso = ["PAYMENT_OVERDUE"];
    if (!body.payment || !body.payment.id || (!eventosConfirmacao.includes(body.event) && !eventosAtraso.includes(body.event))) {
      return jsonResponse({ ignored: true });
    }

    pagamentoId = body.payment.id;
    const payment = await asaasFetch(`/payments/${body.payment.id}`);
    const svc = serviceClient();
    const conta = await contaDoPagamento(svc, payment);
    if (!conta) {
      return jsonResponse({ ignored: true }); // evento de outro produto na mesma conta Asaas
    }
    if (eventosConfirmacao.includes(body.event)) await confirmarPagamento(svc, payment, conta);
    else await marcarAtraso(svc, payment, conta.trainerId);

    return jsonResponse({ ok: true });
  } catch (err) {
    console.error("[asaas-webhook] falhou:", err);
    if (pagamentoId) {
      await avisarAdmin(serviceClient(), {
        chave: `webhook:${pagamentoId}`, tipo: "webhook_falhou",
        mensagem: "O app não conseguiu processar um aviso de pagamento do Asaas",
        detalhe: `Pagamento ${pagamentoId}: ${String(err)}`,
      });
    }
    return jsonResponse({ error: "Erro ao processar webhook." }, 500);
  }
});
