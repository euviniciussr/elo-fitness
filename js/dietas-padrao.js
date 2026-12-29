// Reaproveitamento de dietas: copiar de um aluno pra outro, biblioteca de
// dietas padrão e distribuição pra vários alunos. Usado por acervo.html,
// aluno-detalhe.html e montar-dieta.html.
//
// Quem copia de verdade é o banco (migration 0082: atribuir_dieta e
// salvar_dieta_padrao), numa transação só — aqui é a escolha e a confirmação.
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function injetarCss() {
    if (document.getElementById('dp-css')) return;
    const st = document.createElement('style');
    st.id = 'dp-css';
    st.textContent = `
.dp-ov{--dp-bg:#10151f;--dp-bg2:#0d1119;--dp-hover:#131a26;--dp-borda:#1e2633;--dp-t:#e5e9f0;--dp-t2:#9aa4b2;--dp-t3:#7b8594;--dp-aviso:#facc15;--dp-erro:#f87171;--dp-ok:#4ade80;
position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:100005;display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit;}
html[data-tema="claro"] .dp-ov{--dp-bg:#fff;--dp-bg2:#fafafa;--dp-hover:#f4f4f5;--dp-borda:#e4e4e7;--dp-t:#0a0a0a;--dp-t2:#52525b;--dp-t3:#71717a;--dp-aviso:#b45309;--dp-erro:#dc2626;--dp-ok:#16a34a;}
.dp-box{background:var(--dp-bg);border:1px solid var(--dp-borda);border-radius:16px;width:100%;max-width:500px;max-height:88vh;display:flex;flex-direction:column;color:var(--dp-t);overflow:hidden;}
.dp-box *{box-sizing:border-box;font-family:inherit;}
.dp-h{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:20px 22px 12px;}
.dp-tit{font-size:16.5px;font-weight:800;line-height:1.3;}
.dp-sub{font-size:12.5px;color:var(--dp-t2);margin-top:4px;line-height:1.5;overflow-wrap:anywhere;}
.dp-x{width:32px;height:32px;flex:0 0 auto;background:var(--dp-hover);border:1px solid var(--dp-borda);border-radius:8px;color:var(--dp-t2);cursor:pointer;font-size:15px;line-height:1;}
.dp-c{padding:0 22px;overflow-y:auto;flex:1;min-height:0;}
.dp-f{display:flex;gap:10px;flex-wrap:wrap;padding:14px 22px 20px;border-top:1px solid var(--dp-borda);margin-top:12px;}
.dp-in{width:100%;background:var(--dp-bg2);border:1px solid var(--dp-borda);border-radius:9px;padding:11px 13px;color:var(--dp-t);font-size:14px;outline:none;}
.dp-in:focus{border-color:#f97316;}
.dp-lb{display:block;font-size:12px;font-weight:700;color:var(--dp-t2);margin-bottom:6px;}
.dp-chips{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0;}
.dp-chip{background:var(--dp-hover);border:1px solid var(--dp-borda);color:var(--dp-t2);font-size:12px;font-weight:700;padding:7px 11px;border-radius:8px;cursor:pointer;}
.dp-chip.on{background:rgba(249,115,22,.12);border-color:rgba(249,115,22,.4);color:#f97316;}
.dp-todos{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;color:var(--dp-t3);margin-bottom:8px;}
.dp-lk{background:none;border:none;color:#f97316;font-size:12.5px;font-weight:700;cursor:pointer;padding:6px 0;}
.dp-al{display:flex;align-items:center;gap:12px;width:100%;text-align:left;background:var(--dp-bg2);border:1px solid var(--dp-borda);border-radius:10px;padding:10px 12px;margin-bottom:7px;cursor:pointer;color:var(--dp-t);}
.dp-al.on{border-color:#f97316;background:rgba(249,115,22,.08);}
.dp-ck{width:20px;height:20px;flex:0 0 auto;border-radius:6px;border:2px solid var(--dp-t3);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;color:#fff;line-height:1;}
.dp-ck.r{border-radius:50%;}
.on>.dp-ck{background:#f97316;border-color:#f97316;}
.dp-an{font-size:13.5px;font-weight:700;overflow-wrap:anywhere;}
.dp-ad{font-size:11.5px;color:var(--dp-t3);margin-top:2px;overflow-wrap:anywhere;}
.dp-ad.atv{color:var(--dp-aviso);}
.dp-b{flex:1 1 0;min-width:130px;border:none;border-radius:10px;padding:12px 14px;font-size:13.5px;font-weight:700;cursor:pointer;text-align:center;}
.dp-b.p{background:linear-gradient(135deg,#f97316,#ea580c);color:#fff;}
.dp-b.s{background:var(--dp-hover);border:1px solid var(--dp-borda);color:var(--dp-t);}
.dp-b:disabled{opacity:.5;cursor:default;}
.dp-er{color:var(--dp-erro);font-size:12.5px;margin-top:10px;line-height:1.5;}
.dp-vz{font-size:13px;color:var(--dp-t3);text-align:center;padding:26px 8px;line-height:1.5;}
.dp-av{border:1px solid var(--dp-aviso);border-radius:10px;padding:11px 13px;font-size:12.5px;line-height:1.5;margin-bottom:12px;overflow-wrap:anywhere;}
.dp-av b{color:var(--dp-aviso);}
@media (max-width:560px){.dp-ov{padding:0;align-items:flex-end;}.dp-box{max-width:none;max-height:92vh;border-radius:16px 16px 0 0;}.dp-f{padding-bottom:calc(20px + env(safe-area-inset-bottom));}}`;
    document.head.appendChild(st);
  }

  // Moldura única: cada passo troca o conteúdo da mesma caixa.
  function abrirCaixa(aoFechar) {
    injetarCss();
    const ov = el('<div class="pf-dp dp-ov"></div>'); // pf-: escapa do display:block que as páginas aplicam no celular
    const box = el('<div class="dp-box" role="dialog" aria-modal="true"></div>');
    ov.appendChild(box);
    let travada = false, fechada = false;
    const fechar = () => {
      if (travada || fechada) return;
      fechada = true;
      document.removeEventListener('keydown', tecla);
      ov.remove();
      if (aoFechar) aoFechar();
    };
    const tecla = (e) => { if (e.key === 'Escape') fechar(); };
    document.addEventListener('keydown', tecla);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) fechar(); });
    document.body.appendChild(ov);
    return {
      fechar,
      travar(v) { travada = v; },
      passo(titulo, sub) {
        box.innerHTML = '';
        const h = el('<div class="dp-h"><div><div class="dp-tit">' + esc(titulo) + '</div>' + (sub ? '<div class="dp-sub">' + esc(sub) + '</div>' : '') + '</div></div>');
        const x = el('<button type="button" class="dp-x" aria-label="Fechar">×</button>');
        x.addEventListener('click', fechar);
        h.appendChild(x);
        const corpo = el('<div class="dp-c"></div>');
        const rodape = el('<div class="dp-f"></div>');
        box.appendChild(h); box.appendChild(corpo); box.appendChild(rodape);
        return { corpo, rodape };
      }
    };
  }

  function botao(texto, tipo, aoClicar) {
    const b = el('<button type="button" class="dp-b ' + tipo + '"></button>');
    b.textContent = texto;
    b.addEventListener('click', aoClicar);
    return b;
  }

  const urlEditarCopia = (dietaId, aluno) => 'montar-dieta.html?cliente_id=' + aluno.id + '&cliente_nome=' + encodeURIComponent(aluno.nome) + '&copiar_de=' + dietaId;
  const urlDieta = (dietaId, aluno) => 'montar-dieta.html?cliente_id=' + aluno.id + '&cliente_nome=' + encodeURIComponent(aluno.nome) + '&dieta_id=' + dietaId;

  // Alunos do profissional + nome da dieta que cada um enxerga hoje (a
  // habilitada mais recente, mesma regra do app-aluno.html).
  async function carregarAlunos(trainerId) {
    const [cls, ativas] = await Promise.all([
      supabaseClient.from('clientes').select('id, nome, status').eq('trainer_id', trainerId).order('nome'),
      supabaseClient.from('dietas').select('id, cliente_id, nome, created_at').eq('trainer_id', trainerId).eq('habilitado', true).not('cliente_id', 'is', null).order('created_at', { ascending: false })
    ]);
    if (cls.error || ativas.error) throw (cls.error || ativas.error);
    const porAluno = {};
    (ativas.data || []).forEach(d => { if (!porAluno[d.cliente_id]) porAluno[d.cliente_id] = d.nome; });
    return (cls.data || []).map(c => ({ id: c.id, nome: c.nome || 'Sem nome', ativo: c.status === 'ativo', dietaAtiva: porAluno[c.id] || null }));
  }

  // Lista de opções pra quem já tem dieta ativa. Nada vem marcado: a escolha
  // tem que ser do profissional.
  function opcoesDietaAtiva(corpo, comPular, varios, aoEscolher) {
    const ops = [
      ['substituir', 'Substituir a dieta atual', 'A nova passa a valer na hora. A atual fica oculta no histórico, sem ser apagada.'],
      ['adicionar', 'Adicionar sem trocar', varios ? 'Os alunos continuam vendo a dieta atual. A nova entra oculta e você libera quando quiser.' : 'O aluno continua vendo a dieta atual. A nova entra oculta e você libera quando quiser.']
    ];
    if (comPular) ops.push(['pular', 'Pular quem já tem dieta', 'Só recebe quem está sem dieta ativa.']);
    const linhas = ops.map(([valor, titulo, desc]) => {
      const l = el('<button type="button" class="dp-al" data-op="' + valor + '"><span class="dp-ck r"></span><span><span class="dp-an" style="display:block;">' + titulo + '</span><span class="dp-ad" style="display:block;">' + desc + '</span></span></button>');
      l.addEventListener('click', () => { linhas.forEach(o => o.classList.toggle('on', o === l)); aoEscolher(valor); });
      corpo.appendChild(l);
      return l;
    });
  }

  function mensagemErro(error) {
    const m = (error && error.message) || '';
    if (/ALUNO_COM_DIETA_ATIVA/.test(m)) return 'Um dos alunos ganhou uma dieta ativa enquanto você escolhia. Volte e confirme de novo.';
    if (/fetch|network/i.test(m)) return 'Sem conexão com o servidor. Nada foi alterado, tente de novo.';
    return m || 'Não deu certo. Nada foi alterado, tente de novo.';
  }

  // Passo final comum: confirma, grava e mostra o resultado.
  function passoConfirmar(caixa, dieta, alunos, voltar, onFeito) {
    const comAtiva = alunos.filter(a => a.dietaAtiva);
    const varios = alunos.length > 1;
    const { corpo, rodape } = caixa.passo(
      varios ? 'Atribuir a ' + alunos.length + ' alunos?' : 'Atribuir a ' + alunos[0].nome + '?',
      '“' + dieta.nome + '”. ' + (varios ? 'Cada aluno recebe uma cópia própria, que você pode ajustar sem mexer nas outras.' : 'O aluno recebe uma cópia própria. Mudar uma não muda a outra.')
    );
    let escolha = null;
    if (comAtiva.length) {
      const nomes = comAtiva.slice(0, 6).map(a => esc(a.nome) + ' (' + esc(a.dietaAtiva) + ')').join(', ') + (comAtiva.length > 6 ? ' e mais ' + (comAtiva.length - 6) : '');
      corpo.appendChild(el('<div class="dp-av"><b>' + (varios ? plural(comAtiva.length, 'aluno já tem', 'alunos já têm') + ' dieta ativa' : 'Este aluno já tem dieta ativa') + '</b><br>' + nomes + '</div>'));
      opcoesDietaAtiva(corpo, comAtiva.length < alunos.length, varios, v => { escolha = v; ok.disabled = false; });
    }
    if (varios) corpo.appendChild(el('<div class="dp-sub" style="margin:4px 0 0;">' + alunos.map(a => esc(a.nome)).join(' · ') + '</div>'));
    const erro = el('<div class="dp-er" style="display:none;"></div>');
    corpo.appendChild(erro);
    const volta = botao('Voltar', 's', voltar);
    const ok = botao('Confirmar', 'p', async () => {
      ok.disabled = volta.disabled = true; ok.textContent = 'Atribuindo…'; erro.style.display = 'none';
      caixa.travar(true);
      let res;
      try { res = await supabaseClient.rpc('atribuir_dieta', { p_dieta_id: dieta.id, p_cliente_ids: alunos.map(a => a.id), p_se_ativa: escolha }); }
      catch (e) { res = { error: e }; }
      caixa.travar(false);
      if (res.error) {
        erro.textContent = mensagemErro(res.error); erro.style.display = '';
        ok.disabled = volta.disabled = false; ok.textContent = 'Confirmar';
        return;
      }
      passoPronto(caixa, alunos, res.data || []);
      if (onFeito) onFeito();
    });
    ok.disabled = comAtiva.length > 0;
    rodape.appendChild(volta); rodape.appendChild(ok);
  }

  function passoPronto(caixa, alunos, linhas) {
    const rotulo = { criada: 'Já visível para o aluno', substituida: 'Já visível. A dieta anterior ficou oculta', adicionada_oculta: 'Oculta até você liberar', pulado: 'Não recebeu: já tinha dieta ativa' };
    const recebeu = linhas.filter(l => l.dieta_id).length;
    const { corpo, rodape } = caixa.passo(plural(recebeu, 'aluno recebeu', 'alunos receberam') + ' a dieta', recebeu ? 'Toque em um aluno para ajustar a dieta dele.' : '');
    alunos.forEach(a => {
      const l = linhas.find(x => x.aluno_id === a.id);
      if (!l) return;
      const miolo = '<span style="flex:1;min-width:0;"><span class="dp-an" style="display:block;">' + esc(a.nome) + '</span><span class="dp-ad" style="display:block;">' + rotulo[l.resultado] + '</span></span>';
      corpo.appendChild(l.dieta_id
        ? el('<a class="dp-al" style="text-decoration:none;" href="' + esc(urlDieta(l.dieta_id, a)) + '">' + miolo + '<span style="color:#f97316;font-size:12.5px;font-weight:700;">Ajustar ›</span></a>')
        : el('<div class="dp-al" style="cursor:default;">' + miolo + '</div>'));
    });
    rodape.appendChild(botao('Concluir', 'p', caixa.fechar));
  }

  // Escolher um ou vários alunos. `excluirAlunoId` tira o dono da dieta
  // original da lista quando é cópia entre alunos.
  async function atribuir({ dieta, trainerId, excluirAlunoId, onFeito }) {
    const caixa = abrirCaixa();
    const titulo = excluirAlunoId ? 'Copiar dieta para outro aluno' : 'Atribuir a alunos';
    caixa.passo(titulo, '“' + dieta.nome + '”').corpo.appendChild(el('<div class="dp-vz">Carregando alunos…</div>'));

    let todos;
    try { todos = (await carregarAlunos(trainerId)).filter(a => a.id !== excluirAlunoId); }
    catch (e) {
      const p = caixa.passo(titulo);
      p.corpo.appendChild(el('<div class="dp-er">Não deu pra carregar seus alunos. Feche e tente de novo.</div>'));
      p.rodape.appendChild(botao('Fechar', 's', caixa.fechar));
      return;
    }

    const marcados = new Set();
    let busca = '', filtro = 'ativos';
    const FILTROS = [
      ['ativos', 'Ativos', a => a.ativo],
      ['sem', 'Sem dieta', a => a.ativo && !a.dietaAtiva],
      ['com', 'Com dieta', a => a.ativo && !!a.dietaAtiva],
      ['inativos', 'Inativos', a => !a.ativo],
      ['todos', 'Todos', () => true]
    ];

    function passoEscolher() {
      const { corpo, rodape } = caixa.passo(titulo, '“' + dieta.nome + '”. Marque um ou vários alunos.');
      if (!todos.length) {
        corpo.appendChild(el('<div class="dp-vz">' + (excluirAlunoId ? 'Você ainda não tem outro aluno cadastrado.' : 'Você ainda não tem alunos cadastrados.') + '</div>'));
        rodape.appendChild(botao('Fechar', 's', caixa.fechar));
        return;
      }
      const campo = el('<input class="dp-in" type="search" placeholder="Buscar aluno pelo nome" aria-label="Buscar aluno">');
      campo.value = busca;
      campo.addEventListener('input', () => { busca = campo.value; listar(); });
      const chips = el('<div class="dp-chips"></div>');
      const topo = el('<div class="dp-todos"><span></span></div>');
      const marcarTodos = el('<button type="button" class="dp-lk"></button>');
      topo.appendChild(marcarTodos);
      const lista = el('<div></div>');
      corpo.appendChild(campo); corpo.appendChild(chips); corpo.appendChild(topo); corpo.appendChild(lista);

      const editar = botao('Editar antes', 's', () => { window.location.href = urlEditarCopia(dieta.id, todos.find(a => marcados.has(a.id))); });
      editar.title = 'Abre a cópia para ajustar antes de salvar';
      const seguir = botao('', 'p', () => passoConfirmar(caixa, dieta, todos.filter(a => marcados.has(a.id)), passoEscolher, onFeito));
      rodape.appendChild(editar); rodape.appendChild(seguir);

      const visiveis = () => todos.filter(FILTROS.find(f => f[0] === filtro)[2]).filter(a => semAcento(a.nome).includes(semAcento(busca.trim())));

      function listar() {
        chips.innerHTML = '';
        FILTROS.forEach(([k, rotulo, teste]) => {
          const c = el('<button type="button" class="dp-chip' + (filtro === k ? ' on' : '') + '">' + rotulo + ' ' + todos.filter(teste).length + '</button>');
          c.addEventListener('click', () => { filtro = k; listar(); });
          chips.appendChild(c);
        });
        const vis = visiveis();
        const todosMarcados = vis.length > 0 && vis.every(a => marcados.has(a.id));
        topo.firstElementChild.textContent = plural(marcados.size, 'selecionado', 'selecionados');
        marcarTodos.textContent = todosMarcados ? 'Desmarcar estes ' + vis.length : 'Selecionar estes ' + vis.length;
        marcarTodos.style.display = vis.length > 1 ? '' : 'none';
        marcarTodos.onclick = () => { vis.forEach(a => todosMarcados ? marcados.delete(a.id) : marcados.add(a.id)); listar(); };
        lista.innerHTML = '';
        if (!vis.length) lista.appendChild(el('<div class="dp-vz">Nenhum aluno encontrado.</div>'));
        vis.forEach(a => {
          const on = marcados.has(a.id);
          const l = el('<button type="button" class="dp-al' + (on ? ' on' : '') + '" aria-pressed="' + on + '"><span class="dp-ck">' + (on ? '✓' : '') + '</span><span style="min-width:0;"><span class="dp-an" style="display:block;">' + esc(a.nome) + '</span><span class="dp-ad' + (a.dietaAtiva ? ' atv' : '') + '" style="display:block;">' + (a.dietaAtiva ? 'Dieta ativa: ' + esc(a.dietaAtiva) : 'Sem dieta ativa') + '</span></span></button>');
          l.addEventListener('click', () => { on ? marcados.delete(a.id) : marcados.add(a.id); listar(); });
          lista.appendChild(l);
        });
        seguir.textContent = marcados.size > 1 ? 'Atribuir a ' + marcados.size + ' alunos' : 'Atribuir';
        seguir.disabled = !marcados.size;
        editar.style.display = marcados.size === 1 ? '' : 'none';
      }
      listar();
    }
    passoEscolher();
  }

  // "Salvar como padrão" (dieta de aluno) e "Duplicar" (dieta padrão).
  function salvarComoPadrao({ dieta, duplicar, onFeito }) {
    const caixa = abrirCaixa();
    const { corpo, rodape } = caixa.passo(duplicar ? 'Duplicar dieta padrão' : 'Salvar como dieta padrão',
      duplicar ? 'Cria outra dieta padrão igual, para você ajustar.' : 'Guarda uma cópia na sua biblioteca. A dieta do aluno continua como está.');
    corpo.appendChild(el('<label class="dp-lb" for="dp-nome">Nome da dieta padrão</label>'));
    const nome = el('<input class="dp-in" id="dp-nome" maxlength="120" placeholder="Ex: Emagrecimento 2.000 kcal">');
    nome.value = dieta.nome + (duplicar ? ' (cópia)' : '');
    corpo.appendChild(nome);
    const erro = el('<div class="dp-er" style="display:none;"></div>');
    corpo.appendChild(erro);
    const salvar = botao(duplicar ? 'Duplicar' : 'Salvar', 'p', async () => {
      if (!nome.value.trim()) { erro.textContent = 'Dê um nome pra dieta padrão.'; erro.style.display = ''; return; }
      if (salvar.disabled) return;
      const rotulo = salvar.textContent;
      salvar.disabled = true; salvar.textContent = 'Salvando…'; erro.style.display = 'none';
      caixa.travar(true);
      let res;
      try { res = await supabaseClient.rpc('salvar_dieta_padrao', { p_dieta_id: dieta.id, p_nome: nome.value.trim() }); }
      catch (e) { res = { error: e }; }
      caixa.travar(false);
      if (res.error) { erro.textContent = mensagemErro(res.error); erro.style.display = ''; salvar.disabled = false; salvar.textContent = rotulo; return; }
      if (onFeito) onFeito(res.data);
      const p = caixa.passo('Salva na sua biblioteca', '“' + nome.value.trim() + '” está em Acervo › Nutrição › Dietas padrão.');
      p.rodape.appendChild(el('<a class="dp-b s" style="text-decoration:none;" href="montar-dieta.html?dieta_id=' + res.data + '">Editar</a>'));
      p.rodape.appendChild(botao('Concluir', 'p', caixa.fechar));
    });
    nome.addEventListener('keydown', (e) => { if (e.key === 'Enter') salvar.click(); });
    rodape.appendChild(botao('Cancelar', 's', caixa.fechar)); rodape.appendChild(salvar);
    nome.focus(); nome.select();
  }

  // Do perfil do aluno: escolher uma dieta padrão pra ele.
  async function escolherPadrao({ trainerId, aluno, onFeito }) {
    const caixa = abrirCaixa();
    const titulo = 'Usar dieta padrão';
    caixa.passo(titulo).corpo.appendChild(el('<div class="dp-vz">Carregando…</div>'));
    const [padroes, ativa] = await Promise.all([
      supabaseClient.from('dietas').select('id, nome, meta_calorica, refeicoes').eq('trainer_id', trainerId).eq('padrao', true).order('nome'),
      supabaseClient.from('dietas').select('nome').eq('cliente_id', aluno.id).eq('habilitado', true).order('created_at', { ascending: false }).limit(1)
    ]);
    if (padroes.error || ativa.error) {
      const p = caixa.passo(titulo);
      p.corpo.appendChild(el('<div class="dp-er">Não deu pra carregar sua biblioteca. Feche e tente de novo.</div>'));
      p.rodape.appendChild(botao('Fechar', 's', caixa.fechar));
      return;
    }
    const alvo = { id: aluno.id, nome: aluno.nome, dietaAtiva: (ativa.data && ativa.data[0]) ? ativa.data[0].nome : null };
    let sel = null;
    function passo() {
      const { corpo, rodape } = caixa.passo(titulo, 'Escolha qual dieta copiar para ' + aluno.nome + '.');
      if (!padroes.data.length) {
        corpo.appendChild(el('<div class="dp-vz">Sua biblioteca está vazia.<br>Use “Salvar como padrão” em uma dieta pronta ou crie uma do zero.</div>'));
        rodape.appendChild(el('<a class="dp-b p" style="text-decoration:none;" href="montar-dieta.html?padrao=1">Criar dieta padrão</a>'));
        return;
      }
      const editar = botao('Editar antes', 's', () => { window.location.href = urlEditarCopia(sel.id, alvo); });
      const seguir = botao('Atribuir', 'p', () => passoConfirmar(caixa, sel, [alvo], passo, onFeito));
      editar.disabled = seguir.disabled = !sel;
      padroes.data.forEach(d => {
        const l = el('<button type="button" class="dp-al' + (sel === d ? ' on' : '') + '"><span class="dp-ck r"></span><span style="min-width:0;"><span class="dp-an" style="display:block;">' + esc(d.nome) + '</span><span class="dp-ad" style="display:block;">' + esc(d.meta_calorica || 'Meta calórica não definida') + ' · ' + plural((d.refeicoes || []).length, 'refeição', 'refeições') + '</span></span></button>');
        l.addEventListener('click', () => { sel = d; corpo.querySelectorAll('.dp-al').forEach(x => x.classList.toggle('on', x === l)); editar.disabled = seguir.disabled = false; });
        corpo.appendChild(l);
      });
      rodape.appendChild(editar); rodape.appendChild(seguir);
    }
    passo();
  }

  // Usado por montar-dieta.html ao salvar uma cópia editada. Resolve com
  // 'substituir', 'adicionar' ou null (cancelou).
  function perguntarDietaAtiva(nomeAluno, nomeDietaAtiva) {
    return new Promise((resolve) => {
      let escolha = null, confirmou = false;
      const caixa = abrirCaixa(() => resolve(confirmou ? escolha : null));
      const { corpo, rodape } = caixa.passo(nomeAluno + ' já tem dieta ativa', 'Dieta atual: “' + nomeDietaAtiva + '”. O que fazer com ela?');
      const ok = botao('Confirmar', 'p', () => { confirmou = true; caixa.fechar(); });
      ok.disabled = true;
      opcoesDietaAtiva(corpo, false, false, v => { escolha = v; ok.disabled = false; });
      rodape.appendChild(botao('Cancelar', 's', caixa.fechar)); rodape.appendChild(ok);
    });
  }

  window.DietasPadrao = { atribuir, salvarComoPadrao, escolherPadrao, perguntarDietaAtiva };
})();
