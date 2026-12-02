-- Comissão do afiliado passa a ser sobre o valor LÍQUIDO da mensalidade
-- (o que entra na conta depois da taxa do Asaas — valor_liquido, 0076).
-- Sem líquido gravado (pagamento antigo), cai no bruto como antes.
-- O webhook grava valor_liquido no mesmo upsert, antes de chamar esta função.
create or replace function public.registrar_comissao_afiliado(p_asaas_payment_id text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_pag assinatura_pagamentos;
  v_af afiliados;
  v_qtd int;
  v_id uuid;
  v_base numeric(10,2);
begin
  select * into v_pag from assinatura_pagamentos where asaas_payment_id = p_asaas_payment_id;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'pagamento_inexistente'); end if;
  select a.* into v_af from trainers t join afiliados a on a.id = t.afiliado_id
    where t.id = v_pag.trainer_id and a.ativo;
  if not found then return jsonb_build_object('ok', true, 'comissao', false); end if;
  v_base := coalesce(v_pag.valor_liquido, v_pag.valor);
  if coalesce(v_base, 0) <= 0 then return jsonb_build_object('ok', true, 'comissao', false); end if;
  if v_af.comissao_meses is not null then
    select count(*) into v_qtd from comissoes_afiliado
      where trainer_id = v_pag.trainer_id and afiliado_id = v_af.id and status <> 'cancelado';
    if v_qtd >= v_af.comissao_meses then return jsonb_build_object('ok', true, 'comissao', false, 'motivo', 'limite_meses'); end if;
  end if;
  insert into comissoes_afiliado (afiliado_id, trainer_id, assinatura_pagamento_id, valor_base, pct, valor)
  values (v_af.id, v_pag.trainer_id, v_pag.id, v_base, v_af.comissao_pct, round(v_base * v_af.comissao_pct / 100, 2))
  on conflict (assinatura_pagamento_id) do nothing
  returning id into v_id;
  return jsonb_build_object('ok', true, 'comissao', v_id is not null);
end;
$$;
revoke execute on function public.registrar_comissao_afiliado(text) from public, anon, authenticated;
