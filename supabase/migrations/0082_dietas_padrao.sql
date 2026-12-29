-- Reaproveitamento de dietas: biblioteca de dietas padrão, cópia de um aluno
-- pra outro e distribuição pra vários alunos de uma vez.
--
-- Por que uma coluna e não só "cliente_id is null": dietas.cliente_id é
-- "on delete set null", então excluir um aluno faria a dieta individual dele
-- aparecer na biblioteca como se fosse um modelo.
--
-- A biblioteca é exclusiva de cada profissional pela policy que já existe
-- ("trainer vê e edita suas dietas"); aluno nunca lê dieta padrão porque a
-- policy dele exige cliente_id.

alter table dietas add column if not exists padrao boolean not null default false;

-- Até aqui, dieta sem aluno era mostrada como "modelo" no acervo.
update dietas set padrao = true where cliente_id is null and not padrao;

create index if not exists dietas_cliente_id_idx on dietas (cliente_id);

-- Mantém a coluna coerente mesmo com uma aba antiga do app aberta:
-- com aluno nunca é padrão; criada sem aluno sempre é.
create or replace function public.dietas_normaliza_padrao()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.cliente_id is not null then
    new.padrao := false;
  elsif tg_op = 'INSERT' then
    new.padrao := true;
  end if;
  return new;
end;
$$;

drop trigger if exists dietas_normaliza_padrao on dietas;
create trigger dietas_normaliza_padrao
  before insert or update on dietas
  for each row execute function public.dietas_normaliza_padrao();

-- ---------------------------------------------------------------------------
-- Cria uma dieta padrão a partir de qualquer dieta do profissional (de um
-- aluno = "salvar como padrão"; de outra padrão = "duplicar").
-- ---------------------------------------------------------------------------
create or replace function public.salvar_dieta_padrao(p_dieta_id uuid, p_nome text)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  if coalesce(btrim(p_nome), '') = '' then
    raise exception 'Dê um nome pra dieta padrão.';
  end if;

  insert into dietas (trainer_id, cliente_id, padrao, nome, meta_calorica, refeicoes, observacoes,
                      proteina_g, gordura_g, carboidrato_g, habilitado)
  select d.trainer_id, null, true, btrim(p_nome), d.meta_calorica, d.refeicoes, d.observacoes,
         d.proteina_g, d.gordura_g, d.carboidrato_g, true
  from dietas d
  where d.id = p_dieta_id and d.trainer_id = auth.uid()
  returning id into v_id;

  if v_id is null then
    raise exception 'Dieta não encontrada.';
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Copia uma dieta (de aluno ou padrão) pra um ou vários alunos. Cada aluno
-- recebe uma linha própria; tudo acontece numa transação só (ou todos
-- recebem, ou nenhum).
--
-- Dieta ativa = habilitado. O app do aluno mostra só a habilitada mais
-- recente, então criar uma nova por cima trocaria a dieta dele em silêncio.
-- Por isso, se algum aluno já tem dieta ativa, p_se_ativa é obrigatório:
--   'substituir' → a nova fica visível e as ativas são ocultadas (nunca
--                  apagadas: continuam no histórico do aluno)
--   'adicionar'  → a nova entra oculta e a atual continua valendo
--   'pular'      → quem já tem dieta ativa não recebe
-- ---------------------------------------------------------------------------
create or replace function public.atribuir_dieta(p_dieta_id uuid, p_cliente_ids uuid[], p_se_ativa text default null)
returns table (aluno_id uuid, dieta_id uuid, resultado text)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_ids uuid[];
  v_validos int;
  v_com_ativa uuid[];
  v_origem dietas%rowtype;
begin
  if p_se_ativa is not null and p_se_ativa not in ('substituir', 'adicionar', 'pular') then
    raise exception 'Opção inválida: %', p_se_ativa;
  end if;

  select * into v_origem from dietas d where d.id = p_dieta_id and d.trainer_id = auth.uid();
  if not found then
    raise exception 'Dieta não encontrada.';
  end if;

  select array_agg(distinct x) into v_ids from unnest(p_cliente_ids) x where x is not null;
  if v_ids is null then
    raise exception 'Escolha pelo menos um aluno.';
  end if;

  select count(*) into v_validos from clientes c where c.id = any (v_ids) and c.trainer_id = auth.uid();
  if v_validos <> cardinality(v_ids) then
    raise exception 'Um dos alunos escolhidos não está vinculado a você.';
  end if;

  select coalesce(array_agg(distinct d.cliente_id), '{}') into v_com_ativa
  from dietas d
  where d.cliente_id = any (v_ids) and d.trainer_id = auth.uid() and d.habilitado;

  if cardinality(v_com_ativa) > 0 and p_se_ativa is null then
    raise exception 'ALUNO_COM_DIETA_ATIVA';
  end if;

  if p_se_ativa = 'substituir' then
    update dietas d set habilitado = false
    where d.cliente_id = any (v_com_ativa) and d.trainer_id = auth.uid() and d.habilitado;
  end if;

  return query
  with novas as (
    insert into dietas (trainer_id, cliente_id, nome, meta_calorica, refeicoes, observacoes,
                        proteina_g, gordura_g, carboidrato_g, habilitado)
    select auth.uid(), x, v_origem.nome, v_origem.meta_calorica, v_origem.refeicoes, v_origem.observacoes,
           v_origem.proteina_g, v_origem.gordura_g, v_origem.carboidrato_g,
           not (x = any (v_com_ativa) and p_se_ativa = 'adicionar')
    from unnest(v_ids) x
    where not (x = any (v_com_ativa) and p_se_ativa = 'pular')
    returning id, cliente_id
  )
  select x, n.id,
         case when n.id is null then 'pulado'
              when not (x = any (v_com_ativa)) then 'criada'
              when p_se_ativa = 'substituir' then 'substituida'
              else 'adicionada_oculta' end
  from unnest(v_ids) x left join novas n on n.cliente_id = x;
end;
$$;

revoke execute on function public.salvar_dieta_padrao(uuid, text) from public, anon;
revoke execute on function public.atribuir_dieta(uuid, uuid[], text) from public, anon;
grant execute on function public.salvar_dieta_padrao(uuid, text) to authenticated;
grant execute on function public.atribuir_dieta(uuid, uuid[], text) to authenticated;
