// Card de compartilhar o treino finalizado (formato story 1080x1920).
// CardTreino.abrir({ titulo, subtitulo, aluno, data, duracaoSeg, exercicios,
//   series, volumeKg, treinosMes, fotoUrl }) abre um modal com a prévia, troca
// de foto, compartilhar (Web Share com arquivo → Instagram/WhatsApp) e baixar.
(function () {
  const W = 1080, H = 1920;
  const LARANJA = '#f97316';
  const DIAS = ['DOMINGO', 'SEGUNDA', 'TERÇA', 'QUARTA', 'QUINTA', 'SEXTA', 'SÁBADO'];
  const MESES = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];
  const FONTE = '"Barlow Condensed", "Arial Narrow", sans-serif';

  // Barlow Condensed hospedada em assets/fonts (só latin) — não depende do
  // Google Fonts carregar antes de desenhar no canvas.
  let fontesProntas = null;
  function carregarFontes() {
    if (fontesProntas) return fontesProntas;
    const arqs = [['bc-600', 'normal', '600'], ['bc-700', 'normal', '700'], ['bc-700i', 'italic', '700'], ['bc-800i', 'italic', '800'], ['bc-900i', 'italic', '900']];
    fontesProntas = Promise.race([
      new Promise(res => setTimeout(res, 4000)),
      Promise.all(arqs.map(([f, style, weight]) => {
        try {
          const ff = new FontFace('Barlow Condensed', 'url(assets/fonts/' + f + '.woff2)', { style, weight });
          return ff.load().then(x => document.fonts.add(x)).catch(() => {});
        } catch (e) { return Promise.resolve(); }
      }))
    ]);
    return fontesProntas;
  }

  function carregarImg(src, cors) {
    return new Promise((res) => {
      if (!src) return res(null);
      const img = new Image();
      if (cors && !/^blob:|^data:/.test(src)) img.crossOrigin = 'anonymous';
      img.onload = () => res(img);
      img.onerror = () => res(null);
      img.src = src;
    });
  }

  function fmtDuracao(seg) {
    const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = Math.floor(seg % 60);
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') : m + ':' + String(s).padStart(2, '0');
  }
  function fmtNum(n) { return Math.round(n).toLocaleString('pt-BR'); }

  function texto(ctx, str, x, y, fonte, cor, alinh, sombra) {
    ctx.font = fonte; ctx.fillStyle = cor; ctx.textAlign = alinh || 'center'; ctx.textBaseline = 'alphabetic';
    if (sombra) { ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 4; }
    ctx.fillText(str, x, y);
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  }
  // Diminui a fonte até caber na largura.
  function caber(ctx, str, peso, tamanho, maxW) {
    let t = tamanho;
    ctx.font = peso + ' ' + t + 'px ' + FONTE;
    while (t > 20 && ctx.measureText(str).width > maxW) { t -= 4; ctx.font = peso + ' ' + t + 'px ' + FONTE; }
    return peso + ' ' + t + 'px ' + FONTE;
  }

  function desenharFundo(ctx, foto) {
    if (foto) {
      const r = Math.max(W / foto.naturalWidth, H / foto.naturalHeight);
      const w = foto.naturalWidth * r, h = foto.naturalHeight * r;
      ctx.drawImage(foto, (W - w) / 2, (H - h) / 2, w, h);
      let g = ctx.createLinearGradient(0, 0, 0, 420);
      g.addColorStop(0, 'rgba(0,0,0,.6)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, 420);
      g = ctx.createLinearGradient(0, H * 0.42, 0, H);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.45, 'rgba(0,0,0,.72)'); g.addColorStop(1, 'rgba(0,0,0,.94)');
      ctx.fillStyle = g; ctx.fillRect(0, H * 0.42, W, H * 0.58);
      return;
    }
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#11161f'); g.addColorStop(1, '#07090d');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const brilho = ctx.createRadialGradient(W * 0.85, H * 0.3, 0, W * 0.85, H * 0.3, 900);
    brilho.addColorStop(0, 'rgba(249,115,22,.30)'); brilho.addColorStop(1, 'rgba(249,115,22,0)');
    ctx.fillStyle = brilho; ctx.fillRect(0, 0, W, H);
    // faixas diagonais (velocidade)
    ctx.save();
    ctx.translate(W / 2, H * 0.36); ctx.rotate(-0.42);
    [[-420, 26, .16], [-330, 10, .10], [-150, 60, .07], [60, 14, .12], [210, 34, .06], [380, 8, .14]].forEach(([y, h, a]) => {
      ctx.fillStyle = 'rgba(249,115,22,' + a + ')'; ctx.fillRect(-1400, y, 2800, h);
    });
    ctx.restore();
  }

  function desenhar(canvas, d, foto, logo) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    desenharFundo(ctx, foto);
    const M = 84;

    // topo: logo + marca
    if (logo) ctx.drawImage(logo, M, 92, 104, 104);
    texto(ctx, 'ELO', M + 128, 166, 'italic 800 64px ' + FONTE, '#fff', 'left', true);
    ctx.font = 'italic 800 64px ' + FONTE;
    const wElo = ctx.measureText('ELO ').width;
    texto(ctx, 'FITNESS', M + 128 + wElo, 166, 'italic 800 64px ' + FONTE, LARANJA, 'left', true);

    // bloco inferior, de baixo pra cima
    const cx = W / 2;
    let y = H - 110;
    if (d.treinosMes > 0) {
      const mes = MESES[d.data.getMonth()];
      texto(ctx, d.treinosMes + 'º TREINO DE ' + mes + ' · BORA PRA CIMA', cx, y, 'italic 700 38px ' + FONTE, LARANJA, 'center', true);
      y -= 74;
    }
    if (d.aluno) { texto(ctx, d.aluno.toUpperCase(), cx, y, caber(ctx, d.aluno.toUpperCase(), 'italic 800', 60, W - 2 * M), '#fff', 'center', true); y -= 96; }

    // linha de estatísticas
    const stats = [['Exercícios', String(d.exercicios)], ['Séries', String(d.series)]];
    if (d.volumeKg > 0) stats.push(['Volume', fmtNum(d.volumeKg) + ' kg']);
    else if (d.treinosMes > 0) stats.push(['No mês', String(d.treinosMes)]);
    const col = (W - 2 * M) / stats.length;
    stats.forEach(([rot, val], i) => {
      const x = M + col * i + col / 2;
      texto(ctx, val, x, y, caber(ctx, val, 'italic 800', 92, col - 20), '#fff', 'center', true);
      texto(ctx, rot.toUpperCase(), x, y - 104, '600 36px ' + FONTE, 'rgba(255,255,255,.72)', 'center', true);
    });
    y -= 190;

    // número grande + legenda
    const temTempo = d.duracaoSeg > 0;
    const grande = temTempo ? fmtDuracao(d.duracaoSeg) : String(d.series);
    const legenda = (temTempo ? (d.duracaoSeg >= 3600 ? 'HORAS DE TREINO' : 'MINUTOS DE TREINO') : 'SÉRIES CONCLUÍDAS') + ' · ' + String(d.titulo || 'TREINO').toUpperCase();
    texto(ctx, legenda, cx, y, caber(ctx, legenda, '700', 50, W - 2 * M), '#fff', 'center', true);
    y -= 70;
    texto(ctx, grande, cx, y, caber(ctx, grande, 'italic 900', 330, W - 2 * M), LARANJA, 'center', true);
    y -= 300;

    const dataStr = DIAS[d.data.getDay()] + ', ' + String(d.data.getDate()).padStart(2, '0') + '/' + String(d.data.getMonth() + 1).padStart(2, '0');
    const sub = d.subtitulo ? String(d.subtitulo).toUpperCase() + ' · ' + dataStr : 'TREINO FINALIZADO · ' + dataStr;
    texto(ctx, sub, cx, y, caber(ctx, sub, 'italic 700', 44, W - 2 * M), LARANJA, 'center', true);
  }

  function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

  async function abrir(d) {
    d = Object.assign({ exercicios: 0, series: 0, volumeKg: 0, treinosMes: 0, duracaoSeg: 0, data: new Date() }, d || {});
    const ov = el(
      '<div style="position:fixed;inset:0;z-index:9999;background:rgba(3,5,8,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;gap:14px;box-sizing:border-box;overflow:hidden;font-family:\'Plus Jakarta Sans\',sans-serif;">' +
        '<button type="button" data-a="fechar" aria-label="Fechar" style="position:absolute;top:12px;right:14px;background:none;border:none;color:#9aa4b2;font-size:30px;line-height:1;cursor:pointer;">×</button>' +
        '<div style="font-size:13px;font-weight:800;color:#e5e9f0;letter-spacing:.04em;">COMPARTILHE SEU TREINO</div>' +
        '<canvas width="' + W + '" height="' + H + '" style="display:block;width:min(calc(66vh * 9 / 16),calc(100vw - 32px),380px);height:auto;aspect-ratio:9/16;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.6);background:#0b0e14;"></canvas>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;width:100%;max-width:420px;">' +
          '<label style="flex:1;min-width:120px;text-align:center;background:#131a26;border:1px solid #1e2633;color:#c7ccd6;font-size:13px;font-weight:700;padding:12px;border-radius:11px;cursor:pointer;">' +
            '<span data-a="fotolabel">Trocar foto</span><input type="file" accept="image/*" data-a="foto" style="display:none;"></label>' +
          '<button type="button" data-a="baixar" style="flex:1;min-width:120px;background:#131a26;border:1px solid #1e2633;color:#c7ccd6;font-family:inherit;font-size:13px;font-weight:700;padding:12px;border-radius:11px;cursor:pointer;">Baixar</button>' +
          '<button type="button" data-a="compartilhar" style="flex-basis:100%;background:linear-gradient(135deg,#f97316,#ea580c);border:none;color:#fff;font-family:inherit;font-size:14px;font-weight:800;padding:14px;border-radius:12px;cursor:pointer;letter-spacing:.02em;">COMPARTILHAR</button>' +
        '</div>' +
      '</div>');
    document.body.appendChild(ov);
    const canvas = ov.querySelector('canvas');
    const q = (a) => ov.querySelector('[data-a="' + a + '"]');
    const fechar = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') fechar(); };
    document.addEventListener('keydown', onKey);
    q('fechar').onclick = fechar;
    ov.addEventListener('click', (e) => { if (e.target === ov) fechar(); });

    const [, logo, fotoIni] = await Promise.all([carregarFontes(), carregarImg('assets/brand/logo.png', false), carregarImg(d.fotoUrl, true)]);
    let foto = fotoIni;
    q('fotolabel').textContent = foto ? 'Trocar foto' : 'Adicionar foto';
    const redesenhar = () => desenhar(canvas, d, foto, logo);
    redesenhar();

    q('foto').onchange = async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      const img = await carregarImg(URL.createObjectURL(f), false);
      if (img) { foto = img; q('fotolabel').textContent = 'Trocar foto'; redesenhar(); }
    };

    const gerarArquivo = () => new Promise((res) => canvas.toBlob((b) => res(b ? new File([b], 'treino-elo-fitness.png', { type: 'image/png' }) : null), 'image/png'));
    const baixar = (file) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = file.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    q('baixar').onclick = async () => { const f = await gerarArquivo(); if (f) baixar(f); };
    q('compartilhar').onclick = async () => {
      let f;
      try { f = await gerarArquivo(); } catch (e) { f = null; }
      if (!f) { alert('Não foi possível gerar a imagem. Tente trocar a foto.'); return; }
      if (navigator.canShare && navigator.canShare({ files: [f] })) {
        try { await navigator.share({ files: [f] }); } catch (e) { /* cancelado */ }
      } else {
        baixar(f);
      }
    };
  }

  window.CardTreino = { abrir, desenhar, fmtDuracao };
})();
