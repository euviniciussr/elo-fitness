# Chat personal ↔ aluno (estilo Messenger/Instagram)

Aprovado em 2026-11-30.

## Objetivo
Conversa em tempo real entre personal e aluno, com a mesma cara no PC e no
celular, para os dois lados. Texto, fotos, áudio, "digitando…" e "Visto".

## Telas
- `mensagens.html` (personal): PC = lista de conversas (foto/iniciais, nome,
  prévia, hora, bolinha de não lida) à esquerda + conversa à direita. Celular =
  lista em tela cheia; tocar abre a conversa em tela cheia com voltar.
  `?c=<cliente_id>` abre direto numa conversa.
- `conversa.html` (aluno): direto na conversa com o próprio personal, em tela
  cheia, com voltar pro app.
- Os dois usam o mesmo componente `js/chat.js` (balões, agrupamento por dia,
  envio, mídia, realtime, digitando, visto). Visual por variáveis CSS com
  `html[data-tema="claro"]`.
- Acesso: item "Mensagens" no menu lateral e no "Mais" do celular de todas as
  páginas do personal, com contador de não lidas (`js/chat-badge.js`). No app
  do aluno, a aba Mensagens e "Falar com ele" levam a `conversa.html`. A aba
  Mensagens do perfil do aluno vira atalho para `mensagens.html?c=<id>`.

## Banco — migration 0071_chat.sql
- `mensagens`: `tipo` ('texto'|'imagem'|'audio', default 'texto'),
  `midia_path`, `duracao_seg`, `lida_em`; `texto` passa a aceitar null;
  check: texto exige texto não vazio, mídia exige `midia_path`.
- `marcar_mensagens_lidas(p_cliente_id)` (security definer): marca como lidas
  as mensagens do OUTRO lado, para personal ou aluno daquela conversa.
- `chat_conversas()` (security invoker): uma linha por aluno do personal com
  última mensagem e não lidas, ordenada pela mais recente.
- `mensagens` entra na publicação `supabase_realtime` (RLS existente filtra).
- Bucket privado `chat-midia`, caminho `<cliente_id>/<arquivo>`; personal do
  aluno lê/escreve/apaga, aluno lê e envia na própria pasta. Limite 10 MB,
  só image/* e audio/*. Exibição por signed URL.
- "Digitando…": canal broadcast `chat-digitando-<cliente_id>`, nada gravado.

## Mídia
- Foto: reduzida no aparelho para JPEG (lado máx. 1600px).
- Áudio: MediaRecorder, até 2 min; prefere `audio/mp4` (toca em iPhone e
  Android), senão `audio/webm`.
- Excluir aluno remove a pasta `chat-midia/<cliente_id>/`.

## Fora do escopo
Chat em grupo, apagar/editar mensagem, push nativo do celular (continua a
notificação interna atual).

## Testes
RLS e funções num Postgres local descartável com stubs do Supabase (aluno não
lê conversa alheia nem mídia alheia). Página testada no navegador isolado.
