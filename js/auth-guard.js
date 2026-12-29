// Páginas que são a área do ALUNO — tudo que carrega auth-guard.js e não
// está nessa lista é área exclusiva do personal.
// Sem extensão: em produção as URLs são servidas sem `.html` (cleanUrls no
// vercel.json); `paginaAtual()` normaliza os dois formatos.
const PAGINAS_ALUNO = ['app-aluno', 'anamnese', 'conversa'];

function paginaAtual() {
  return location.pathname.split('/').pop().replace(/\.html$/, '');
}

(async function () {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (!session) {
    window.location.href = 'login.html';
    return;
  }
  const bloqueado = await bloquearAcessoForaDoPerfil(session.user.id);
  if (bloqueado) return;
  if (paginaAtual() !== 'assinatura') {
    aplicarBloqueioAssinatura(session.user.id);
  }
})();

// O toggle "Sou Personal / Sou Aluno" no login.html é só de UI — decide pra
// onde mandar o usuário depois de logar, mas não é verificado em lugar
// nenhum. Sem essa checagem aqui, um aluno que loga com o toggle errado (ou
// entra direto pela URL de uma página do personal) fica com a página
// carregando normalmente, mesmo sem nenhum dado dele ali. `trainers.id =
// auth.uid()` é a única fonte de verdade de "isso é uma conta de personal"
// (ver supabase/migrations/0001_init.sql) — nunca o que a pessoa escolheu
// na tela de login.
//
// Área do aluno: exige cadastro de aluno (0059 — contas_aluno ou vínculo em
// clientes). Ser personal não libera a área do aluno sozinho: o personal
// faz o cadastro de aluno pelo login ("Entrar como aluno").
async function bloquearAcessoForaDoPerfil(userId) {
  const pagina = paginaAtual();
  const isPaginaAluno = PAGINAS_ALUNO.includes(pagina);
  if (isPaginaAluno) {
    const { data: cad, error: cadError } = await supabaseClient.rpc('meus_cadastros');
    if (cadError || !cad || cad.aluno) return false;
    window.location.replace(cad.personal ? 'dashboard.html' : 'login.html');
    return true;
  }
  const { data: trainer, error } = await supabaseClient.from('trainers').select('id').eq('id', userId).maybeSingle();
  // Uma falha de rede/API aqui não pode ser lida como "não é trainer" — isso
  // chutaria um profissional de verdade pra fora do próprio dashboard numa
  // instabilidade momentânea. Só bloqueia numa resposta definitiva (sem
  // erro) confirmando que não existe linha em trainers pra essa conta.
  if (error) return false;
  if (!trainer && !isPaginaAluno) {
    window.location.replace('app-aluno.html');
    return true;
  }
  if (trainer) { vincularAfiliadoPendente(); registrarAcessoTrainer(); }
  return false;
}

// Último acesso do personal (painel ADM, migration 0075). O servidor só
// grava 1x por hora; aqui evita até a chamada repetida a cada página.
function registrarAcessoTrainer() {
  try {
    const ult = Number(localStorage.getItem('elo_ultimo_acesso_reg') || 0);
    if (Date.now() - ult < 60 * 60 * 1000) return;
    localStorage.setItem('elo_ultimo_acesso_reg', String(Date.now()));
  } catch (e) {}
  supabaseClient.rpc('registrar_acesso_trainer').then(function () {}, function () {});
}

// Link de afiliado (/r/<codigo>, indicacao.html) guarda o código neste
// navegador. No primeiro acesso ao painel de personal, grava o vínculo — o
// servidor decide se vale (conta nova, uma vez só, sem autoindicação,
// migration 0069). Resposta definitiva limpa o código; falha de rede mantém
// pra tentar de novo na próxima página.
async function vincularAfiliadoPendente() {
  let ref = null;
  try { ref = JSON.parse(localStorage.getItem('elo_ref') || 'null'); } catch (e) {}
  if (!ref || !ref.codigo) return;
  if (!ref.em || Date.now() - ref.em > 60 * 86400000) { localStorage.removeItem('elo_ref'); return; }
  const { error } = await supabaseClient.rpc('vincular_afiliado', { p_codigo: ref.codigo });
  if (!error) localStorage.removeItem('elo_ref');
}

document.addEventListener('click', function (e) {
  const link = e.target.closest && e.target.closest('a[href="login.html"]');
  if (!link) return;
  e.preventDefault();
  supabaseClient.auth.signOut().finally(function () {
    window.location.href = 'login.html';
  });
}, true);

// Assinatura: 30 dias de trial (avisa nos 3 últimos) + 3 dias de tolerância,
// depois bloqueia escrita.
// Some silenciosamente pra qualquer sessão que não seja de um trainer
// (ex: app-aluno.html, onde quem loga é o cliente, não o profissional).
async function aplicarBloqueioAssinatura(userId) {
  const { data: trainer } = await supabaseClient
    .from('trainers')
    .select('status_assinatura, trial_termina_em, assinatura_valida_ate, asaas_subscription_id, plano_id, planos_assinatura(valor)')
    .eq('id', userId)
    .maybeSingle();
  if (!trainer || trainer.status_assinatura === 'isento') return;
  // Este script roda no <head>: resposta rápida pode chegar antes do <body>
  // existir, e aí nem aviso nem bloqueio apareceriam.
  if (!document.body) await new Promise(function (ok) { document.addEventListener('DOMContentLoaded', ok, { once: true }); });
  // Plano de R$0 (o "Grátis até 5 alunos") é permanente — sem data de
  // vencimento pra checar, igual isento. O limite de alunos em si é
  // reforçado em adicionar-aluno.html via planos_assinatura.limite_alunos.
  if (trainer.planos_assinatura && Number(trainer.planos_assinatura.valor) === 0) return;

  const baseStr = trainer.assinatura_valida_ate || trainer.trial_termina_em;
  if (!baseStr) return;

  const hojeStr = dataLocalStr();
  const limiteStr = somarDias(baseStr, 3);

  // Em teste com cartão já cadastrado: a cobrança cai sozinha no fim do
  // teste, não faz sentido pedir pra assinar de novo.
  const testeComCartao = trainer.status_assinatura === 'trial' && !!trainer.asaas_subscription_id;

  if (hojeStr <= baseStr) {
    const faltam = diffDias(hojeStr, baseStr);
    if (trainer.status_assinatura === 'trial' && !testeComCartao && faltam <= 3) mostrarAvisoFimDoTeste(faltam);
    return;
  }

  if (hojeStr <= limiteStr) {
    if (testeComCartao) return;
    mostrarAvisoAssinatura(diffDias(hojeStr, limiteStr));
    return;
  }

  // Trial vencido (+ 3 dias de aviso) e nunca escolheu plano nenhum: cai
  // no plano permanente grátis em vez de ser bloqueado. Quem já tinha
  // um plano pago e ficou inadimplente (pagamento falhou) não entra aqui
  // porque status_assinatura já não é mais 'trial' nesse caso.
  if (trainer.status_assinatura === 'trial') {
    const { error } = await supabaseClient.functions.invoke('ativar-plano-gratis');
    if (!error) {
      mostrarAvisoPlanoGratis();
      return;
    }
  }

  bloquearEdicao();
}

function dataLocalStr(d) {
  d = d || new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function somarDias(dataStr, dias) {
  const [y, m, d] = dataStr.split('-').map(Number);
  return dataLocalStr(new Date(y, m - 1, d + dias));
}

function diffDias(deStr, ateStr) {
  const [y1, m1, d1] = deStr.split('-').map(Number);
  const [y2, m2, d2] = ateStr.split('-').map(Number);
  const ms = new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1);
  return Math.max(0, Math.round(ms / 86400000));
}

// Banner é position:fixed (fica por cima da página em vez de empurrar
// scroll), então sem isso ele tampa o topo do conteúdo por baixo dele.
// Compensa com padding-top no body do tamanho real do banner renderizado
// (varia com quebra de linha em telas estreitas) e recalcula no resize.
function inserirBannerFixo(banner) {
  // No celular as páginas forçam display:block em todo div do body que não
  // comece com "pf-", e o botão do aviso cobria o texto.
  banner.className = 'pf-aviso-assinatura';
  document.body.prepend(banner);
  const ajustar = () => { document.body.style.paddingTop = banner.offsetHeight + 'px'; };
  ajustar();
  window.addEventListener('resize', ajustar);
}

function mostrarAvisoAssinatura(diasRestantes) {
  const banner = document.createElement('div');
  banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#f97316;color:#fff;padding:10px 16px;font:600 13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;';
  banner.innerHTML = '<span>Seu período de teste terminou. Faltam ' + diasRestantes + ' dia(s) pra sua conta ser bloqueada.</span>'
    + '<a href="assinatura.html" style="background:#fff;color:#ea580c;border-radius:8px;padding:6px 14px;font-weight:700;font-size:13px;">Assinar agora</a>';
  inserirBannerFixo(banner);
}

function mostrarAvisoFimDoTeste(faltam) {
  const quando = faltam === 0 ? 'hoje' : faltam === 1 ? 'amanhã' : 'em ' + faltam + ' dias';
  const banner = document.createElement('div');
  banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#1e2633;color:#e5e9f0;padding:10px 16px;font:600 13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:flex;align-items:center;justify-content:center;gap:14px;flex-wrap:wrap;';
  banner.innerHTML = '<span>Seu teste grátis termina ' + quando + '. Com até 5 alunos você continua de graça; acima disso, escolha um plano.</span>'
    + '<a href="assinatura.html" style="background:#f97316;color:#fff;border-radius:8px;padding:6px 14px;font-weight:700;font-size:13px;">Ver planos</a>';
  inserirBannerFixo(banner);
}

function mostrarAvisoPlanoGratis() {
  const banner = document.createElement('div');
  banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#1e2633;color:#e5e9f0;padding:10px 16px;font:600 13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;';
  banner.innerHTML = '<span>Você está no plano grátis (até 5 alunos).</span>'
    + '<a href="assinatura.html" style="background:#f97316;color:#fff;border-radius:8px;padding:6px 14px;font-weight:700;font-size:13px;">Ver planos pagos</a>';
  inserirBannerFixo(banner);
}

function bloquearEdicao() {
  const banner = document.createElement('div');
  banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#dc2626;color:#fff;padding:10px 16px;font:600 13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;';
  banner.innerHTML = '<span>Sua assinatura está pendente. Você continua vendo seus dados, mas não consegue criar ou editar nada até assinar.</span>'
    + '<a href="assinatura.html" style="background:#fff;color:#dc2626;border-radius:8px;padding:6px 14px;font-weight:700;font-size:13px;">Assinar agora</a>';
  inserirBannerFixo(banner);

  const style = document.createElement('style');
  style.textContent = 'body.assinatura-bloqueada input, body.assinatura-bloqueada textarea, body.assinatura-bloqueada select { pointer-events:none !important; opacity:.5 !important; }';
  document.head.appendChild(style);
  document.body.classList.add('assinatura-bloqueada');
}
