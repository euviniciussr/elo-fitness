// Chat personal ↔ aluno (spec: docs/superpowers/specs/2026-11-30-chat-personal-aluno-design.md).
// Componente vanilla usado por mensagens.html (personal) e conversa.html
// (aluno). Tempo real via Supabase Realtime (postgres_changes em
// `mensagens` + broadcast pro "digitando…"); fotos e áudios no bucket
// privado `chat-midia/<cliente_id>/...`, exibidos por signed URL.
//
//   const conversa = ChatConversa.montar(elemento, {
//     lado: 'trainer' | 'aluno', clienteId, trainerId,
//     nome, subtitulo, fotoUrl, iniciais,
//     onVoltar,            // opcional: mostra a seta de voltar no topo
//     linkPerfil,          // opcional: link no nome (personal → perfil do aluno)
//     nomeRemetente,       // usado no título da notificação
//     onAtividade,         // opcional: chamado a cada mensagem nova (lista de conversas)
//   });
//   conversa.destruir();
const ChatConversa = (function () {
  const BUCKET = 'chat-midia';
  const FOTO_LADO_MAX = 1600;
  const AUDIO_MAX_SEG = 120;
  const DIGITANDO_MS = 3500;

  // ---------- utilidades ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function linkificar(texto) {
    return esc(texto).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>');
  }
  function hora(iso) {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  function chaveDia(iso) {
    const d = new Date(iso);
    return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
  }
  function rotuloDia(iso) {
    const d = new Date(iso);
    const hoje = new Date();
    const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
    if (chaveDia(d.toISOString()) === chaveDia(hoje.toISOString())) return 'Hoje';
    if (chaveDia(d.toISOString()) === chaveDia(ontem.toISOString())) return 'Ontem';
    const diff = (hoje - d) / 86400000;
    if (diff < 7) return d.toLocaleDateString('pt-BR', { weekday: 'long' }).replace(/^./, function (c) { return c.toUpperCase(); });
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: d.getFullYear() === hoje.getFullYear() ? undefined : 'numeric' });
  }
  function mmss(seg) {
    seg = Math.max(0, Math.round(seg || 0));
    return Math.floor(seg / 60) + ':' + String(seg % 60).padStart(2, '0');
  }
  function iniciaisDe(nome) {
    return String(nome || '?').trim().split(/\s+/).slice(0, 2).map(function (p) { return p[0]; }).join('').toUpperCase() || '?';
  }
  // Abre uma foto em tela cheia (fotos do chat e foto de perfil).
  function verFoto(src) {
    if (!src) return;
    injetarCss();
    const v = el('<div class="chat-viewer"><img alt=""><button type="button" aria-label="Fechar">' + ICONES.fechar + '</button></div>');
    const imgV = v.querySelector('img');
    // Foto de perfil: tenta a versão em alta (-hd.jpg); sem ela, a normal.
    const hd = /\/fotos-perfil\/.+\.jpg(\?.*)?$/.test(src) && !/-hd\.jpg/.test(src) ? src.replace(/\.jpg(\?.*)?$/, '-hd.jpg$1') : '';
    // Foto pequena (perfil antigo, 512px) não é esticada além de ~1,3x do
    // tamanho real — esticar é o que deixava ela borrada/"tremida".
    imgV.onload = function () {
      if (imgV.naturalHeight && imgV.naturalHeight < 900) {
        imgV.style.maxHeight = Math.round(imgV.naturalHeight * 1.3) + 'px';
        imgV.style.maxWidth = Math.round(imgV.naturalWidth * 1.3) + 'px';
      }
    };
    if (hd) { imgV.onerror = function () { imgV.onerror = null; imgV.src = src; }; imgV.src = hd; }
    else imgV.src = src;
    v.addEventListener('click', function (e) { if (e.target === v || e.target.closest('button')) v.remove(); });
    const esc_ = function (e) { if (e.key === 'Escape') { v.remove(); document.removeEventListener('keydown', esc_); } };
    document.addEventListener('keydown', esc_);
    document.body.appendChild(v);
  }
  // Foto de perfil clicável: abre ampliada sem disparar o clique do pai.
  function fotoClicavel(raizEl) {
    raizEl.querySelectorAll('.chat-av img').forEach(function (img) {
      const av = img.parentNode; av.style.cursor = 'zoom-in';
      av.addEventListener('click', function (e) { e.stopPropagation(); verFoto(img.src); });
    });
  }
  function avatarHtml(fotoUrl, nome, tam) {
    tam = tam || 40;
    const st = 'width:' + tam + 'px;height:' + tam + 'px;font-size:' + Math.round(tam * 0.36) + 'px;';
    if (fotoUrl) return '<div class="chat-av" style="' + st + '"><img src="' + esc(fotoUrl) + '" alt=""></div>';
    return '<div class="chat-av" style="' + st + '">' + esc(iniciaisDe(nome)) + '</div>';
  }
  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }
  const ICONES = {
    voltar: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
    foto: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>',
    mic: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><path d="M12 18v4"/></svg>',
    enviar: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z"/></svg>',
    lixo: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>',
    play: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg>',
    pause: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>',
    minimizar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>',
    expandir: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/></svg>',
    fecharP: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    bolha: '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C6.48 3 2 6.94 2 11.8c0 2.6 1.29 4.93 3.33 6.54L4.6 21.2a.6.6 0 0 0 .86.67l3.3-1.73c1.02.28 2.11.44 3.24.44 5.52 0 10-3.94 10-8.78S17.52 3 12 3zM7.5 13.3a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8zm4.5 0a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8zm4.5 0a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8z"/></svg>',
    fechar: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  };

  // ---------- estilos (uma vez por página) ----------
  function injetarCss() {
    if (document.getElementById('chat-css')) return;
    const st = document.createElement('style');
    st.id = 'chat-css';
    st.textContent = `
:root{--ch-bg:#0a0d13;--ch-painel:#10151f;--ch-borda:#1a2130;--ch-sutil:#171d29;--ch-outro:#1c2331;--ch-texto:#e5e9f0;--ch-texto2:#9aa4b2;--ch-texto3:#66707e;--ch-input:#131a26;--ch-laranja:#f97316;--ch-hover:#131a26;}
html[data-tema="claro"]{--ch-bg:#ffffff;--ch-painel:#ffffff;--ch-borda:#e7e7ea;--ch-sutil:#ececee;--ch-outro:#f0f0f2;--ch-texto:#0a0a0a;--ch-texto2:#71717a;--ch-texto3:#8a8a93;--ch-input:#f4f4f5;--ch-hover:#f4f4f5;}
.chat-conv{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--ch-painel);color:var(--ch-texto);font-family:inherit;position:relative;}
.chat-topo{display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--ch-sutil);flex-shrink:0;}
.chat-topo .chat-voltar{background:none;border:none;color:var(--ch-texto);padding:4px;margin-left:-6px;cursor:pointer;display:flex;}
.chat-topo-nome{font-size:15px;font-weight:700;color:var(--ch-texto);text-decoration:none;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
a.chat-topo-nome:hover{text-decoration:underline;}
.chat-topo-sub{font-size:12px;color:var(--ch-texto3);}
.chat-topo-sub.digitando{color:var(--ch-laranja);font-weight:600;}
.chat-av{border-radius:50%;background:rgba(249,115,22,.15);color:var(--ch-laranja);display:flex;align-items:center;justify-content:center;font-weight:700;flex-shrink:0;overflow:hidden;}
html[data-tema="claro"] .chat-av{background:#fff1e6;}
.chat-av img{width:100%;height:100%;object-fit:cover;}
.chat-msgs{flex:1;min-height:0;overflow-y:auto;padding:16px 14px 8px;display:flex;flex-direction:column;gap:2px;overscroll-behavior:contain;}
.chat-dia{align-self:center;font-size:11.5px;font-weight:600;color:var(--ch-texto3);margin:14px 0 8px;}
.chat-linha{display:flex;align-items:flex-end;gap:8px;max-width:100%;}
.chat-linha.eu{justify-content:flex-end;}
.chat-linha .chat-av{visibility:hidden;}
.chat-linha.ultima-do-grupo .chat-av{visibility:visible;}
.chat-bolha{max-width:min(72%,520px);padding:9px 13px;border-radius:20px;font-size:14.5px;line-height:1.4;word-wrap:break-word;overflow-wrap:anywhere;background:var(--ch-outro);color:var(--ch-texto);}
.chat-linha.eu .chat-bolha{background:var(--ch-laranja);color:#fff;}
.chat-linha.eu .chat-bolha a{color:#fff;}
.chat-bolha a{color:var(--ch-laranja);}
.chat-linha:not(.eu).continua .chat-bolha{border-top-left-radius:6px;}
.chat-linha:not(.eu):not(.ultima-do-grupo) .chat-bolha{border-bottom-left-radius:6px;}
.chat-linha.eu.continua .chat-bolha{border-top-right-radius:6px;}
.chat-linha.eu:not(.ultima-do-grupo) .chat-bolha{border-bottom-right-radius:6px;}
.chat-linha.ultima-do-grupo{margin-bottom:8px;}
.chat-bolha.midia{padding:3px;background:transparent;}
.chat-linha.eu .chat-bolha.midia{background:transparent;}
.chat-bolha.midia img{display:block;max-width:260px;max-height:320px;width:auto;border-radius:17px;cursor:zoom-in;background:var(--ch-outro);min-width:120px;min-height:90px;object-fit:cover;}
.chat-hora{font-size:10.5px;color:var(--ch-texto3);margin:0 4px;white-space:nowrap;opacity:0;transition:opacity .15s;}
.chat-linha:hover .chat-hora,.chat-linha.mostra-hora .chat-hora{opacity:1;}
.chat-visto{align-self:flex-end;font-size:11px;color:var(--ch-texto3);margin:-4px 4px 6px;}
.chat-audio{display:flex;align-items:center;gap:10px;min-width:190px;}
.chat-audio button{width:32px;height:32px;border-radius:50%;border:none;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;background:rgba(255,255,255,.25);color:#fff;}
.chat-linha:not(.eu) .chat-audio button{background:var(--ch-laranja);color:#fff;}
.chat-audio-barra{flex:1;height:4px;border-radius:2px;background:rgba(255,255,255,.35);position:relative;cursor:pointer;}
.chat-linha:not(.eu) .chat-audio-barra{background:rgba(138,147,160,.35);}
.chat-audio-barra i{position:absolute;left:0;top:0;bottom:0;border-radius:2px;background:#fff;width:0;}
.chat-linha:not(.eu) .chat-audio-barra i{background:var(--ch-laranja);}
.chat-audio-tempo{font-size:12px;font-variant-numeric:tabular-nums;}
.chat-vazio{margin:auto;text-align:center;color:var(--ch-texto3);font-size:13.5px;padding:30px 20px;}
.chat-vazio b{display:block;color:var(--ch-texto);font-size:15px;margin:10px 0 4px;}
.chat-rodape{display:flex;align-items:flex-end;gap:6px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));border-top:1px solid var(--ch-sutil);flex-shrink:0;background:var(--ch-painel);}
.chat-ico{width:40px;height:40px;border-radius:50%;border:none;background:none;color:var(--ch-laranja);display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;}
.chat-ico:hover{background:var(--ch-hover);}
.chat-ico:disabled{opacity:.4;cursor:default;}
.chat-campo{flex:1;min-width:0;background:var(--ch-input);border:1px solid transparent;border-radius:22px;padding:10px 16px;color:var(--ch-texto);font-family:inherit;font-size:15px;line-height:1.35;outline:none;resize:none;max-height:120px;min-height:20px;}
.chat-campo:focus{border-color:var(--ch-borda);}
.chat-enviar{background:var(--ch-laranja);color:#fff;}
.chat-enviar:hover{background:#ea580c;}
.chat-gravando{flex:1;display:flex;align-items:center;gap:10px;background:var(--ch-input);border-radius:22px;padding:10px 16px;font-size:14px;color:var(--ch-texto);font-variant-numeric:tabular-nums;}
.chat-gravando i{width:10px;height:10px;border-radius:50%;background:#ef4444;animation:chatPulse 1s infinite;}
@keyframes chatPulse{50%{opacity:.3}}
.chat-erro{position:absolute;left:50%;bottom:78px;transform:translateX(-50%);background:#dc2626;color:#fff;font-size:13px;padding:8px 14px;border-radius:10px;z-index:5;max-width:90%;}
.chat-enviando{align-self:flex-end;font-size:11.5px;color:var(--ch-texto3);margin:2px 4px 6px;}
.chat-acao{width:30px;height:30px;border-radius:50%;border:none;background:none;color:var(--ch-laranja);display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;}
.chat-acao:hover{background:var(--ch-hover);}
.chat-compacto .chat-topo{padding:8px 8px 8px 12px;gap:8px;}
.chat-compacto .chat-topo-nome{font-size:14px;}
.chat-compacto .chat-topo-sub{font-size:11px;}
.chat-compacto .chat-msgs{padding:10px 8px 6px;}
.chat-compacto .chat-bolha{max-width:78%;font-size:14px;padding:8px 12px;}
.chat-compacto .chat-bolha.midia img{max-width:190px;max-height:240px;}
.chat-compacto .chat-audio{min-width:150px;}
.chat-compacto .chat-rodape{padding:8px;gap:2px;}
.chat-compacto .chat-ico{width:34px;height:34px;}
.chat-compacto .chat-campo{font-size:14px;padding:8px 12px;}
.chat-compacto .chat-gravando{padding:8px 12px;font-size:13px;}
.chat-compacto .chat-erro{bottom:60px;}
.chat-viewer{position:fixed;inset:0;background:rgba(0,0,0,.92);z-index:100001;display:flex;align-items:center;justify-content:center;}
.chat-viewer img{max-width:96vw;max-height:90vh;object-fit:contain;}
.chat-viewer button{position:absolute;top:14px;right:14px;background:rgba(255,255,255,.12);border:none;color:#fff;width:42px;height:42px;border-radius:50%;cursor:pointer;display:flex;align-items:center;justify-content:center;}
`;
    document.head.appendChild(st);
  }

  // ---------- signed URLs ----------
  const cacheUrl = new Map();
  async function urlAssinada(path) {
    const c = cacheUrl.get(path);
    if (c && c.ate > Date.now()) return c.url;
    const { data, error } = await supabaseClient.storage.from(BUCKET).createSignedUrl(path, 3600);
    if (error || !data) return '';
    cacheUrl.set(path, { url: data.signedUrl, ate: Date.now() + 3300 * 1000 });
    return data.signedUrl;
  }

  // ---------- mídia ----------
  function carregarImagem(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('imagem inválida')); };
      img.src = url;
    });
  }
  async function comprimirFoto(file) {
    try {
      const img = await carregarImagem(file);
      const escala = Math.min(1, FOTO_LADO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * escala));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * escala));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(function (r) { canvas.toBlob(r, 'image/jpeg', 0.85); });
      if (blob) return { blob: blob, ext: 'jpg', tipo: 'image/jpeg' };
    } catch (e) {}
    const ext = ((file.name || '').split('.').pop() || 'jpg').toLowerCase();
    return { blob: file, ext: ext, tipo: file.type || 'image/jpeg' };
  }
  function formatoAudio() {
    if (typeof MediaRecorder === 'undefined') return null;
    const opcoes = [
      { mime: 'audio/mp4', ext: 'm4a' },
      { mime: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' },
      { mime: 'audio/webm;codecs=opus', ext: 'webm' },
      { mime: 'audio/webm', ext: 'webm' },
      { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
    ];
    for (const o of opcoes) {
      try { if (MediaRecorder.isTypeSupported(o.mime)) return o; } catch (e) {}
    }
    return { mime: '', ext: 'webm' };
  }

  // ---------- componente ----------
  function montar(raiz, opts) {
    injetarCss();
    const lado = opts.lado;
    const outroLado = lado === 'trainer' ? 'aluno' : 'trainer';
    const clienteId = opts.clienteId;
    let mensagens = [];
    const ids = new Set();
    let canal = null;
    let destruido = false;
    let digitandoTimer = null;
    let ultimoAvisoDigitando = 0;
    let enviando = 0;
    let gravacao = null;

    raiz.innerHTML = '';
    const conv = el('<div class="chat-conv' + (opts.compacto ? ' chat-compacto' : '') + '"></div>');
    const topo = el('<div class="chat-topo"></div>');
    if (opts.onVoltar) {
      const v = el('<button class="chat-voltar" type="button" aria-label="Voltar">' + ICONES.voltar + '</button>');
      v.addEventListener('click', opts.onVoltar);
      topo.appendChild(v);
    }
    const avTopo = el(avatarHtml(opts.fotoUrl, opts.nome, opts.compacto ? 32 : 40));
    fotoClicavel(el('<div></div>').appendChild(avTopo).parentNode);
    topo.appendChild(avTopo);
    const nomeTag = opts.linkPerfil ? 'a href="' + esc(opts.linkPerfil) + '"' : 'div';
    const info = el('<div style="min-width:0;flex:1;"><' + nomeTag + ' class="chat-topo-nome">' + esc(opts.nome || '') + '</' + nomeTag.split(' ')[0] + '><div class="chat-topo-sub">' + esc(opts.subtitulo || '') + '</div></div>');
    topo.appendChild(info);
    const subEl = info.querySelector('.chat-topo-sub');
    // Botões extras no topo (janelinha do dock: minimizar, expandir, fechar).
    (opts.acoes || []).forEach(function (a) {
      const b = el('<button class="chat-acao" type="button" title="' + esc(a.titulo) + '" aria-label="' + esc(a.titulo) + '">' + a.icone + '</button>');
      b.addEventListener('click', function (e) { e.stopPropagation(); a.onClick(); });
      topo.appendChild(b);
    });
    if (opts.onTopoClick) { topo.style.cursor = 'pointer'; topo.addEventListener('click', opts.onTopoClick); }

    const lista = el('<div class="chat-msgs"></div>');
    const rodape = el('<div class="chat-rodape"></div>');
    const inputFoto = el('<input type="file" accept="image/*" hidden>');
    const btnFoto = el('<button class="chat-ico" type="button" title="Enviar foto" aria-label="Enviar foto">' + ICONES.foto + '</button>');
    const campo = el('<textarea class="chat-campo" rows="1" placeholder="Mensagem…" aria-label="Mensagem"></textarea>');
    const btnMic = el('<button class="chat-ico" type="button" title="Gravar áudio" aria-label="Gravar áudio">' + ICONES.mic + '</button>');
    const btnEnviar = el('<button class="chat-ico chat-enviar" type="button" title="Enviar" aria-label="Enviar">' + ICONES.enviar + '</button>');
    btnEnviar.style.display = 'none';
    if (!formatoAudio() || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) btnMic.style.display = 'none';
    rodape.append(inputFoto, btnFoto, campo, btnMic, btnEnviar);

    conv.append(topo, lista, rodape);
    raiz.appendChild(conv);

    function erro(msg) {
      const e = el('<div class="chat-erro">' + esc(msg) + '</div>');
      conv.appendChild(e);
      setTimeout(function () { e.remove(); }, 4000);
    }

    // ----- render -----
    // "Colado no fim": enquanto a pessoa não rolar pra cima, tudo que cresce
    // a conversa (mensagem nova, foto que termina de carregar) mantém o fim
    // à vista.
    let coladoNoFim = true;
    let rolagemDoCodigo = -1;
    function pertoDoFim() { return coladoNoFim; }
    function rolarProFim() {
      lista.scrollTop = lista.scrollHeight;
      rolagemDoCodigo = lista.scrollTop;
      coladoNoFim = true;
    }
    lista.addEventListener('scroll', function () {
      // O evento chega depois; se a posição é a que o próprio código pôs
      // (mesmo que uma foto tenha crescido a conversa nesse meio tempo),
      // não é a pessoa rolando pra cima.
      if (Math.abs(lista.scrollTop - rolagemDoCodigo) < 2) return;
      coladoNoFim = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 120;
    });

    function render(forcarFim) {
      const estavaNoFim = forcarFim || pertoDoFim();
      lista.innerHTML = '';
      if (!mensagens.length) {
        lista.appendChild(el('<div class="chat-vazio">' + avatarHtml(opts.fotoUrl, opts.nome, 64).replace('class="chat-av"', 'class="chat-av" style="margin:0 auto;"') + '<b>' + esc(opts.nome || '') + '</b>Nenhuma mensagem ainda. Manda um oi!</div>'));
      }
      let diaAnterior = null;
      let ultimaMinhaLida = null;
      mensagens.forEach(function (m) { if (m.remetente === lado && m.lida) ultimaMinhaLida = m.id; });
      const ultimaMinha = [...mensagens].reverse().find(function (m) { return m.remetente === lado; });

      mensagens.forEach(function (m, i) {
        // Igual Instagram: dia + horário centralizados no começo de cada
        // bloco de conversa (novo dia ou 30+ min sem mensagem).
        const dia = chaveDia(m.created_at);
        const ant = mensagens[i - 1];
        if (dia !== diaAnterior || (ant && new Date(m.created_at) - new Date(ant.created_at) >= 30 * 60000)) {
          const rot = dia === chaveDia(new Date().toISOString()) ? 'Hoje' : rotuloDia(m.created_at);
          lista.appendChild(el('<div class="chat-dia">' + esc(rot + ' ' + hora(m.created_at)) + '</div>'));
          diaAnterior = dia;
        }
        const prox = mensagens[i + 1];
        const mesmoGrupo = function (a, b) {
          return a && b && a.remetente === b.remetente && chaveDia(a.created_at) === chaveDia(b.created_at)
            && Math.abs(new Date(b.created_at) - new Date(a.created_at)) < 5 * 60000;
        };
        const eu = m.remetente === lado;
        const linha = el('<div class="chat-linha' + (eu ? ' eu' : '') + (mesmoGrupo(ant, m) ? ' continua' : '') + (mesmoGrupo(m, prox) ? '' : ' ultima-do-grupo') + '"></div>');
        if (!eu) { const avL = el(avatarHtml(opts.fotoUrl, opts.nome, 28)); linha.appendChild(avL); fotoClicavel(linha); }
        const horaEl = el('<span class="chat-hora">' + hora(m.created_at) + '</span>');
        const bolha = bolhaDe(m);
        if (eu) linha.append(horaEl, bolha); else linha.append(bolha, horaEl);
        linha.addEventListener('click', function (ev) { if (ev.target.closest('a,button,img,audio')) return; linha.classList.toggle('mostra-hora'); });
        lista.appendChild(linha);
        if (eu && ultimaMinha && m.id === ultimaMinha.id) {
          if (m.id === ultimaMinhaLida && m.lida_em) lista.appendChild(el('<div class="chat-visto">Visto ' + (chaveDia(m.lida_em) === chaveDia(new Date().toISOString()) ? 'às ' + hora(m.lida_em) : rotuloDia(m.lida_em).toLowerCase()) + '</div>'));
          else if (m.id === ultimaMinhaLida) lista.appendChild(el('<div class="chat-visto">Visto</div>'));
          else lista.appendChild(el('<div class="chat-visto">Enviado</div>'));
        }
      });
      if (enviando > 0) lista.appendChild(el('<div class="chat-enviando">Enviando…</div>'));
      if (estavaNoFim) rolarProFim();
    }

    function bolhaDe(m) {
      if (m.tipo === 'imagem') {
        const b = el('<div class="chat-bolha midia"><img alt="Foto"></div>');
        const img = b.querySelector('img');
        urlAssinada(m.midia_path).then(function (u) {
          if (!u) return;
          img.onload = function () { if (pertoDoFim()) rolarProFim(); };
          img.src = u;
        });
        img.addEventListener('click', function () { abrirViewer(img.src); });
        return b;
      }
      if (m.tipo === 'audio') {
        const b = el('<div class="chat-bolha"><div class="chat-audio"><button type="button" aria-label="Tocar áudio">' + ICONES.play + '</button><div class="chat-audio-barra"><i></i></div><span class="chat-audio-tempo">' + mmss(m.duracao_seg) + '</span></div></div>');
        montarPlayer(b, m);
        return b;
      }
      return el('<div class="chat-bolha">' + linkificar(m.texto) + '</div>');
    }

    let audioTocando = null;
    function montarPlayer(b, m) {
      const btn = b.querySelector('button');
      const barra = b.querySelector('.chat-audio-barra');
      const prog = barra.querySelector('i');
      const tempo = b.querySelector('.chat-audio-tempo');
      let audio = null;
      async function garantir() {
        if (audio) return audio;
        const u = await urlAssinada(m.midia_path);
        if (!u) { erro('Não foi possível carregar o áudio.'); return null; }
        audio = new Audio(u);
        audio.preload = 'auto';
        audio.addEventListener('timeupdate', function () {
          const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : (m.duracao_seg || 1);
          prog.style.width = Math.min(100, audio.currentTime / dur * 100) + '%';
          tempo.textContent = mmss(audio.currentTime);
        });
        audio.addEventListener('ended', function () {
          btn.innerHTML = ICONES.play; prog.style.width = '0'; tempo.textContent = mmss(m.duracao_seg);
        });
        audio.addEventListener('pause', function () { btn.innerHTML = ICONES.play; });
        audio.addEventListener('play', function () { btn.innerHTML = ICONES.pause; });
        return audio;
      }
      btn.addEventListener('click', async function () {
        const a = await garantir();
        if (!a) return;
        if (a.paused) {
          if (audioTocando && audioTocando !== a) audioTocando.pause();
          audioTocando = a;
          a.play().catch(function () { erro('Este aparelho não conseguiu tocar o áudio.'); });
        } else a.pause();
      });
      barra.addEventListener('click', async function (e) {
        const a = await garantir();
        if (!a) return;
        const dur = isFinite(a.duration) && a.duration > 0 ? a.duration : (m.duracao_seg || 0);
        const r = barra.getBoundingClientRect();
        a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur;
      });
    }

    const abrirViewer = verFoto;

    // ----- dados -----
    function adicionar(m) {
      if (!m || ids.has(m.id)) return false;
      ids.add(m.id);
      mensagens.push(m);
      mensagens.sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
      return true;
    }
    function atualizar(m) {
      const i = mensagens.findIndex(function (x) { return x.id === m.id; });
      if (i >= 0) mensagens[i] = Object.assign({}, mensagens[i], m);
    }

    // Avisos do sino do tipo "X enviou uma mensagem" desta conversa: quem
    // leu a conversa já viu, não podem continuar contando como não lidos.
    async function limparAvisosDeMensagem() {
      await supabaseClient.from('notificacoes').update({ lida: true })
        .eq('cliente_id', clienteId).eq('destino', lado).eq('lida', false)
        .ilike('titulo', '%enviou uma mensagem%');
    }

    async function marcarLidas() {
      if (document.visibilityState !== 'visible') return;
      const tinha = mensagens.some(function (m) { return m.remetente === outroLado && !m.lida; });
      if (tinha) {
        mensagens.forEach(function (m) { if (m.remetente === outroLado) m.lida = true; });
        await supabaseClient.rpc('marcar_mensagens_lidas', { p_cliente_id: clienteId });
      }
      await limparAvisosDeMensagem();
      if (tinha && opts.onAtividade) opts.onAtividade();
    }

    async function carregar() {
      const { data, error } = await supabaseClient.from('mensagens').select('*')
        .eq('cliente_id', clienteId).order('created_at', { ascending: false }).limit(300);
      if (destruido) return;
      if (error) { erro('Não foi possível carregar as mensagens.'); return; }
      (data || []).reverse().forEach(adicionar);
      render(true);
      marcarLidas();
    }

    function conectar() {
      canal = supabaseClient.channel('chat-' + clienteId + '-' + Math.random().toString(36).slice(2), { config: { broadcast: { self: false } } })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mensagens', filter: 'cliente_id=eq.' + clienteId }, function (p) {
          if (adicionar(p.new)) {
            if (p.new.remetente === outroLado) { pararDigitando(); marcarLidas(); }
            render(p.new.remetente === lado);
            if (opts.onAtividade) opts.onAtividade();
          }
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'mensagens', filter: 'cliente_id=eq.' + clienteId }, function (p) {
          atualizar(p.new);
          render(false);
        })
        .on('broadcast', { event: 'digitando' }, function (p) {
          if (!p.payload || p.payload.lado !== outroLado) return;
          subEl.textContent = 'digitando…';
          subEl.classList.add('digitando');
          clearTimeout(digitandoTimer);
          digitandoTimer = setTimeout(pararDigitando, DIGITANDO_MS);
        })
        .subscribe();
    }
    function pararDigitando() {
      clearTimeout(digitandoTimer);
      subEl.textContent = opts.subtitulo || '';
      subEl.classList.remove('digitando');
    }
    function avisarDigitando() {
      if (!canal || Date.now() - ultimoAvisoDigitando < 2000) return;
      ultimoAvisoDigitando = Date.now();
      canal.send({ type: 'broadcast', event: 'digitando', payload: { lado: lado } });
    }

    // ----- envio -----
    let ultimaNotificacao = 0;
    async function notificar() {
      // Uma notificação por "rajada" de mensagens, não uma por mensagem.
      if (Date.now() - ultimaNotificacao < 5 * 60000) return;
      ultimaNotificacao = Date.now();
      await supabaseClient.from('notificacoes').insert({
        trainer_id: opts.trainerId, cliente_id: clienteId, destino: outroLado,
        titulo: lado === 'trainer' ? 'Seu personal enviou uma mensagem' : ((opts.nomeRemetente || 'Seu aluno') + ' enviou uma mensagem'),
      });
    }

    async function inserir(campos) {
      enviando++; render(true);
      const { data, error } = await supabaseClient.from('mensagens').insert(Object.assign({
        trainer_id: opts.trainerId, cliente_id: clienteId, remetente: lado,
      }, campos)).select().single();
      enviando--;
      if (error) { render(false); erro('Não foi possível enviar: ' + error.message); return false; }
      adicionar(data);
      render(true);
      notificar();
      if (opts.onAtividade) opts.onAtividade();
      return true;
    }

    async function enviarTexto() {
      const texto = campo.value.trim();
      if (!texto) return;
      campo.value = '';
      ajustarCampo();
      const ok = await inserir({ tipo: 'texto', texto: texto });
      if (!ok) { campo.value = texto; ajustarCampo(); }
      campo.focus();
    }

    async function enviarArquivo(blob, ext, contentType, campos) {
      const path = clienteId + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
      enviando++; render(true);
      const { error } = await supabaseClient.storage.from(BUCKET).upload(path, blob, { contentType: contentType });
      enviando--;
      if (error) { render(false); erro('Falha no envio do arquivo: ' + error.message); return; }
      await inserir(Object.assign({ midia_path: path }, campos));
    }

    inputFoto.addEventListener('change', async function () {
      const file = inputFoto.files && inputFoto.files[0];
      inputFoto.value = '';
      if (!file) return;
      if (!/^image\//.test(file.type || 'image/')) { erro('Escolha uma imagem.'); return; }
      const f = await comprimirFoto(file);
      if (f.blob.size > 10 * 1024 * 1024) { erro('Imagem muito grande (máx. 10 MB).'); return; }
      enviarArquivo(f.blob, f.ext, f.tipo, { tipo: 'imagem' });
    });
    btnFoto.addEventListener('click', function () { inputFoto.click(); });

    // ----- áudio -----
    async function iniciarGravacao() {
      const fmt = formatoAudio();
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (e) {
        erro('Permita o uso do microfone para gravar áudio.');
        return;
      }
      const rec = new MediaRecorder(stream, fmt.mime ? { mimeType: fmt.mime } : undefined);
      const partes = [];
      const inicio = Date.now();
      gravacao = { rec: rec, stream: stream, cancelado: false, fmt: fmt };
      rec.ondataavailable = function (e) { if (e.data && e.data.size) partes.push(e.data); };
      rec.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        const g = gravacao; gravacao = null;
        clearInterval(timer);
        mostrarRodapeNormal();
        if (!g || g.cancelado) return;
        const dur = Math.round((Date.now() - inicio) / 1000);
        if (dur < 1) return;
        const tipo = (rec.mimeType || fmt.mime || 'audio/webm').split(';')[0];
        const ext = /mp4|m4a|aac/.test(tipo) ? 'm4a' : (/ogg/.test(tipo) ? 'ogg' : 'webm');
        enviarArquivo(new Blob(partes, { type: tipo }), ext, tipo, { tipo: 'audio', duracao_seg: dur });
      };
      rec.start(250);

      // rodapé de gravação
      [btnFoto, campo, btnMic, btnEnviar].forEach(function (b) { b.style.display = 'none'; });
      const cancelar = el('<button class="chat-ico" type="button" title="Cancelar" aria-label="Cancelar gravação">' + ICONES.lixo + '</button>');
      const status = el('<div class="chat-gravando"><i></i><span>0:00</span><span style="color:var(--ch-texto3);font-size:12.5px;margin-left:auto;">gravando</span></div>');
      const enviar = el('<button class="chat-ico chat-enviar" type="button" title="Enviar áudio" aria-label="Enviar áudio">' + ICONES.enviar + '</button>');
      rodape.append(cancelar, status, enviar);
      gravacao.extras = [cancelar, status, enviar];
      const tempoEl = status.querySelector('span');
      const timer = setInterval(function () {
        const s = Math.round((Date.now() - inicio) / 1000);
        tempoEl.textContent = mmss(s);
        if (s >= AUDIO_MAX_SEG && rec.state === 'recording') rec.stop();
      }, 250);
      cancelar.addEventListener('click', function () { if (gravacao) { gravacao.cancelado = true; rec.stop(); } });
      enviar.addEventListener('click', function () { if (rec.state === 'recording') rec.stop(); });
    }
    function mostrarRodapeNormal() {
      rodape.querySelectorAll('.chat-gravando').forEach(function (n) { n.remove(); });
      Array.from(rodape.children).forEach(function (n) { if (![inputFoto, btnFoto, campo, btnMic, btnEnviar].includes(n)) n.remove(); });
      btnFoto.style.display = ''; campo.style.display = '';
      ajustarCampo();
    }
    btnMic.addEventListener('click', iniciarGravacao);

    // ----- campo -----
    function ajustarCampo() {
      campo.style.height = 'auto';
      campo.style.height = Math.min(120, campo.scrollHeight - 20) + 'px';
      const temTexto = campo.value.trim().length > 0;
      btnEnviar.style.display = temTexto ? '' : 'none';
      const podeAudio = formatoAudio() && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
      btnMic.style.display = temTexto || !podeAudio ? 'none' : '';
    }
    campo.addEventListener('input', function () { ajustarCampo(); if (campo.value.trim()) avisarDigitando(); });
    campo.addEventListener('keydown', function (e) {
      // Enter envia no PC; no celular (tela de toque) Enter quebra linha.
      if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); enviarTexto(); }
    });
    btnEnviar.addEventListener('click', enviarTexto);

    function aoVoltarPraAba() { if (document.visibilityState === 'visible') marcarLidas(); }
    document.addEventListener('visibilitychange', aoVoltarPraAba);

    carregar();
    conectar();
    setTimeout(function () { if (!('ontouchstart' in window)) campo.focus(); }, 50);

    return {
      destruir: function () {
        destruido = true;
        if (gravacao) { gravacao.cancelado = true; try { gravacao.rec.stop(); } catch (e) {} }
        if (audioTocando) audioTocando.pause();
        if (canal) supabaseClient.removeChannel(canal);
        document.removeEventListener('visibilitychange', aoVoltarPraAba);
        clearTimeout(digitandoTimer);
        raiz.innerHTML = '';
      },
    };
  }

  return { montar: montar, verFoto: verFoto, fotoClicavel: fotoClicavel, avatarHtml: avatarHtml, esc: esc, rotuloDia: rotuloDia, hora: hora, chaveDia: chaveDia, injetarCss: injetarCss, ICONES: ICONES };
})();
