-- Valor líquido (o que de fato cai na conta, depois da taxa do Asaas).
-- `valor` continua sendo o bruto pago pelo cliente; `valor_liquido` vem do
-- netValue do pagamento no Asaas (webhook e sincronização do painel ADM).
alter table compras_produto add column if not exists valor_liquido numeric(10,2);
alter table assinatura_pagamentos add column if not exists valor_liquido numeric(10,2);
