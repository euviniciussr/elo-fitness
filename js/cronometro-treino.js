// Cronômetro do treino (iniciar / pausar), sem depender de o aluno marcar as
// séries. Guarda horários, não contagem: tela bloqueada, app fechado ou
// celular reiniciado não perdem tempo. Fica no aparelho (localStorage); em
// outro aparelho o card volta a usar as marcações (CardTreino.calcularDuracao).
//
// Quem esquece de marcar também esquece de iniciar e de despausar, então:
//  - marcar série ou exercício inicia, e tira da pausa, sozinho;
//  - 90 min sem nenhum sinal: a tela pergunta se conta esse tempo;
//  - finalizar sem responder conta só até o último sinal e pede conferência.
(function () {
  const MIN = 60000;
  const PARADO = 90 * MIN;        // mesma régua do CardTreino (PAUSA_MAX)
  const MAX_SEM_MARCAR = 150 * MIN; // iniciou e só voltou pra finalizar
  const PAUSA_SUSPEITA = 10 * MIN;  // finalizou ainda pausado: treinou sem despausar?
  const VALIDADE = 12 * 60 * MIN;

  function criar(alunoId) {
    const CHAVE = 'cronoTreino:' + alunoId;
    let mapa = {};
    try { mapa = JSON.parse(localStorage.getItem(CHAVE) || '{}') || {}; } catch (e) { mapa = {}; }
    const salvar = () => { try { localStorage.setItem(CHAVE, JSON.stringify(mapa)); } catch (e) {} };

    // s = { data, inicio, sinal, sinais, pausas: [[ini, fim|null]], fim, incerto, manual }
    // Treino em andamento atravessa a meia-noite; finalizado vale só no dia.
    function pegar(id, data, agora) {
      const s = mapa[id];
      if (!s) return null;
      if (s.data === data) return s;
      return (s.inicio && !s.fim && agora != null && agora - s.inicio < VALIDADE) ? s : null;
    }
    const pausaAberta = (s) => { const p = s.pausas[s.pausas.length - 1]; return p && p[1] == null ? p : null; };
    function ativoAte(s, ate) {
      return Math.max(0, s.pausas.reduce((ms, [a, b]) => ms - Math.max(0, Math.min(b == null ? ate : b, ate) - Math.min(a, ate)), ate - s.inicio));
    }
    function fecharPausa(s, agora) { const p = pausaAberta(s); if (p) p[1] = agora; }

    function iniciar(id, data, agora) {
      const s = pegar(id, data, agora);
      if (s && s.inicio) return;
      Object.keys(mapa).forEach(k => {
        const o = mapa[k];
        // Um treino por vez; restos de outros dias saem.
        if (!pegar(k, data, agora)) delete mapa[k];
        else if (k !== id && o.inicio && !o.fim && !pausaAberta(o)) o.pausas.push([agora, null]);
      });
      mapa[id] = { data, inicio: agora, sinal: agora, sinais: 0, pausas: [], fim: null, incerto: false, manual: 0 };
      salvar();
    }
    function pausar(id, data, agora) {
      const s = pegar(id, data, agora);
      if (!s || !s.inicio || s.fim || pausaAberta(s)) return;
      s.pausas.push([agora, null]); s.sinal = agora; salvar();
    }
    function retomar(id, data, agora) {
      const s = pegar(id, data, agora);
      if (!s || !s.inicio || s.fim) return;
      fecharPausa(s, agora); s.sinal = agora; salvar();
    }
    // Aluno marcou série/exercício.
    function atividade(id, data, agora) {
      const s = pegar(id, data, agora);
      if (!s || !s.inicio) { if (!s || !s.manual) iniciar(id, data, agora); return; }
      if (s.fim) {
        // Finalizou cedo sem querer e seguiu treinando.
        if (agora - s.fim > PARADO) return;
        s.fim = agora; s.incerto = false;
      }
      fecharPausa(s, agora);
      // Buraco longo entre dois sinais, sem resposta na tela: não foi treino.
      if (!s.fim && agora - s.sinal > PARADO) { s.pausas.push([s.sinal, agora]); s.duvida = true; }
      s.sinal = agora; s.sinais++; salvar();
    }
    // Resposta à pergunta "esse tempo foi de treino?".
    function contarParado(id, data, agora, contar) {
      const s = pegar(id, data, agora);
      if (!s || !s.inicio || s.fim) return;
      if (!contar) s.pausas.push([s.sinal, agora]);
      s.sinal = agora; s.confirmado = true; salvar();
    }
    function finalizar(id, data, agora) {
      const s = pegar(id, data, agora);
      if (!s || !s.inicio || s.fim) return;
      const p = pausaAberta(s);
      s.data = data; s.incerto = !!s.duvida; s.fim = agora;
      if (p) {
        s.fim = p[0];
        if (agora - p[0] > PAUSA_SUSPEITA) s.incerto = true;
      } else if (agora - s.sinal > PARADO) {
        s.incerto = true;
        if (s.sinais || s.confirmado) s.fim = s.sinal;
        else if (agora - s.inicio > MAX_SEM_MARCAR) s.fim = s.inicio;
      }
      salvar();
    }
    // "Desfazer" a finalização.
    function reabrir(id, data, agora) {
      const s = pegar(id, data, agora);
      if (!s || !s.fim) return;
      if (!pausaAberta(s) && agora - s.fim > PARADO) s.pausas.push([s.fim, agora]);
      s.fim = null; s.incerto = false; s.manual = 0; s.sinal = agora; salvar();
    }
    // Tempo digitado no card. Vale também sem cronômetro.
    function corrigir(id, data, seg) {
      const s = pegar(id, data) || (mapa[id] = { data, pausas: [], fim: 1 });
      s.manual = seg > 0 ? seg : 0; salvar();
    }

    function ver(id, data, agora) {
      const s = pegar(id, data, agora);
      if (!s || !s.inicio) return null;
      const p = s.fim ? null : pausaAberta(s);
      return {
        ms: ativoAte(s, s.fim || agora), finalizado: !!s.fim, pausado: !!p, pausadoMs: p ? agora - p[0] : 0,
        parado: !s.fim && !p && agora - s.sinal > PARADO, paradoMs: agora - s.sinal
      };
    }
    // null = não houve cronômetro; quem chama usa as marcações.
    // series = séries feitas; previstas = séries da ficha.
    function resultado(id, data, series, previstas) {
      const s = pegar(id, data);
      if (!s) return null;
      if (s.manual) return { seg: s.manual, incerto: false };
      if (!s.inicio || !s.fim) return null;
      const seg = Math.round(ativoAte(s, s.fim) / 1000);
      if (seg < 120) return { seg: 0, incerto: true };
      const base = series || previstas || 0;
      return { seg, incerto: s.incerto || (base >= 6 && seg / base < 75) };
    }
    return { iniciar, pausar, retomar, atividade, contarParado, finalizar, reabrir, corrigir, ver, resultado };
  }

  window.CronometroTreino = { criar };
})();
