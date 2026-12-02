// POST /functions/v1/admin-sincronizar-liquido
// Só admin. Preenche valor_liquido (netValue do Asaas) nas vendas de produto
// e mensalidades confirmadas que ainda não têm — pagamentos de antes da
// migration 0076 ou confirmados só pelo CHECKOUT_PAID (sem o pagamento).

import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { callerClient, serviceClient } from "../_shared/supabase.ts";
import { asaasFetch } from "../_shared/asaas.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = callerClient(req);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return jsonResponse({ error: "Não autenticado." }, 401);
    const { data: caller } = await supabase.from("admins").select("id").eq("id", user.id).maybeSingle();
    if (!caller) return jsonResponse({ error: "Apenas admin pode fazer isso." }, 403);

    const svc = serviceClient();
    let atualizados = 0;

    const { data: compras } = await svc.from("compras_produto")
      .select("id, asaas_payment_id, asaas_checkout_id").eq("status", "pago").is("valor_liquido", null).limit(50);
    for (const c of compras || []) {
      try {
        let pag: any = null;
        if (c.asaas_payment_id) pag = await asaasFetch(`/payments/${c.asaas_payment_id}`);
        else {
          // Pago pelo Checkout (CHECKOUT_PAID) não traz o id do pagamento:
          // busca pela sessão do checkout; senão pelo externalReference.
          const pago = (p: any) => ["CONFIRMED", "RECEIVED", "RECEIVED_IN_CASH"].includes(p.status);
          if (c.asaas_checkout_id) {
            const porCheckout = await asaasFetch(`/payments?checkoutSession=${encodeURIComponent(c.asaas_checkout_id)}`);
            pag = (porCheckout.data || []).find(pago) || null;
          }
          if (!pag) {
            const porRef = await asaasFetch(`/payments?externalReference=${encodeURIComponent("elofitness-produto:" + c.id)}`);
            pag = (porRef.data || []).find(pago) || null;
          }
        }
        if (pag && pag.netValue != null) {
          await svc.from("compras_produto").update({ valor_liquido: pag.netValue, asaas_payment_id: c.asaas_payment_id || pag.id }).eq("id", c.id);
          atualizados++;
        }
      } catch (e) { console.error("[admin-sincronizar-liquido] compra", c.id, e); }
    }

    const { data: mens } = await svc.from("assinatura_pagamentos")
      .select("asaas_payment_id").in("status", ["CONFIRMED", "RECEIVED", "RECEIVED_IN_CASH"]).is("valor_liquido", null).limit(50);
    for (const m of mens || []) {
      try {
        const pag = await asaasFetch(`/payments/${m.asaas_payment_id}`);
        if (pag && pag.netValue != null) {
          await svc.from("assinatura_pagamentos").update({ valor_liquido: pag.netValue }).eq("asaas_payment_id", m.asaas_payment_id);
          atualizados++;
        }
      } catch (e) { console.error("[admin-sincronizar-liquido] mensalidade", m.asaas_payment_id, e); }
    }

    return jsonResponse({ ok: true, atualizados });
  } catch (err) {
    console.error("[admin-sincronizar-liquido] falhou:", err);
    return jsonResponse({ error: "Erro ao sincronizar." }, 500);
  }
});
