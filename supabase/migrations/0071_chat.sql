-- Chat estilo Messenger/Instagram entre personal e aluno
-- (docs/superpowers/specs/2026-11-30-chat-personal-aluno-design.md).
-- Estende `mensagens` (0043) com mídia e "visto", adiciona a lista de
-- conversas do personal, liga o realtime e cria o storage privado do chat.

-- 1) Mídia e leitura -----------------------------------------------------
alter table mensagens
  add column if not exists tipo text not null default 'texto',
  add column if not exists midia_path text,
  add column if not exists duracao_seg integer,
  add column if not exists lida_em timestamptz;

alter table mensagens alter column texto drop not null;

alter table mensagens drop constraint if exists mensagens_tipo_check;
alter table mensagens add constraint mensagens_tipo_check
  check (tipo in ('texto', 'imagem', 'audio'));

alter table mensagens drop constraint if exists mensagens_conteudo_check;
alter table mensagens add constraint mensagens_conteudo_check
  check (
    (tipo = 'texto' and texto is not null and length(btrim(texto)) > 0)
    or (tipo in ('imagem', 'audio') and midia_path is not null)
  );

create index if not exists mensagens_cliente_created_idx on mensagens (cliente_id, created_at);
create index if not exists mensagens_trainer_created_idx on mensagens (trainer_id, created_at desc);

-- 2) Marcar como lidas (os dois lados) -----------------------------------
-- O aluno não tem policy de update em mensagens (0043) — de propósito, pra
-- não poder editar texto. Esta função só mexe em lida/lida_em das
-- mensagens do OUTRO lado da conversa de quem chama.
create or replace function public.marcar_mensagens_lidas(p_cliente_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lado text;
  v_n integer;
begin
  select case
           when c.trainer_id = auth.uid() then 'trainer'
           when c.auth_user_id = auth.uid() then 'aluno'
         end
    into v_lado
    from clientes c
   where c.id = p_cliente_id;

  if v_lado is null then
    return 0;
  end if;

  update mensagens
     set lida = true, lida_em = now()
   where cliente_id = p_cliente_id
     and remetente <> v_lado
     and not lida;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke execute on function public.marcar_mensagens_lidas(uuid) from public, anon;
grant execute on function public.marcar_mensagens_lidas(uuid) to authenticated;

-- 3) Lista de conversas do personal --------------------------------------
-- security invoker: as policies de clientes/mensagens decidem o que aparece.
create or replace function public.chat_conversas()
returns table (
  cliente_id uuid,
  nome text,
  status text,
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

-- 4) Realtime ------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'mensagens'
     ) then
    execute 'alter publication supabase_realtime add table public.mensagens';
  end if;
end;
$$;

-- 5) Storage do chat (privado) -------------------------------------------
-- Caminho: <cliente_id>/<arquivo>. Exibição sempre por signed URL.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-midia', 'chat-midia', false, 10485760, array['image/*', 'audio/*'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "chat: personal gerencia midia dos seus alunos" on storage.objects;
create policy "chat: personal gerencia midia dos seus alunos"
  on storage.objects for all
  using (
    bucket_id = 'chat-midia'
    and exists (
      select 1 from clientes
       where clientes.id::text = (storage.foldername(name))[1]
         and clientes.trainer_id = auth.uid()
    )
  )
  with check (
    bucket_id = 'chat-midia'
    and exists (
      select 1 from clientes
       where clientes.id::text = (storage.foldername(name))[1]
         and clientes.trainer_id = auth.uid()
    )
  );

drop policy if exists "chat: aluno le midia da propria conversa" on storage.objects;
create policy "chat: aluno le midia da propria conversa"
  on storage.objects for select
  using (
    bucket_id = 'chat-midia'
    and exists (
      select 1 from clientes
       where clientes.id::text = (storage.foldername(name))[1]
         and clientes.auth_user_id = auth.uid()
    )
  );

drop policy if exists "chat: aluno envia midia na propria conversa" on storage.objects;
create policy "chat: aluno envia midia na propria conversa"
  on storage.objects for insert
  with check (
    bucket_id = 'chat-midia'
    and exists (
      select 1 from clientes
       where clientes.id::text = (storage.foldername(name))[1]
         and clientes.auth_user_id = auth.uid()
    )
  );
