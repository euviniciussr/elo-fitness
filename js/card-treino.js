// Card de compartilhar o treino finalizado (formato story 1080x1920).
// CardTreino.abrir({ titulo, subtitulo, aluno, data, duracaoSeg, exercicios,
//   series, volumeKg, treinosMes, fotoUrl }) abre um modal com a prévia, troca
// de foto, compartilhar (Web Share com arquivo → Instagram/WhatsApp) e baixar.
// aoMudarTempo(seg) avisa quando o aluno corrige o tempo no card.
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

  // Tempo de treino = soma dos intervalos entre as marcações do dia (séries
  // e exercícios) até a finalização. Intervalo acima de PAUSA_MAX não conta:
  // é quem esqueceu de finalizar ou parou e voltou depois. Nos treinos reais
  // os intervalos normais vão até uns 85 min (quem marca tudo no fim) e os
  // esquecimentos começam em 143. Finalizar antes de marcar não encurta o
  // tempo. `incerto` = vale pedir pro aluno conferir.
  const PAUSA_MAX = 90 * 60000;
  function calcularDuracao(marcas, fimMs, series) {
    const ts = (marcas || []).slice().sort((a, b) => a - b);
    if (!ts.length) return { seg: 0, incerto: true };
    if (fimMs > ts[0]) { ts.push(fimMs); ts.sort((a, b) => a - b); }
    let ms = 0, pausa = false;
    for (let i = 1; i < ts.length; i++) {
      const d = ts[i] - ts[i - 1];
      if (d > PAUSA_MAX) pausa = true; else ms += d;
    }
    const seg = Math.round(ms / 1000);
    if (seg < 120) return { seg: 0, incerto: true };
    // Menos de 75s por série (com o descanso) = marcou tudo depois.
    return { seg, incerto: pausa || (series >= 6 && seg / series < 75) };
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
    const stats = [['Exercícios', String(d.exercicios)]];
    if (d.series > 0) stats.push(['Séries', String(d.series)]);
    if (d.volumeKg > 0) stats.push(['Volume', fmtNum(d.volumeKg) + ' kg']);
    if (stats.length < 3 && d.treinosMes > 0) stats.push(['No mês', String(d.treinosMes)]);
    const col = (W - 2 * M) / stats.length;
    stats.forEach(([rot, val], i) => {
      const x = M + col * i + col / 2;
      texto(ctx, val, x, y, caber(ctx, val, 'italic 800', 92, col - 20), '#fff', 'center', true);
      texto(ctx, rot.toUpperCase(), x, y - 104, '600 36px ' + FONTE, 'rgba(255,255,255,.72)', 'center', true);
    });
    y -= 190;

    // número grande (tempo de treino) + legenda
    const temTempo = d.duracaoSeg > 0;
    const grande = temTempo ? fmtDuracao(d.duracaoSeg) : String(d.exercicios);
    const legenda = temTempo ? (d.duracaoSeg >= 3600 ? 'HORAS DE TREINO' : 'MINUTOS DE TREINO') : 'EXERCÍCIOS CONCLUÍDOS';
    texto(ctx, legenda, cx, y, caber(ctx, legenda, '700', 50, W - 2 * M), '#fff', 'center', true);
    y -= 70;
    texto(ctx, grande, cx, y, caber(ctx, grande, 'italic 900', 330, W - 2 * M), LARANJA, 'center', true);
    y -= 300;

    const dataStr = DIAS[d.data.getDay()] + ', ' + String(d.data.getDate()).padStart(2, '0') + '/' + String(d.data.getMonth() + 1).padStart(2, '0');
    // Nome do treino exatamente como o personal escreveu na ficha.
    const sub = (d.titulo ? String(d.titulo).toUpperCase() : 'TREINO FINALIZADO') + ' · ' + dataStr;
    texto(ctx, sub, cx, y, caber(ctx, sub, 'italic 700', 44, W - 2 * M), LARANJA, 'center', true);
  }

  function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

  async function abrir(d) {
    d = Object.assign({ exercicios: 0, series: 0, volumeKg: 0, treinosMes: 0, duracaoSeg: 0, data: new Date() }, d || {});
    const btn = 'background:#131a26;border:1px solid #1e2633;color:#c7ccd6;font-family:inherit;font-size:13px;font-weight:700;padding:12px;border-radius:11px;cursor:pointer;box-sizing:border-box;';
    // 16px: abaixo disso o iPhone dá zoom na página ao tocar no campo.
    const campoTempo = (a, rotulo) => '<input type="text" inputmode="numeric" maxlength="3" data-a="' + a + '" aria-label="' + rotulo + '" placeholder="0" style="width:46px;height:34px;background:#0b0e14;border:1px solid #2a3444;border-radius:8px;color:#fff;font-family:inherit;font-size:16px;font-weight:800;text-align:center;outline:none;padding:0;box-sizing:border-box;">';
    const ov = el(
      '<div style="position:fixed;top:0;left:0;width:100%;height:100%;z-index:9999;background:rgba(3,5,8,.95);overflow-y:auto;-webkit-overflow-scrolling:touch;font-family:\'Plus Jakarta Sans\',sans-serif;box-sizing:border-box;">' +
        '<button type="button" data-a="fechar" aria-label="Fechar" style="position:fixed;top:10px;right:12px;z-index:2;background:rgba(0,0,0,.4);border:none;border-radius:50%;width:40px;height:40px;color:#e5e9f0;font-size:28px;line-height:1;cursor:pointer;">×</button>' +
        '<div style="width:100%;max-width:400px;margin:0 auto;padding:14px 16px 20px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;gap:12px;">' +
          '<div style="font-size:13px;font-weight:800;color:#e5e9f0;letter-spacing:.04em;padding-top:4px;">COMPARTILHE SEU TREINO</div>' +
          '<canvas width="' + W + '" height="' + H + '" style="display:block;margin:0 auto;height:min(calc(100vh - 350px),calc((100vw - 32px) * 16 / 9),640px);height:min(calc(100dvh - 350px),calc((100vw - 32px) * 16 / 9),640px);min-height:320px;width:auto;max-width:100%;aspect-ratio:9/16;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.6);background:#0b0e14;"></canvas>' +
          '<div data-a="tempobox" style="' + btn + 'width:100%;padding:7px 12px;display:flex;align-items:center;justify-content:center;gap:7px;cursor:default;">⏱ Tempo de treino' +
            campoTempo('horas', 'Horas') + 'h' + campoTempo('minutos', 'Minutos') + 'min' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%;">' +
            '<label style="' + btn + 'text-align:center;"><span data-a="fotolabel">Foto</span><input type="file" accept="image/*" data-a="foto" style="display:none;"></label>' +
            '<button type="button" data-a="baixar" style="' + btn + '">Baixar</button>' +
          '</div>' +
          '<button type="button" data-a="compartilhar" style="width:100%;background:linear-gradient(135deg,#f97316,#ea580c);border:none;color:#fff;font-family:inherit;font-size:14px;font-weight:800;padding:15px;border-radius:12px;cursor:pointer;letter-spacing:.02em;">COMPARTILHAR NOS STORIES</button>' +
          '<div data-a="dica" style="font-size:11.5px;color:#7d8696;text-align:center;line-height:1.4;">Toque em compartilhar e escolha <b style="color:#c7ccd6;">Instagram → Story</b> (ou WhatsApp).</div>' +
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
    q('fotolabel').textContent = foto ? 'Trocar foto' : '+ Foto';
    // O arquivo é gerado logo após cada desenho: no iOS o navigator.share
    // precisa ser chamado direto no toque, sem esperar o toBlob.
    let arquivo = null, geracao = 0;
    const redesenhar = () => {
      desenhar(canvas, d, foto, logo);
      const g = ++geracao; arquivo = null;
      canvas.toBlob((b) => { if (g === geracao && b) arquivo = new File([b], 'treino-elo-fitness.png', { type: 'image/png' }); }, 'image/png');
    };
    const horas = q('horas'), minutos = q('minutos');
    const preencherTempo = () => {
      const m = Math.round(d.duracaoSeg / 60);
      horas.value = m ? Math.floor(m / 60) : '';
      minutos.value = m ? String(m % 60).padStart(2, '0') : '';
    };
    preencherTempo();
    if (d.tempoIncerto) {
      q('tempobox').style.borderColor = LARANJA;
      q('dica').innerHTML = '<b style="color:' + LARANJA + ';">' + (d.duracaoSeg > 0 ? 'Confira o tempo do treino' : 'Coloque o tempo do treino') + '</b> no campo ⏱ antes de compartilhar.';
    }
    [horas, minutos].forEach((campo) => {
      campo.onfocus = () => campo.select();
      campo.oninput = () => {
        campo.value = campo.value.replace(/\D/g, '');
        const m = (parseInt(horas.value, 10) || 0) * 60 + (parseInt(minutos.value, 10) || 0);
        d.duracaoSeg = Math.min(m, 600) * 60;
        redesenhar();
        if (d.aoMudarTempo) d.aoMudarTempo(d.duracaoSeg);
      };
      // Quem digita 75 nos minutos vê 1h15 ao sair do campo.
      campo.onblur = preencherTempo;
    });
    redesenhar();

    q('foto').onchange = async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      const img = await carregarImg(URL.createObjectURL(f), false);
      if (img) { foto = img; q('fotolabel').textContent = 'Trocar foto'; redesenhar(); }
    };

    const pegarArquivo = () => arquivo ? Promise.resolve(arquivo) : new Promise((res) => canvas.toBlob((b) => res(b ? new File([b], 'treino-elo-fitness.png', { type: 'image/png' }) : null), 'image/png'));
    const baixar = (file) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = file.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    q('baixar').onclick = async () => { const f = await pegarArquivo(); if (f) baixar(f); };
    q('compartilhar').onclick = async () => {
      const f = arquivo || await pegarArquivo();
      if (!f) { q('dica').textContent = 'Não foi possível gerar a imagem. Tente trocar a foto.'; return; }
      if (navigator.canShare && navigator.canShare({ files: [f] })) {
        try { await navigator.share({ files: [f] }); }
        catch (e) { if (e && e.name !== 'AbortError') baixar(f); }
      } else {
        baixar(f);
        q('dica').textContent = 'Imagem salva. Abra o Instagram e poste nos Stories.';
      }
    };
  }

  window.CardTreino = { abrir, desenhar, fmtDuracao, calcularDuracao };
})();
