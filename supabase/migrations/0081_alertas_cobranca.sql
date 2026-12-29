-- Avisos de problema na cobrança das assinaturas: aparecem no painel ADM e
-- vão por e-mail pro admin marcado com recebe_alertas. Quem escreve são as
-- Edge Functions asaas-checkout e asaas-webhook (service role).
create table if not exists public.alertas_cobranca (
  id uuid primary key default gen_random_uuid(),
  chave text not null unique, -- mesmo problema não gera dois avisos
  tipo text not null,
  trainer_id uuid references public.trainers(id) on delete cascade,
  mensagem text not null,
  detalhe text,
  email_enviado boolean not null default false,
  created_at timestamptz not null default now(),
  resolvido_em timestamptz
);
alter table public.alertas_cobranca enable row level security;
revoke all on public.alertas_cobranca from anon, authenticated;
grant select on public.alertas_cobranca to authenticated;
grant update (resolvido_em) on public.alertas_cobranca to authenticated;
grant all on public.alertas_cobranca to service_role;
create policy "admin lê alertas de cobrança" on public.alertas_cobranca
  for select to authenticated using (public.is_admin());
create policy "admin resolve alertas de cobrança" on public.alertas_cobranca
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.admins add column if not exists recebe_alertas boolean not null default false;
update public.admins set recebe_alertas = true where email = 'contabusinessvini@gmail.com';

-- Senha interna da conferência diária: gerada aqui, lida só pela service
-- role e pelo agendamento. Nunca sai do banco.
create table if not exists public.segredos_internos (
  nome text primary key,
  valor text not null
);
alter table public.segredos_internos enable row level security;
revoke all on public.segredos_internos from anon, authenticated;
grant select on public.segredos_internos to service_role;
insert into public.segredos_internos (nome, valor)
values ('conferencia_cobranca', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (nome) do nothing;

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Todo dia às 9h de Brasília (12h UTC): confere o Asaas contra o app.
select cron.schedule('conferir-cobrancas', '0 12 * * *', $cron$
  select net.http_post(
    url := 'https://wqscmenuuipuehiwpiul.supabase.co/functions/v1/asaas-webhook',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-elo-conferencia',
      (select valor from public.segredos_internos where nome = 'conferencia_cobranca')),
    body := '{"event":"CONFERENCIA_DIARIA"}'::jsonb,
    timeout_milliseconds := 60000
  );
$cron$);
