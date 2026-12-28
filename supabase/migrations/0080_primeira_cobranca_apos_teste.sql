-- Assinar durante o teste grátis: o cartão é cadastrado na hora, mas a
-- primeira cobrança cai só no fim dos 30 dias (asaas-checkout). Enquanto a
-- cobrança não acontece a conta segue 'trial'; asaas_subscription_id
-- preenchido = cartão já cadastrado.
-- asaas_checkout_id liga o checkout à conta mesmo se o Asaas não repassar o
-- externalReference pros pagamentos da assinatura.
alter table public.trainers
  add column if not exists asaas_checkout_id text,
  add column if not exists asaas_checkout_plano_id uuid references public.planos_assinatura(id);

create or replace function public.lock_trainer_billing_fields()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if auth.role() in ('authenticated', 'anon') then
    new.status_assinatura := old.status_assinatura;
    new.trial_termina_em := old.trial_termina_em;
    new.assinatura_valida_ate := old.assinatura_valida_ate;
    new.asaas_customer_id := old.asaas_customer_id;
    new.asaas_subscription_id := old.asaas_subscription_id;
    new.asaas_checkout_id := old.asaas_checkout_id;
    new.asaas_checkout_plano_id := old.asaas_checkout_plano_id;
    new.plano_id := old.plano_id;
  end if;
  return new;
end;
$$;

-- Quem ainda está dentro do teste antigo de 14 dias passa pros 30 do cadastro.
update public.trainers
set trial_termina_em = created_at::date + 30
where status_assinatura = 'trial'
  and trial_termina_em >= current_date
  and trial_termina_em < created_at::date + 30;
