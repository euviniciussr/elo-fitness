-- Teste grátis de 30 dias (antes 14) pra campanha de lançamento 2027.
-- Vale só pra cadastro novo de personal; quem já está em teste mantém a data.
-- Funções iguais às da 0059, só muda o prazo. create or replace preserva os
-- grants e o trigger existentes.

create or replace function public.handle_new_trainer()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if coalesce(new.raw_user_meta_data->>'tipo', '') = 'personal' then
    insert into public.trainers (id, nome, email, status_assinatura, trial_termina_em)
    values (
      new.id,
      coalesce(new.raw_user_meta_data->>'nome', new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''),
      new.email, 'trial', current_date + 30
    )
    on conflict (id) do nothing;
  else
    insert into public.contas_aluno (user_id, nome)
    values (new.id, coalesce(new.raw_user_meta_data->>'nome', ''))
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.criar_cadastro_personal(p_nome text)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_user auth.users;
begin
  select * into v_user from auth.users where id = auth.uid();
  if v_user.id is null then
    raise exception 'Faça login primeiro.';
  end if;
  insert into trainers (id, nome, email, status_assinatura, trial_termina_em)
  values (
    v_user.id,
    coalesce(nullif(btrim(p_nome), ''), v_user.raw_user_meta_data->>'nome', ''),
    v_user.email, 'trial', current_date + 30
  )
  on conflict (id) do nothing;
end;
$$;
