// Chat na página inicial, estilo Facebook.
//   PC: barra "Mensagens" no canto inferior direito. O personal abre a lista
//       de conversas e cada aluno vira uma janelinha ao lado (até 2). O aluno
//       abre direto a janelinha com o personal.
//   Celular: botão redondo flutuante acima da barra de baixo, que abre o
//       chat em tela cheia (mensagens.html / conversa.html).
// Depende de js/chat.js (ChatConversa). A página define antes:
//   <script>window.CHAT_DOCK_LADO = 'trainer';</script>   // ou 'aluno'
(function () {
  const LADO = window.CHAT_DOCK_LADO === 'aluno' ? 'aluno' : 'trainer';
  const PAGINA_CHEIA = LADO === 'trainer' ? 'mensagens.html' : 'conversa.html';
  const MAX_JANELAS = 2;
  const I = ChatConversa.ICONES;
  const esc = ChatConversa.esc;

  let uid = null;
  let meuNome = '';
  let conversas = [];        // personal: linhas de chat_conversas()
  let alunoInfo = null;      // aluno: { clienteId, trainerId, nome, fotoUrl, meuNome }
  let naoLidas = 0;
  let listaAberta = false;
  const janelas = [];        // { id, el, conversa, minimizada }

  function css() {
    if (document.getElementById('chat-dock-css')) return;
    const st = document.createElement('style');
    st.id = 'chat-dock-css';
    st.textContent = `
.cd-dock{position:fixed;right:20px;bottom:0;z-index:9000;display:flex;flex-direction:row-reverse;align-items:flex-end;gap:12px;pointer-events:none;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;}
.cd-dock > *{pointer-events:auto;}
.cd-painel{width:320px;background:var(--ch-painel);color:var(--ch-texto);border:1px solid var(--ch-borda);border-bottom:none;border-radius:14px 14px 0 0;box-shadow:0 -4px 24px rgba(0,0,0,.18);display:flex;flex-direction:column;overflow:hidden;}
.cd-barra{display:flex;align-items:center;gap:10px;padding:12px 14px;cursor:pointer;user-select:none;}
.cd-barra-ico{width:32px;height:32px;border-radius:50%;background:#f97316;color:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;}
.cd-barra-ico svg{width:18px;height:18px;}
.cd-barra-titulo{font-size:14.5px;font-weight:700;flex:1;}
.cd-badge{min-width:20px;height:20px;border-radius:10px;background:#f97316;color:#fff;font-size:11px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;padding:0 6px;}
.cd-seta{color:var(--ch-texto3);display:flex;transition:transform .15s;}
.cd-painel.aberto .cd-seta{transform:rotate(180deg);}
.cd-corpo{display:none;flex-direction:column;height:420px;border-top:1px solid var(--ch-sutil);}
.cd-painel.aberto .cd-corpo{display:flex;}
.cd-busca{margin:10px 12px 6px;background:var(--ch-input);border:1px solid transparent;border-radius:18px;padding:8px 14px;color:var(--ch-texto);font-family:inherit;font-size:13.5px;outline:none;}
.cd-lista{flex:1;overflow-y:auto;padding:2px 6px 6px;}
.cd-item{display:flex;align-items:center;gap:10px;padding:8px;border-radius:10px;cursor:pointer;}
.cd-item:hover{background:var(--ch-hover);}
.cd-item-info{flex:1;min-width:0;}
.cd-item-nome{font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.cd-item-prev{font-size:12px;color:var(--ch-texto3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.cd-item.nl .cd-item-nome{font-weight:800;}
.cd-item.nl .cd-item-prev{color:var(--ch-texto);font-weight:600;}
.cd-vazio{color:var(--ch-texto3);font-size:12.5px;text-align:center;padding:24px 12px;}
.cd-rodape{border-top:1px solid var(--ch-sutil);padding:10px;text-align:center;}
.cd-rodape a{color:#f97316;font-size:13px;font-weight:700;text-decoration:none;}
.cd-janela{width:330px;height:455px;background:var(--ch-painel);border:1px solid var(--ch-borda);border-bottom:none;border-radius:14px 14px 0 0;box-shadow:0 -4px 24px rgba(0,0,0,.18);overflow:hidden;display:flex;flex-direction:column;}
.cd-janela.min{height:57px;}
.cd-janela .chat-conv{border-radius:14px 14px 0 0;}
.cd-fab{display:none;position:fixed;right:16px;bottom:calc(86px + env(safe-area-inset-bottom));z-index:9000;width:56px;height:56px;border-radius:50%;background:#f97316;color:#fff;border:none;box-shadow:0 6px 20px rgba(249,115,22,.4);align-items:center;justify-content:center;cursor:pointer;text-decoration:none;}
.cd-fab svg{width:26px;height:26px;}
.cd-fab .cd-badge{position:absolute;top:-4px;right:-4px;background:#ef4444;border:2px solid var(--ch-bg);}
@media (max-width:760px){
  .cd-dock{display:none;}
  .cd-fab{display:flex;}
}
`;
    document.head.appendChild(st);
  }

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  // ---------- estrutura ----------
  const dock = el('<div class="cd-dock"></div>');
  const fab = el('<a class="cd-fab" href="' + PAGINA_CHEIA + '" aria-label="Mensagens">' + I.bolha + '</a>');
  let painel = null;

  function badgeHtml(n) { return n > 0 ? '<span class="cd-badge">' + (n > 99 ? '99+' : n) + '</span>' : ''; }

  function pintarContadores() {
    const fb = fab.querySelector('.cd-badge');
    if (fb) fb.remove();
    if (naoLidas > 0) fab.insertAdjacentHTML('beforeend', badgeHtml(naoLidas));
    if (painel) {
      const slot = painel.querySelector('.cd-barra-badge');
      slot.innerHTML = badgeHtml(naoLidas);
    }
  }

  function fotoDe(c) {
    return c && c.foto_url ? supabaseClient.storage.from('fotos-perfil').getPublicUrl(c.foto_url).data.publicUrl : '';
  }

  function previa(c) {
    if (!c.ultima_em) return 'Toque para começar a conversa';
    const quem = c.ultima_remetente === 'trainer' ? 'Você: ' : '';
    if (c.ultima_tipo === 'imagem') return quem + '📷 Foto';
    if (c.ultima_tipo === 'audio') return quem + '🎤 Áudio';
    return quem + (c.ultima_texto || '');
  }

  function montarPainelPersonal() {
    painel = el(
      '<div class="cd-painel">' +
        '<div class="cd-barra"><div class="cd-barra-ico">' + I.bolha + '</div><div class="cd-barra-titulo">Mensagens</div><span class="cd-barra-badge"></span>' +
        '<span class="cd-seta"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg></span></div>' +
        '<div class="cd-corpo"><input class="cd-busca" type="search" placeholder="Buscar aluno" autocomplete="off"><div class="cd-lista"></div>' +
        '<div class="cd-rodape"><a href="mensagens.html">Ver todas em Mensagens</a></div></div>' +
      '</div>'
    );
    painel.querySelector('.cd-barra').addEventListener('click', function () {
      listaAberta = !listaAberta;
      painel.classList.toggle('aberto', listaAberta);
      if (listaAberta) painel.querySelector('.cd-busca').focus();
    });
    painel.querySelector('.cd-busca').addEventListener('input', renderLista);
    painel.querySelector('.cd-lista').addEventListener('click', function (e) {
      const it = e.target.closest('.cd-item');
      if (!it) return;
      const c = conversas.find(function (x) { return x.cliente_id === it.dataset.id; });
      if (c) abrirJanela(c.cliente_id, { nome: c.nome, trainerId: uid, subtitulo: 'Aluno', fotoUrl: fotoDe(c), linkPerfil: 'aluno-detalhe.html?cliente_id=' + c.cliente_id + '&cliente_nome=' + encodeURIComponent(c.nome || '') });
    });
    dock.appendChild(painel);
  }

  function renderLista() {
    if (!painel) return;
    const termo = painel.querySelector('.cd-busca').value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const itens = conversas.filter(function (c) {
      return !termo || String(c.nome || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(termo);
    });
    const alvo = painel.querySelector('.cd-lista');
    if (!itens.length) { alvo.innerHTML = '<div class="cd-vazio">' + (conversas.length ? 'Nenhum aluno encontrado.' : 'Você ainda não tem alunos.') + '</div>'; return; }
    alvo.innerHTML = itens.map(function (c) {
      const nl = c.nao_lidas > 0;
      return '<div class="cd-item' + (nl ? ' nl' : '') + '" data-id="' + c.cliente_id + '">' + ChatConversa.avatarHtml(fotoDe(c), c.nome, 40) +
        '<div class="cd-item-info"><div class="cd-item-nome">' + esc(c.nome) + '</div><div class="cd-item-prev">' + esc(previa(c)) + '</div></div>' +
        (nl ? badgeHtml(c.nao_lidas) : '') + '</div>';
    }).join('');
  }

  function montarBarraAluno() {
    painel = el(
      '<div class="cd-painel">' +
        '<div class="cd-barra"><div class="cd-barra-ico">' + I.bolha + '</div><div class="cd-barra-titulo">' + esc(alunoInfo.nome) + '</div><span class="cd-barra-badge"></span></div>' +
      '</div>'
    );
    painel.querySelector('.cd-barra').addEventListener('click', function () {
      abrirJanela(alunoInfo.clienteId, { nome: alunoInfo.nome, trainerId: alunoInfo.trainerId, fotoUrl: alunoInfo.fotoUrl, subtitulo: 'Seu personal' });
    });
    dock.appendChild(painel);
  }

  // ---------- janelinhas ----------
  function abrirJanela(clienteId, info) {
    const existente = janelas.find(function (j) { return j.id === clienteId; });
    if (existente) { existente.minimizada = false; existente.el.classList.remove('min'); return; }
    if (janelas.length >= MAX_JANELAS) fecharJanela(janelas[0].id);
    const box = el('<div class="cd-janela"></div>');
    // Janelas ficam à esquerda do painel; a mais nova mais perto dele.
    dock.insertBefore(box, painel.nextSibling);
    const j = { id: clienteId, el: box, minimizada: false, conversa: null };
    janelas.push(j);
    j.conversa = ChatConversa.montar(box, {
      lado: LADO, clienteId: clienteId, trainerId: info.trainerId,
      nome: info.nome, subtitulo: info.subtitulo, fotoUrl: info.fotoUrl || '',
      linkPerfil: info.linkPerfil, nomeRemetente: LADO === 'trainer' ? meuNome : alunoInfo.meuNome,
      compacto: true,
      onAtividade: atualizarContadores,
      onTopoClick: function () { if (j.minimizada) alternarMin(j); },
      acoes: [
        { icone: I.minimizar, titulo: 'Minimizar', onClick: function () { alternarMin(j); } },
        { icone: I.expandir, titulo: 'Abrir em tela cheia', onClick: function () { window.location.href = LADO === 'trainer' ? 'mensagens.html?c=' + clienteId : 'conversa.html'; } },
        { icone: I.fecharP, titulo: 'Fechar', onClick: function () { fecharJanela(clienteId); } },
      ],
    });
  }
  function alternarMin(j) {
    j.minimizada = !j.minimizada;
    j.el.classList.toggle('min', j.minimizada);
  }
  function fecharJanela(id) {
    const i = janelas.findIndex(function (j) { return j.id === id; });
    if (i < 0) return;
    janelas[i].conversa.destruir();
    janelas[i].el.remove();
    janelas.splice(i, 1);
  }

  // ---------- dados ----------
  async function atualizarContadores() {
    if (LADO === 'trainer') {
      const { data } = await supabaseClient.rpc('chat_conversas');
      conversas = data || [];
      naoLidas = conversas.reduce(function (s, c) { return s + (c.nao_lidas || 0); }, 0);
      renderLista();
    } else {
      const { count } = await supabaseClient.from('mensagens').select('id', { count: 'exact', head: true })
        .eq('cliente_id', alunoInfo.clienteId).eq('remetente', 'trainer').eq('lida', false);
      naoLidas = count || 0;
    }
    pintarContadores();
  }

  async function iniciar() {
    if (typeof supabaseClient === 'undefined' || typeof ChatConversa === 'undefined') return;
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) return;
    uid = session.user.id;
    ChatConversa.injetarCss();
    css();

    if (LADO === 'trainer') {
      const { data: t } = await supabaseClient.from('trainers').select('nome').eq('id', uid).maybeSingle();
      if (!t) return; // não é personal
      meuNome = t.nome || '';
      montarPainelPersonal();
    } else {
      const { data: c } = await supabaseClient.from('clientes').select('id, trainer_id, nome').eq('auth_user_id', uid).maybeSingle();
      if (!c || !c.trainer_id) return;
      const { data: tr } = await supabaseClient.from('trainers').select('nome, foto_url').eq('id', c.trainer_id).maybeSingle();
      alunoInfo = {
        clienteId: c.id, trainerId: c.trainer_id, meuNome: c.nome,
        nome: (tr && tr.nome) || 'Seu personal',
        fotoUrl: tr && tr.foto_url ? supabaseClient.storage.from('fotos-perfil').getPublicUrl(tr.foto_url).data.publicUrl : '',
      };
      montarBarraAluno();
    }
    document.body.appendChild(dock);
    document.body.appendChild(fab);
    // Sem barra de baixo (páginas de edição), o botão vai pro canto.
    if (!document.querySelector('.pf-bottom-nav')) fab.style.bottom = 'calc(20px + env(safe-area-inset-bottom))';
    await atualizarContadores();

    // Voltar pra página (botão voltar usa o cache do navegador) ou reabrir o
    // app: o número pode ter mudado enquanto a página estava parada.
    window.addEventListener('pageshow', function (e) { if (e.persisted) atualizarContadores(); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') atualizarContadores(); });
    let t = null;
    const filtro = LADO === 'trainer' ? 'trainer_id=eq.' + uid : 'cliente_id=eq.' + alunoInfo.clienteId;
    supabaseClient.channel('chat-dock-' + uid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mensagens', filter: filtro }, function () {
        clearTimeout(t); t = setTimeout(atualizarContadores, 400);
      })
      .subscribe();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
