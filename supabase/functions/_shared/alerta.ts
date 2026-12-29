// Aviso de problema na cobrança: grava em alertas_cobranca (painel ADM) e
// manda e-mail pros admins com recebe_alertas. Nunca lança erro — o aviso não
// pode derrubar a cobrança.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export interface Alerta {
  chave: string;
  tipo: string;
  mensagem: string;
  detalhe?: string;
  trainerId?: string | null;
}

export async function avisarAdmin(svc: any, a: Alerta): Promise<void> {
  try {
    const { data: novo, error } = await svc.from("alertas_cobranca").upsert({
      chave: a.chave, tipo: a.tipo, mensagem: a.mensagem,
      detalhe: a.detalhe ? a.detalhe.slice(0, 1000) : null, trainer_id: a.trainerId || null,
    }, { onConflict: "chave", ignoreDuplicates: true }).select("id").maybeSingle();
    if (error) console.error("[alerta] não gravou:", error);
    else if (!novo) return; // esse problema já foi avisado

    let quem = "";
    if (a.trainerId) {
      const { data: t } = await svc.from("trainers").select("nome, email").eq("id", a.trainerId).maybeSingle();
      if (t) quem = `${t.nome || "Sem nome"} (${t.email})`;
    }
    const { data: admins } = await svc.from("admins").select("email").eq("recebe_alertas", true);
    const para = (admins || []).map((x: any) => x.email);
    const chaveResend = Deno.env.get("RESEND_API_KEY");
    if (!para.length || !chaveResend) return;

    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${chaveResend}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "Elo Fitness <contato@elofitness.com.br>",
        to: para,
        subject: `Cobrança Elo: ${a.mensagem}`.slice(0, 150),
        html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#111827;">
<p><strong>${esc(a.mensagem)}</strong></p>${quem ? `<p>Personal: ${esc(quem)}</p>` : ""}${a.detalhe ? `<p style="color:#6b7280;font-size:13px;">Detalhe técnico: ${esc(a.detalhe.slice(0, 500))}</p>` : ""}
<p><a href="https://app.elofitness.com.br/painel-adm" style="color:#ea580c;">Abrir o painel ADM</a></p></div>`,
      }),
    });
    if (!resp.ok) { console.error("[alerta] e-mail falhou:", resp.status, await resp.text()); return; }
    if (novo) await svc.from("alertas_cobranca").update({ email_enviado: true }).eq("id", novo.id);
  } catch (err) {
    console.error("[alerta] falhou:", err);
  }
}
