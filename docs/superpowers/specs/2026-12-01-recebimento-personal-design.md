# Recebimento do personal pelo app (Fase 1)

Aprovado em 2026-12-01. Fase 2 (inteligência: inadimplência, previsão,
reajuste) fica para um spec próprio.

## Objetivo
O personal cadastra uma vez onde quer receber; o aluno paga o plano de
consultoria (valor + Mensal/Anual já existentes em `clientes`) de forma
recorrente pelo app; o dinheiro cai na conta do personal automaticamente.
Nada disso toca a assinatura do próprio app (`planos_assinatura`).

## Decisões
- **Subconta Asaas por personal**, criada pela conta da Elo via API
  (`POST /v3/accounts`). A cobrança nasce **dentro da subconta** (com a
  apiKey dela) — o dinheiro nunca passa pela conta da Elo.
- **Comissão da Elo por split** (`split: [{ walletId: <carteira Elo>,
  percentualValue: <comissão> }]`) em cada cobrança/assinatura. Percentual
  configurável no painel admin; padrão 0% até o dono definir.
  - Pré-requisito manual (dono da conta): ligar "Habilitar Split" em
    Integrações > Segurança no Asaas. Claude não mexe em configuração da
    conta compartilhada.
- **Personal absorve taxas**: aluno paga o valor cheio do plano; personal
  recebe o líquido (valor − taxas Asaas − comissão).
- **Formas**: cartão (recorrente automático, via Checkout hospedado do Asaas,
  `chargeTypes: ["RECURRENT"]`, `billingTypes: ["CREDIT_CARD"]` — mesmo padrão
  de `asaas-checkout`; o app nunca vê dados de cartão) ou Pix (assinatura
  `billingType: "PIX"`, o app mostra o link/QR de cada cobrança).
- **Repasse automático**: personal cadastra chave Pix (ou conta bancária);
  quando um pagamento é recebido, o servidor transfere o saldo disponível da
  subconta para ela (`POST /v3/transfers` com `pixAddressKey`). Se o sandbox
  mostrar que isso não é viável, plano B: personal saca pelo app do Asaas.

## Componentes
1. **Banco (migration)**
   - `trainer_recebimento` (1 por trainer): status (`pendente_dados`,
     `aguardando_documentos`, `em_analise`, `ativa`, `rejeitada`),
     `asaas_account_id`, `wallet_id`, chave Pix de repasse, timestamps.
     Trainer lê o próprio registro; só service_role escreve.
   - `trainer_recebimento_segredo`: apiKey da subconta + authToken do webhook.
     RLS sem nenhuma policy (só service_role). Nunca vai ao navegador.
   - `cobrancas_aluno`: assinatura Asaas do aluno (id, forma, status, valor,
     ciclo, link de pagamento atual) por `cliente_id`.
   - `pagamentos_aluno`: cada pagamento (id Asaas, valor bruto, líquido,
     status, datas, id do repasse). Personal e aluno leem os seus.
   - `config_recebimentos` (singleton): comissão %, walletId da Elo. Admin edita.
2. **Edge functions** (padrão `_shared/asaas.ts`, URL/chave via secrets)
   - `recebimento-ativar`: valida dados, cria subconta com `webhooks` já
     configurado (URL do `recebimento-webhook`, authToken próprio), grava
     registro + segredo.
   - `recebimento-cobrar`: personal liga "Cobrar pelo app" para um aluno →
     cria cliente + assinatura (Pix) ou checkout recorrente (cartão) na
     subconta, com split; externalReference `elo-aluno:<cliente_id>`.
   - `recebimento-cancelar`: cancela a assinatura no Asaas.
   - `recebimento-webhook`: recebe eventos das subcontas (autentica pelo
     authToken de cada uma); idempotente por id do evento.
     - `ACCOUNT_STATUS_*` → atualiza status da subconta.
     - `PAYMENT_CONFIRMED/RECEIVED` → grava pagamento, estende
       `plano_data_expiracao` um ciclo (função security definer), lança em
       `pagamentos` (Financeiro), avisa personal; dispara repasse.
     - `PAYMENT_OVERDUE` → avisa aluno e personal.
     - `TRANSFER_DONE/FAILED` → atualiza repasse; falha avisa o personal.
3. **Telas**
   - Financeiro → seção "Recebimentos": formulário de ativação, status,
     chave Pix de repasse, lista de pagamentos recebidos.
   - aluno-detalhe → aba Plano: "Cobrar pelo app" (exige valor e periodicidade
     e subconta ativa), status da cobrança, "Parar cobrança".
   - app-aluno: card "Pagar meu plano" (cartão abre checkout; Pix mostra o
     link da cobrança do período) e situação (em dia / pendente / atrasado).
   - Painel admin: campo comissão %.

## Riscos e validações (primeira tarefa do plano, no sandbox)
- Subconta recebe pagamentos antes da aprovação de documentos? Transfere?
- Checkout recorrente criado com a apiKey da subconta funciona? Aceita split
  (senão: adicionar split via `PUT /v3/subscriptions/{id}` após criar).
- `POST /v3/transfers` com apiKey da subconta: permissões, IP, validação de
  saque.
- Período de avaliação do Asaas em produção: até 10 subcontas e R$ 2.000 por
  subconta em 60 dias (ou pedir homologação antes).

## Testes
- RLS e funções num Postgres local descartável (padrão do projeto).
- Fluxo completo no sandbox do Asaas (secrets separados
  `ASAAS_RECEB_API_URL`/`ASAAS_RECEB_API_KEY`, sem mexer nos de produção):
  ativar subconta → cobrar aluno (Pix e cartão de teste) → webhook → plano
  estende → repasse.

## Fora do escopo
Inteligência (Fase 2), boleto, parcelamento do anual, nota fiscal,
comissão diferente por personal.
