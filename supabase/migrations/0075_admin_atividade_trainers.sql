-- Painel ADM: ficha do personal e lista "precisa de atenção".
-- 1) trainers.ultimo_acesso_em: gravado pelo próprio personal ao abrir o
--    painel (auth-guard chama registrar_acesso_trainer, no máximo 1x/hora).
--    last_sign_in_at do Auth só muda no login, e a sessão fica aberta por
--    semanas — não serve pra medir uso.
-- 2) admin_resumo_trainers(): uma linha por personal com e-mail de login,
--    último acesso e volume de uso. Só admin.

alter table trainers add column if not exists ultimo_acesso_em timestamptz;

create or replace function public.registrar_acesso_trainer()
returns void
language sql
security definer set search_path = public
as $$
  update trainers
     set ultimo_acesso_em = now()
   where id = auth.uid()
     and (ultimo_acesso_em is null or ultimo_acesso_em < now() - interval '1 hour');
$$;
revoke execute on function public.registrar_acesso_trainer() from public, anon;
grant execute on function public.registrar_acesso_trainer() to authenticated;

create or replace function public.admin_resumo_trainers()
returns table (
  trainer_id uuid,
  email text,
  telefone text,
  ultimo_acesso timestamptz,
  alunos int,
  alunos_ativos int,
  alunos_com_app int,
  treinos int,
  dietas int,
  treinos_feitos_30d int,
  ultima_atividade timestamptz
)
language plpgsql stable
security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Apenas admin.' using errcode = '42501';
  end if;
  return query
    select t.id,
      u.email::text,
      t.telefone,
      greatest(t.ultimo_acesso_em, u.last_sign_in_at),
      (select count(*)::int from clientes c where c.trainer_id = t.id),
      (select count(*)::int from clientes c where c.trainer_id = t.id and c.status = 'ativo'),
      (select count(*)::int from clientes c where c.trainer_id = t.id and c.auth_user_id is not null),
      (select count(*)::int from treinos tr where tr.trainer_id = t.id),
      (select count(*)::int from dietas d where d.trainer_id = t.id),
      (select count(*)::int from treino_execucoes e where e.trainer_id = t.id and e.data >= current_date - 30),
      greatest(
        (select max(c.created_at) from clientes c where c.trainer_id = t.id),
        (select max(tr.created_at) from treinos tr where tr.trainer_id = t.id),
        (select max(d.created_at) from dietas d where d.trainer_id = t.id)
      )
    from trainers t
    left join auth.users u on u.id = t.id;
end;
$$;
revoke execute on function public.admin_resumo_trainers() from public, anon;
grant execute on function public.admin_resumo_trainers() to authenticated;
