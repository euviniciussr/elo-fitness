-- Valor do plano do aluno (aba Plano em aluno-detalhe.html).
-- clientes.plano_valor + valor no histórico; salvar_plano_aluno ganha
-- p_valor. Valor é opcional (nulo = não informado).

alter table clientes add column if not exists plano_valor numeric(10, 2)
  check (plano_valor is null or plano_valor >= 0);

alter table cliente_planos_historico add column if not exists valor numeric(10, 2);
alter table cliente_planos_historico add column if not exists valor_anterior numeric(10, 2);

-- Histórico passa a registrar valor (e mudança só de valor conta como correção).
create or replace function public.registrar_historico_plano()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_tipo text := nullif(current_setting('elo.plano_tipo', true), '');
begin
  if tg_op = 'INSERT' then
    if nullif(trim(coalesce(new.plano, '')), '') is null and new.plano_data_expiracao is null then
      return new;
    end if;
    v_tipo := 'contratacao';
  else
    if new.plano is not distinct from old.plano
       and new.plano_data_inicio is not distinct from old.plano_data_inicio
       and new.plano_data_expiracao is not distinct from old.plano_data_expiracao
       and new.plano_status is not distinct from old.plano_status
       and new.plano_valor is not distinct from old.plano_valor then
      return new;
    end if;
    if v_tipo is null or v_tipo not in ('contratacao', 'alteracao', 'renovacao', 'correcao', 'cancelamento', 'reativacao') then
      v_tipo := case
        when new.plano_status = 'cancelado' and old.plano_status <> 'cancelado' then 'cancelamento'
        when old.plano_status = 'cancelado' and new.plano_status <> 'cancelado' then 'reativacao'
        when nullif(trim(coalesce(old.plano, '')), '') is null then 'contratacao'
        when new.plano is distinct from old.plano then 'alteracao'
        when old.plano_data_expiracao is not null and new.plano_data_expiracao > old.plano_data_expiracao then 'renovacao'
        else 'correcao'
      end;
    end if;
  end if;

  insert into cliente_planos_historico (
    cliente_id, trainer_id, tipo,
    plano_anterior, inicio_anterior, vencimento_anterior, status_anterior, valor_anterior,
    plano, data_inicio, data_vencimento, status, valor
  ) values (
    new.id, new.trainer_id, v_tipo,
    case when tg_op = 'UPDATE' then old.plano end,
    case when tg_op = 'UPDATE' then old.plano_data_inicio end,
    case when tg_op = 'UPDATE' then old.plano_data_expiracao end,
    case when tg_op = 'UPDATE' then public.plano_situacao(old.plano, old.plano_status, old.plano_data_expiracao) end,
    case when tg_op = 'UPDATE' then old.plano_valor end,
    new.plano, new.plano_data_inicio, new.plano_data_expiracao,
    public.plano_situacao(new.plano, new.plano_status, new.plano_data_expiracao),
    new.plano_valor
  );
  return new;
end;
$$;

drop trigger if exists registrar_historico_plano on clientes;
create trigger registrar_historico_plano
  after insert or update of plano, plano_data_inicio, plano_data_expiracao, plano_status, plano_valor on clientes
  for each row execute function public.registrar_historico_plano();

-- Nova assinatura com p_valor (a antiga é removida pra não ficar ambígua).
drop function if exists public.salvar_plano_aluno(uuid, text, date, date, text, text);
create or replace function public.salvar_plano_aluno(
  p_cliente_id uuid,
  p_plano text,
  p_data_inicio date,
  p_data_vencimento date,
  p_status text default 'ativo',
  p_tipo text default null,
  p_valor numeric default null
)
returns clientes
language plpgsql
security invoker set search_path = public
as $$
declare
  v_cliente clientes;
begin
  if nullif(trim(coalesce(p_plano, '')), '') is null then
    raise exception 'Informe o nome do plano.';
  end if;
  if p_data_inicio is null then
    raise exception 'Informe a data de início do plano.';
  end if;
  if p_data_vencimento is not null and p_data_vencimento < p_data_inicio then
    raise exception 'O vencimento não pode ser antes do início do plano.';
  end if;
  if coalesce(p_status, 'ativo') not in ('ativo', 'cancelado') then
    raise exception 'Status de plano inválido.';
  end if;
  if p_valor is not null and p_valor < 0 then
    raise exception 'O valor do plano não pode ser negativo.';
  end if;

  perform set_config('elo.plano_tipo', coalesce(p_tipo, ''), true);

  update clientes
     set plano = trim(p_plano),
         plano_data_inicio = p_data_inicio,
         plano_data_expiracao = p_data_vencimento,
         plano_status = coalesce(p_status, 'ativo'),
         plano_valor = round(p_valor, 2)
   where id = p_cliente_id
     and trainer_id = auth.uid()
  returning * into v_cliente;

  perform set_config('elo.plano_tipo', '', true);

  if v_cliente.id is null then
    raise exception 'Aluno não encontrado entre os seus alunos.';
  end if;
  return v_cliente;
end;
$$;
revoke execute on function public.salvar_plano_aluno(uuid, text, date, date, text, text, numeric) from public, anon;
grant execute on function public.salvar_plano_aluno(uuid, text, date, date, text, text, numeric) to authenticated;
