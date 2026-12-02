-- Bug: a anamnese salva rascunho 0,8s depois que o aluno para de digitar.
-- Digitando "77" com uma pausa no meio, o 1º autosave gravava peso_kg = 7 e
-- o trigger criava o registro de peso inicial com 7; o autosave seguinte
-- atualizava a anamnese pra 77, mas o registro já existia e ficava 7
-- (mesma coisa com decimais: 85 em vez de 85,4).
-- Agora o registro que veio da anamnese (origem = 'anamnese') acompanha o
-- peso_kg da anamnese. Registro manual nunca é tocado.

create or replace function public.criar_peso_inicial_da_anamnese()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if new.peso_kg is null then
    return new;
  end if;
  if exists (select 1 from registros_peso where cliente_id = new.cliente_id and origem = 'anamnese') then
    update registros_peso
       set peso = new.peso_kg
     where cliente_id = new.cliente_id
       and origem = 'anamnese'
       and peso is distinct from new.peso_kg;
  elsif not exists (select 1 from registros_peso where cliente_id = new.cliente_id) then
    insert into registros_peso (cliente_id, trainer_id, peso, data, origem)
    values (new.cliente_id, new.trainer_id, new.peso_kg, coalesce(new.respondido_em::date, current_date), 'anamnese')
    on conflict (cliente_id, data) do nothing;
  end if;
  return new;
end;
$$;

-- Corrige os registros que já ficaram com o valor do rascunho.
update registros_peso r
   set peso = a.peso_kg
  from anamnese_respostas a
 where a.cliente_id = r.cliente_id
   and r.origem = 'anamnese'
   and a.peso_kg is not null
   and r.peso is distinct from a.peso_kg;
