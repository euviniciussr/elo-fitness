// POST /functions/v1/asaas-webhook
// Recebe eventos de pagamento do Asaas. Endpoint público — verify_jwt
// desligado no deploy (não é uma chamada de um usuário logado no Supabase
// Auth, é o servidor do Asaas chamando direto). Autenticação é o header
// asaas-access-token, configurado igual no Asaas e como secret aqui. Ver
// design em docs/superpowers/specs/2026-09-07-assinatura-asaas-design.md.

import { jsonResponse } from "../_shared/cors.ts";
import { serviceClient } from "../_shared/supabase.ts";
import { asaasFetch } from "../_shared/asaas.ts";

const WEBHOOK_TOKEN = Deno.env.get("ASAAS_WEBHOOK_TOKEN")!;

function somarUmMes(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

Deno.serve(async (req) => {
  if (req.headers.get("asaas-access-token") !== WEBHOOK_TOKEN) {
    return jsonResponse({ error: "Token inválido." }, 401);
  }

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

    const payment = await asaasFetch(`/payments/${body.payment.id}`);
    const ref = String(payment.externalReference || "");
    const partes = ref.split(":");
    const svc = serviceClient();
    let trainerId: string | null = null;
    let planoId: string | null = null;
    if (partes[0] === "elofitness" && partes[1]) {
      trainerId = partes[1];
      planoId = partes[2] || null;
    } else {
      // O Asaas não documenta se o externalReference do checkout chega nos
      // pagamentos da assinatura: acha a conta pelo checkout ou assinatura.
      for (const [coluna, valor] of [["asaas_checkout_id", payment.checkoutSession], ["asaas_subscription_id", payment.subscription]]) {
        if (trainerId || !valor) continue;
        const { data: t, error } = await svc.from("trainers").select("id, asaas_checkout_plano_id").eq(coluna, valor).maybeSingle();
        if (error) throw error;
        if (t) { trainerId = t.id; planoId = t.asaas_checkout_plano_id; }
      }
    }
    if (!trainerId) {
      return jsonResponse({ ignored: true }); // evento de outro produto na mesma conta Asaas
    }

    if (eventosConfirmacao.includes(body.event)) {
      await svc.from("assinatura_pagamentos").upsert({
        trainer_id: trainerId,
        asaas_payment_id: payment.id,
        valor: payment.value,
        valor_liquido: payment.netValue ?? null,
        status: payment.status,
        data_pagamento: new Date().toISOString().slice(0, 10),
      }, { onConflict: "asaas_payment_id" });

      // Comissão do afiliado que indicou o profissional (migration 0069).
      // Idempotente por pagamento; falha aqui nunca derruba a ativação.
      const { error: comissaoErr } = await svc.rpc("registrar_comissao_afiliado", { p_asaas_payment_id: payment.id });
      if (comissaoErr) console.error("[asaas-webhook] comissão de afiliado falhou:", comissaoErr);

      await svc.from("trainers").update({
        status_assinatura: "ativo",
        assinatura_valida_ate: somarUmMes(),
        asaas_customer_id: payment.customer,
        asaas_subscription_id: payment.subscription,
        plano_id: planoId,
      }).eq("id", trainerId);
    } else {
      await svc.from("trainers").update({ status_assinatura: "inadimplente" }).eq("id", trainerId);
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    console.error("[asaas-webhook] falhou:", err);
    return jsonResponse({ error: "Erro ao processar webhook." }, 500);
  }
});
