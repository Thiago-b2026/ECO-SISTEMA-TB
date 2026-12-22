# Histórico – MARKETING (quadro do Portal ECO SISTEMA TB)

## 📍 ONDE PARAMOS
- 20/12/2026: migrations 0001 (schema) e 0072 (telas) **aplicadas** no banco de produção e função `marketing-locutor` **publicada** (com OK do Thiago). Conferido: sistema, 2 telas, 5 ações, 2 tabelas, bucket privado e 3 políticas.
- Schema `marketing` liberado na Data API pelo Thiago. **Testado logado no Portal local (admin):** quadro Marketing aparece, cartão Locutor abre, lê vozes e histórico sem erro, "Usar como está" ok, função responde e confere o login ("IA não configurada" e "falta a chave da ElevenLabs", como esperado). Tela de Vozes abre.
- **Decisão 20/12: começar com voz GRÁTIS (Microsoft Azure, faixa F0, uso comercial ok).** ElevenLabs fica para a voz modelada (plano pago), depois.
  Migration 0002 (coluna `provedor` azure/elevenlabs) aplicada; função republicada com Azure (gerar, listar vozes pt-BR, "Ouvir amostra"). Testado: tela de Vozes chama a função nova e avisa que falta a chave.
- **21/12: trocado para vozes GRÁTIS do GOOGLE CLOUD** (o cadastro da Azure travou nos códigos de verificação da Microsoft). Migration 0003 aplicada; função republicada; tela de Vozes testada (avisa que falta a chave).
- **21/12: FUNCIONANDO no Portal local com voz do Google.** Thiago criou a chave (projeto "My First Project", chave restrita à Cloud Text-to-Speech API, crédito de avaliação R$ 1.956/90 dias) e gravou `GOOGLE_TTS_API_KEY` pelo painel do Supabase (Edge Functions → Secrets). Listou 43 vozes pt-BR; amostra ok; vozes Chirp3-HD-Charon (masc.) e Chirp3-HD-Aoede (fem.) cadastradas; locução "Teste do Locutor" gerada (14,8 s) e salva no histórico.
- Portal **ainda não publicado** e nada commitado. Falta: o Thiago ouvir e escolher as vozes (e renomear), publicar o Portal, liberar as telas em Permissões. IA do "Arrumar como locutor" sem chave (opcional).

## O que é
Quadro **Marketing** no Portal (`/marketing`), com um cartão por ferramenta. O primeiro é o
**Locutor de Supermercado** (substitui o app pago locutordemercado.com.br, plano Atacarejo: 24 promoções,
3 comunicados e 2 jingles por mês; só ritmo, sem escolher voz e sem colar texto livre).

- Código do sistema: `marketing` · schema `marketing` · telas `marketing.locutor` e `marketing.vozes`.
- Voz: **ElevenLabs** (modelo `eleven_multilingual_v2`, MP3 44,1 kHz 128 kbps). Modelar voz = Instant Voice Cloning (`/v1/voices/add`).
- IA do botão "Arrumar como locutor": Claude (`claude-opus-5-5`, effort low, com fallback automático do servidor).
- Chaves só no servidor (segredos da função): `ELEVENLABS_API_KEY` e `ANTHROPIC_API_KEY` (a IA é opcional; sem ela fica só "Usar como está").

## Arquivos
- `MARKETING/supabase/migrations/20261220000001_marketing_schema.sql` – schema, `marketing.vozes`, `marketing.locucoes`, RLS (lê quem tem a tela), bucket privado `marketing-audios` (20 MB).
- `GESTAO SALVADOS/supabase/migrations/20261220000072_marketing_telas.sql` – sistema, grupo "Áudio e locução", telas e ações. Espelho em `GESTAO SALVADOS/src/lib/telas.ts` + teste (231 OK).
- `MARKETING/supabase/functions/marketing-locutor/index.ts` – ações `arrumar`, `gerar`, `vozes_prontas`, `adicionar_voz`, `modelar_voz`, `excluir_voz`. Grava com service_role depois de conferir `pode_ver_tela`.
- `PORTAL/src/pages/Marketing.tsx` (cartões, Locutor, Vozes), `PORTAL/src/lib/quadros.tsx` (quadro), `PORTAL/src/App.tsx` (rota).
- `MEU SUPERVISOR/sistemas.json` – sistema `marketing`.

## Sessão 1 – 20/12/2026 – Locutor de Supermercado (código)
**Feito:**
1. Leitura do app atual (locutordemercado.com.br) pelo navegador, com o login do Thiago. Nenhum crédito gasto.
2. Pedido do Thiago: quadro **Marketing** no Portal; 1º cartão **Locutor de Supermercado**; poder **colar texto livre**
   (não só lista de produtos) e **modelar uma voz** mandando um áudio.
3. Tela do Locutor: tipo (promoção, comunicado, aviso rápido), onde toca (dentro da loja / carro de som), ritmo
   (calmo, normal, acelerado → velocidade 0,92 / 1,0 / 1,12), voz, loja (se houver unidades com `marketing`),
   texto colado → "Arrumar como locutor (IA)" ou "Usar como está" → roteiro editável (até 5.000 letras) → gerar MP3,
   ouvir e baixar. Histórico das 30 últimas: ouvir, baixar, usar de novo.
4. Tela de Vozes (botão "Vozes" dentro do Locutor): vozes cadastradas, **modelar voz** (enviar até 5 áudios ou
   **gravar pelo microfone**; nome do dono da voz + confirmação de autorização obrigatórios; o 1º áudio fica guardado
   como registro), e **vozes prontas** da ElevenLabs com amostra para ouvir e adicionar.
**Decisões:** ElevenLabs para a voz (aceito pelo Thiago). Voz modelada só de quem autorizou. Trilha de fundo/vinheta,
agenda por horário e player na loja ficam para depois.
**Testado:** `tsc` e build do Portal OK; testes do PDV 231 OK. **Não testado** no navegador nem a função (precisa do banco e das chaves).

### Para ligar (na ordem)
1. Thiago: criar conta na ElevenLabs (plano pago, para clonar voz) e gerar a API key.
2. Aplicar no banco (com OK): na pasta `MARKETING` a 0001; na pasta `GESTAO SALVADOS` a 0072 (comandos no topo de cada arquivo).
3. Thiago: Supabase → Integrations → Data API → Exposed schemas → incluir `marketing`.
4. Publicar a função (pasta `MARKETING`): `npx -y supabase@3.0.0 functions deploy marketing-locutor --project-ref blqgmueqsqqpflorusrm`.
5. Thiago grava os segredos (ele mesmo digita a chave):
   `npx -y supabase@3.0.0 secrets set --project-ref blqgmueqsqqpflorusrm ELEVENLABS_API_KEY=...` (e `ANTHROPIC_API_KEY=...` para a IA).
6. Testar no Portal local (`npm run dev` na pasta PORTAL) como admin; depois publicar o Portal.

## Sessão 1 (cont.) – 20/12/2026 – Vozes grátis da Azure
- O Thiago pediu para usar voz gratuita por enquanto. Opções avaliadas: ElevenLabs grátis (≈10 mil letras/mês, sem uso comercial, sem modelar),
  **Azure** (vozes neurais pt-BR, faixa grátis de 500 mil letras/mês, uso comercial) e Google Cloud. Escolhida a Azure.
- `20261220000002_vozes_provedor.sql`: `marketing.vozes.provedor` ('elevenlabs' | 'azure'), única por provedor + voice_id; voz modelada só na ElevenLabs.
- Função: Azure por SSML (`prosody rate` −8% / 0 / +12% conforme o ritmo; parágrafos viram pausa de 0,5 s; MP3 48 kHz 192 kbps).
  `vozes_prontas` junta Azure (só pt-BR) e ElevenLabs (se houver chave); ação nova `amostra` (frase curta do Super Mix) para ouvir antes de adicionar.
- Segredos novos: `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` (ex.: `brazilsouth`).

## Sessão 2 – 21/12/2026 – Vozes grátis do Google
- A conta Azure ficou presa nos códigos de verificação por e-mail da Microsoft (códigos antigos param de valer; muitas tentativas bloqueiam por horas). O Thiago preferiu o **Google Cloud** (entra com a conta Google).
- `20261221000003_vozes_google.sql`: provedor aceita 'google'.
- Função: Google Cloud Text-to-Speech com chave de API (`GOOGLE_TTS_API_KEY`), `text:synthesize` em MP3, velocidade 0,92 / 1,0 / 1,12 (se a voz não aceitar velocidade, gera sem); textos acima de 4.500 bytes são divididos por frase e os MP3 juntados. `vozes_prontas` lista as vozes pt-BR do Google (tipo: Padrão, WaveNet, Neural2, Chirp 3 HD, Studio).
- Azure e ElevenLabs continuam no código; basta gravar a chave para aparecerem.

## Sessão 3 – 21/12/2026 – Música de fundo (trilhas)
- Pedido do Thiago: "PRECISAMOS DA MUSICA DE FUNDO".
- **Banco:** migration `20261221000004_trilhas.sql` (APLICADA): tabela `marketing.trilhas` (nome, audio_path `trilhas/…`, origem, ativo); RLS – lê quem tem `marketing.locutor` ou `marketing.vozes`, cadastra/altera só `marketing.vozes`; `locucoes` ganhou `trilha_id`, `trilha_volume` (baixo|medio|alto) e `voz_path` (áudio só da voz); storage: pasta `trilhas/` (ler e enviar).
- **Mixagem no navegador, sem custo:** `PORTAL/src/lib/mixagem.ts` (Web Audio + `@breezystack/lamejs` 1.2.7, MP3 160 kbps estéreo). Jeito de rádio: música 2,2 s antes da voz, abaixa enquanto fala, volta 1,2 s e some em 1,8 s; trilha repete se for curta.
- **Função:** nova ação `salvar_mix` (multipart) – só quem gerou a locução; grava `…-trilha.mp3`, guarda o caminho da voz em `voz_path`. Publicada.
- **Telas:** "Vozes" virou **"Vozes e trilhas"** (seção Músicas de fundo: enviar até 20 MB, ouvir, remover, confirmação de música livre p/ uso comercial, link Pixabay Music). No Locutor: **Música de fundo** (Sem música / trilha + Ouvir) e **Volume da música** (Baixo/Médio/Alto); histórico mostra "com música".
- **Teste no navegador:** trilha sintética "Teste (pode apagar)" cadastrada; locução com voz Aoede + trilha gerada (12,5 s) e salva com "com música".
- Falta: Thiago subir músicas de verdade (Pixabay) e apagar a de teste; publicar o Portal; commit.
