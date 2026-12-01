-- Foto de perfil do aluno visível pro personal.
-- Até aqui o caminho da foto ficava só em auth user_metadata
-- (foto_perfil_aluno), que o personal não consegue ler. Agora também fica em
-- clientes.foto_url (bucket público fotos-perfil, mesmo padrão de
-- trainers.foto_url), e a lista de conversas do chat devolve a foto.

alter table clientes add column if not exists foto_url text;

-- O aluno não tem policy de update em clientes; esta função só grava a
-- própria foto, e só um caminho dentro da própria pasta do bucket.
create or replace function public.definir_minha_foto_aluno(p_path text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if p_path is not null and p_path not like auth.uid()::text || '/%' then
    raise exception 'caminho de foto inválido';
  end if;
  update clientes set foto_url = p_path where auth_user_id = auth.uid();
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke execute on function public.definir_minha_foto_aluno(text) from public, anon;
grant execute on function public.definir_minha_foto_aluno(text) to authenticated;

-- Fotos que alunos já tinham trocado antes desta migration.
update clientes c
   set foto_url = u.raw_user_meta_data ->> 'foto_perfil_aluno'
  from auth.users u
 where c.auth_user_id = u.id
   and coalesce(u.raw_user_meta_data ->> 'foto_perfil_aluno', '') <> ''
   and c.foto_url is distinct from (u.raw_user_meta_data ->> 'foto_perfil_aluno');

-- chat_conversas() passa a devolver a foto (muda o tipo de retorno, por isso
-- drop + create).
drop function if exists public.chat_conversas();
create function public.chat_conversas()
returns table (
  cliente_id uuid,
  nome text,
  status text,
  foto_url text,
  ultima_texto text,
  ultima_tipo text,
  ultima_remetente text,
  ultima_em timestamptz,
  nao_lidas integer
)
language sql
stable
security invoker
set search_path = public
as $$
  select c.id,
         c.nome,
         c.status,
         c.foto_url,
         u.texto,
         u.tipo,
         u.remetente,
         u.created_at,
         coalesce(n.qtd, 0)::integer
    from clientes c
    left join lateral (
      select m.texto, m.tipo, m.remetente, m.created_at
        from mensagens m
       where m.cliente_id = c.id
       order by m.created_at desc
       limit 1
    ) u on true
    left join lateral (
      select count(*) as qtd
        from mensagens m
       where m.cliente_id = c.id
         and m.remetente = 'aluno'
         and not m.lida
    ) n on true
   where c.trainer_id = auth.uid()
   order by u.created_at desc nulls last, c.nome;
$$;

revoke execute on function public.chat_conversas() from public, anon;
grant execute on function public.chat_conversas() to authenticated;
