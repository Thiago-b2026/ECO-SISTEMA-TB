# Contexto do projeto — passagem de sessão (atualizado em 22/11/2026)

## Sessão 22/11/2026 — Busca da planilha com muita divergência (lote "LOTE MOGI 220V NOVEMB")
- Diagnóstico do lote 7f3b135b (planilha PRODUTOS_POR_CATEGORIA_LOTES_1_A_4.xlsx, 124 itens): 23 linhas "SUBTOTAL ..." viraram itens;
  nota antiga = só % de palavras do termo no título → peças com 100% ("Membrana painel micro-ondas ME36B", "Motor do liquidificador
  L-99-FB", "Prato com rodízio", "Transformador") e outros modelos aceitos ("Micro-ondas Luoruil" para MHP35S2/CMS23ARBNA).
- PrecificaLote com a MESMA planilha (projeto 314, 22/11 20:11): 79 de 83 "Não achou" — a coluna do nome foi mapeada para a de PREÇO
  (termos "800.9", "620"…); a comparação lá precisa ser refeita com a coluna certa.
- Correção (`src/lib/similaridade.ts`, testes `similaridade.test.ts`): `notaSemelhanca` = palavras em comum + código de modelo
  (`codigosDeModelo`: letras+números 4+, junta hífen; ausente → máx. 35) + peça/acessório ANTES do nome do produto, "compatível" ou
  "para/p/" → máx. 40 + voltagem trocada −25 + preço fora de 35%–300% da planilha −30. `situacaoPelaNota`: ≥ mínimo do lote = sucesso,
  ≥ 50 similar, < 50 não encontrado (não preenche produto; deixa as opções). Robô (`processarFila`): 5 candidatos, escolhe a melhor nota,
  2ª busca "nome + código do modelo" quando fraco. Importação ignora SUBTOTAL/TOTAL/cabeçalho/só número (`linhaNaoEhProduto`) e avisa.
  Lote: botões "Refazer busca" (não aprovados → fila) e "Remover N linhas que não são produto".
- **Robô pela BUSCA DO SITE (extensão 1.1.0)**, como o robô do PrecificaLote: "Buscar na fila" abre (no clique) a aba
  `pdv-busca|<PDV>`; `buscarNoSite()` leva a aba para `lista.mercadolivre.com.br/<slug>`; `anuncio.js` (`buscaDoRobo`) lê o JSON-LD
  `@graph` (48 Product: nome, preço, foto, marca, link; preço "de" pelos cartões) e devolve por postMessage (confere a página pelo slug);
  a aba fica aberta e vai para o próximo termo (1,2 s entre buscas); no fim fecha. Site vazio/erro → catálogo (API). Página sem
  resultados nem aviso = verificação do ML → `VerificacaoML`: o robô PARA, item fica na fila, pessoa resolve na aba (não contornar).
  Teste no Chrome: "Batedeira planetária PBP90A" (antes Tedge errada) → "Batedeira Planetária Philco … Pbp90a" nota 100; PMO30F certo e a
  peça "Teclado Membrana … Pmo30f" com 40. Extensão instalada na loja ainda é 1.0: tela do lote avisa para atualizar (zip de novo por
  cima da pasta + ↻ em chrome://extensions).
- Rodada real no lote (22/11 22:20–22:36, extensão 1.1 no Chrome do usuário): 57 buscados pelo site → 44 sucesso (conferidos: PBP90A,
  OBAT641, PH10P, ME36B, MO-01-21-B, AWD01, PPP01P, ME3EP, ST65L… antes peças/modelos errados; 9 de anúncios fora do catálogo /up/),
  3 similar, 9 não encontrado (modelos que não existem no ML: MHP35S2, MHP35B2, CMS23ARBNA, CMS46ABBNA, BMS46ARANA, BFE62A, WAF2S,
  PH110AZ, L-1200RL). O robô parou 2x com "verificação" mas a página estava normal: checagem automática do ML depois de ~25 buscas.
  Ajustes: `buscarNoSite` espera até 45 s mesmo após aviso de verificação; robô com 2,5 s entre buscas e, na verificação, espera 30 s e
  tenta de novo (até 2x) antes de parar. Itens "não encontrado" agora limpam o produto antigo (título volta ao termo, sem preço ML).
  Na 3ª retomada a aba do PDV foi trocada e a aba antiga do robô (opener morto) não respondia; fechada, o usuário retomou e TERMINOU
  (23:04). **Resultado final do lote: 80 sucesso, 8 similar (+1 kit remarcado), 12 não encontrado, 1 aprovado** (antes: 49/50 com
  peças e modelos errados + 23 subtotais). Regra nova: anúncio de kit/várias unidades sem "kit" no termo → máx. 70 (conferir).
  Atenção: se a aba do PDV for trocada, feche a aba antiga do robô antes de retomar (ela fica ligada à aba velha).
- **Editar produto do lote → "Salvar e buscar de novo"**: salva nome/código/qtd/grade/pallet, grava termo = nome editado e refaz a busca
  daquele item com a mesma regra do robô (`buscarItem` + `criarBuscador`, extraídos de `processarFila`; busca do site se extensão 1.1).
- **Menu ⋮ da lista de lotes completo (como o PrecificaLote)**: Abrir lote, Editar cadastro (nome, observação, % desconto,
  similaridade — `EditarLoteDialog`), Marcar Em criação/Disponível/Vendido (gestor), Ajustar custos (% sobre o preço recalcula cada
  item; ou valor pago → `recalcular_custo_lote` — `AjustarCustosDialog`), Transferir produtos (abre o lote com `?acao=transferir`),
  Baixar/Exportar (Excel com todos os itens; custo só com "ver custo"; `exportarLote`), Editor de post, Excluir (gestor).
  Arquivo: `src/components/lotes/menu-lote-acoes.tsx`.
- Reavaliação offline com os candidatos já buscados desse lote: antes 49 sucesso/50 similar (com peças e modelos errados); agora
  56 sucesso (todos conferidos, modelo batendo), 14 similar, 31 não encontrado, 23 subtotais fora.


## Sessão 20–21/11/2026 — Busca por link do ML no ar, menu ⋮ dos lotes e Editor de post
- **Função `ml-buscar` v12 publicada** (corrige busca por link, inclusive link colado com ": " antes). Usuário testou: OK.
  Permissão local `.claude/settings.local.json` (raiz) deixa o Claude rodar `npx supabase functions deploy … --project-ref blqgmueqsqqpflorusrm`
  (o Supabase ainda pede `--yes`).
- **Nova varredura do PrecificaLote** (conta do usuário, só leitura): menu ⋮ de cada lote (Abrir, Editar cadastro, Marcar Disponível/Vendido,
  Ajustar custos, Transferir, Baixar/Exportar, Excluir) e `/edit-post` (camadas fundo/logo/foto/textos, layouts salvos, legenda com campos).
- **Lista de lotes: menu ⋮ por linha** (`MenuLote` em `_app.lotes.index.tsx`): Abrir lote, Editor de post e, para admin/gerente,
  Marcar como Em criação/Disponível/Vendido e Excluir. Excluir usa `excluirLoteConfirmando()` (`src/lib/lotes.ts`), o mesmo de dentro
  do lote: bloqueia lote com produtos lançados no estoque; avisa quando a RLS não deixa (só gestor).
- **Editor de post** (`src/lib/post.ts` + `src/components/lotes/editor-post-dialog.tsx`): arte 1080×1350 em canvas; 3 layouts prontos
  (Verde saldão, Azul, Vermelho oferta) e layouts da loja; camadas com cor, fonte, negrito/itálico/riscado, faixa, posição (arrastar na arte);
  logo enviada vira data URL (≤400 px) dentro do layout; campos {nome} {precoML} {precoVenda} {desconto} {qtd} nos textos e na legenda.
  Abre pelo menu ⋮ e pelo botão "Editor de post" dentro do lote. Em cada produto do lote: botão **Compartilhar** (verde) → escolhe layout,
  edita legenda; celular abre o compartilhar (WhatsApp) com a imagem; computador baixa o JPG; a legenda sempre vai para a área de transferência.
  Fotos do ML liberam CORS (testado: imagem exportada). Último layout usado fica lembrado no aparelho (localStorage).
- **Migration `20261120000028_post_layouts.sql` (tabela `public.post_layouts`, RLS pode_lotes + pode_ver_loja; excluir só gestor) — APLICADA (conferida em 21/11).**
  Comando usado (uma migration por vez):
  `npx supabase db query --remote=blqgmueqsqqpflorusrm --yes --workdir "<pasta do PDV>" -f "supabase/migrations/20261120000028_post_layouts.sql"`.
  ⚠️ **NUNCA `db push`**: o banco não tem o histórico de migrations e o dry-run quer reaplicar as 32.
- **Pessoas → Excluir usuário direto na lista** (admin; em quem tem login, menos o próprio admin): consulta os motivos na função
  `admin-usuarios` e só exclui se nunca teve movimento (mesma regra da aba LOGIN E PERMISSÕES). O cadastro da pessoa continua.
- **Pessoas → "Excluir" (cadastro) para quem NÃO tem login** (cliente, fornecedor, funcionário; só admin): funções
  `motivos_excluir_pessoa()` e `excluir_pessoa()` (migration **`20261121000029_excluir_pessoa.sql` — APLICADA em 21/11**; conferido: sem login e sem movimento → pode; com login → "exclua o usuário primeiro").
  Movimento = qualquer linha em qualquer tabela com FK para `public.pessoas` (lido do `pg_constraint`, entra tabela nova sozinha).
  Quem tem login: primeiro "Excluir usuário", depois o cadastro.
- **Link do ML que traz produto diferente** (ex.: `.../up/MLBU3962023842?pdp_filters=item_id:MLB4667725923`): o ML responde 403
  ("PolicyAgent") para o anúncio de outro vendedor E para `/user-products/MLBU…`; a página do anúncio cai na verificação de
  "tráfego suspeito" (não contornar). Sobra só a busca pelo nome do link → produtos PARECIDOS. `ml-buscar` agora tenta
  `/user-products` (pega o produto exato se um dia o ML liberar, inclusive o catálogo ligado) e devolve `aviso`; a tela de inserir
  produto e a aba Configuração Mercado Livre mostram o aviso em amarelo. Link de catálogo (`/p/MLB…`) segue exato.
- **Busca de link igual ao PrecificaLote: extensão do Chrome** (pasta `extensao-chrome/`, pacote `public/extensao-salvados-lp.zip`,
  baixado pela tela). O favorito "Enviar para o PDV" saiu (usuário achou complicado). Fluxo: Inserir produto → aba Link → colar → Buscar.
  Com a extensão (ela marca o PDV com `data-salvados-ext`), `capturarPeloNavegador()` abre o link numa aba chamada
  `pdv-captura|<origem do PDV>`; o `anuncio.js` da extensão só age nessa aba, lê o JSON-LD Product da página (nome, preço, marca, foto;
  preço "de" pelo aria-label; item_id do link; categoria do breadcrumb), devolve por `postMessage` (origem validada dos dois lados) e
  fecha a aba (~2 s). Sem a aba do PDV (sem opener): plano B `/capturar#<json>` (localStorage + BroadcastChannel; lista "Recebidos").
  Falhou/sem extensão → busca normal pela API (com aviso de "parecidos" e as instruções de instalar). Testado no Chrome com o link do
  short (aba abriu, leu 33,90 / de 64,90 / Hueto / MLB4667725923, devolveu e fechou). Origens liberadas no manifest:
  eco-sistema-tb.vercel.app e localhost:5173 — se o domínio mudar (ex.: sistema.grupotbdearaujo.com.br), atualizar manifest.json,
  `anuncio.js` (regex da origem), gerar o zip de novo e recarregar a extensão. Só computador (Chrome/Edge).
  Quando cai no jeito antigo, o aviso amarelo mostra o motivo ("extensão não detectada nesta aba: aperte F5" ou o erro da leitura).
  Aba do PDV aberta ANTES de instalar a extensão não a enxerga até o F5 (caso do print 21/11 01:26).
- **Lote: etiqueta e compartilhar visíveis** (21/11): em cada produto, botões "Etiqueta" e "Compartilhar" logo abaixo do nome (antes o
  compartilhar ficava na última coluna, escondido pela rolagem; etiqueta no lote não existia). "Imprimir todos/filtrados" no topo.
  Usa o `EtiquetasDialog` e os modelos da tela Etiquetas (De = preço ML, Por = preço de venda, código de barras = SKU, 1 por unidade).
  Sem preço de venda ou com ocorrência (não chegou/avaria total): fica de fora. "Imprimir etiqueta ao salvar" (Inserir produto) agora
  imprime no último modelo usado, por quadro escondido (`imprimirEtiquetasNaPagina`, sem pop-up). Etiqueta de item de lote NÃO é
  registrada em `etiquetas_impressas` (só produto do cadastro conta como movimento).
- **Exclusão dos 5 produtos inativos (21/11, pedido e confirmado pelo usuário, exceção à regra "não apagar histórico")**: A100002,
  A100027, A100058, A100064 (Eldorado, cadastros repetidos sem venda) e A100000 "TESTE PDV - apagar" (Monte Sinai) com as 2 vendas de
  teste canceladas nº 10001 e 10002. Apagados direto no banco numa transação: 2 vendas (itens/pagamentos/lançamentos em cascata),
  8 registros de etiqueta, 10 movimentos de estoque, 5 produtos. Conferido: 0 inativos, 73 produtos.
- **Trocar de loja sem sair (21/11)**: quem tem mais de uma loja liberada (não-admin) agora tem o seletor "Loja atual" no menu e na
  frente de loja (`setLojaAtual` → `escolherEmpresa`, vale para a sessão; sem "Todas as lojas", que segue só do admin). A tela de
  escolha no login continua.
- **Produto avulso: duplicado parecido, grade e Editar produto (21/11)** — migration **`20261121000032_avulso_trava_grade.sql`
  (APLICADA, ensaiada)**. O que passou (ELMORANE): "CHALEIRA ELETRICA ZENTRA" × "…1,8L" × "…1,8LT" e "BLUSA FEMININA" × "…BASICA SEM
  MANGA" (nomes parecidos, não iguais). Agora: `normalizar_nome` (banco e `duplicados.ts`) iguala unidades ("1,8LT" = "1,8 L" =
  "1,8 litros"); `criar_produto` (novo parâmetro `_grade`) recusa igual (nome/código) entre ativos da loja; tela do avulso lista
  PARECIDOS (`nomesParecidos`: um contém o outro com 2+ palavras, ou 80% das palavras) com "Dar entrada neste" e só cadastra com
  "É outro produto" marcado; campo Grade. Cadastro de produtos: botão Editar (nome, código, grade, preço com permissão
  "alterar preço", custo com "ver custo"); gatilho `trg_trava_produto_duplicado` recusa renomear/reativar para igual a outro ativo.
- **Venda retroativa + trava de duplicado no banco + aviso de versão (21/11)** — migration
  **`20261121000031_trava_duplicado_venda_retroativa.sql` (APLICADA, ensaiada com rollback)**:
  - Duplicado que passou (ELMORANE, NOVO TESTE P3658 às 18:23) veio de aba aberta antes da trava (publicada 15:57). Agora o gatilho
    `trg_trava_item_duplicado` recusa no banco item repetido no mesmo lote (código 8+ dígitos ou `normalizar_nome`) quando o insert vem
    da tela (`current_user = 'authenticated'`); RPCs (desmembrar/avaria/transferir) e origem planilha passam. Duplicados antigos
    (planilhas: LOTE MOGI NOV 13, TESTE - Lote ML 129 216) continuam.
  - `src/lib/versao.ts`: a cada 5 min / ao voltar para a aba compara o `index-*.js` publicado; se mudou, aviso "Atualizar".
  - Venda retroativa: ação especial `vendas.retroativa` (editor de permissões do PDV; RESTRITA: fora de "todas", sem linha = NÃO; admin
    sempre). `lancar_venda_retroativa()` = validações da `finalizar_venda` + data/hora (até 30 dias, não futuro) + motivo; `caixa_id`
    nulo; `vendas.retroativa/motivo_retroativa`; estoque baixa na hora; financeiro/relatórios pelo `data_venda`. Tela: Vendas →
    "Lançar venda retroativa" (`venda-retroativa-dialog.tsx`); lista mostra etiqueta "Retroativa" (lançada em / motivo).
- **Trava de produto duplicado (21/11)**: `src/lib/duplicados.ts` (`acharDuplicado`: código de barras igual > nome igual,
  ignorando maiúsculas/acentos/pontuação/espaços). Inserir produto do lote: duplicado no lote BLOQUEIA o "Inserir" e oferece
  "Somar N un. no existente" (ou mudar o nome/código); mesmo anúncio do ML com nome diferente = só aviso (variação); já existe no
  estoque da loja = só aviso. Produto avulso: duplicado na loja bloqueia "Cadastrar" e oferece "Dar entrada no existente"
  (`movimentar_estoque` entrada). Editar produto do lote: não deixa renomear para nome/código de outro item. Só na tela (sem
  restrição no banco; produtos antigos duplicados continuam). "Lançar no estoque" também não duplica: migration
  **`20261121000030_lancar_lote_soma_existente.sql` (APLICADA 21/11, ensaiada com rollback)** — `lancar_lote_estoque` procura na
  mesma loja produto ativo com mesmo código (8+ dígitos) ou `normalizar_nome()` igual; achou → entrada nele, custo médio ponderado,
  preço de venda mantido; senão cria. `lote_itens.lancado_produto_id` evita relançar e trava excluir lote. Retorno agora jsonb
  `{novos, somados}` (tela mostra os dois). Ensaio: 3 itens → 2 novos + 1 somado (estoque 4→5, custo 10,03, preço mantido); 2ª vez 0/0.
- **Ajuste de estoque que só aumentava (21/11)**: a tela pedia "use − para tirar" e quem digitava 2 somava (e o "−" do celular não era
  entendido). Agora, em Produtos → Movimentar estoque, o **Ajuste** (aba padrão) pede o **estoque correto (contado)** e manda a diferença
  com sinal para `movimentar_estoque` (banco igual), com prévia "28 → 25 (tira 3)". Entrada/Perda/Devolução: quantidade positiva.
  Bloqueia estoque negativo; motivo obrigatório em ajuste e perda.
- **"Cannot coerce the result to a single JSON object" (ELMORANE, 21/11)**: era lote que não existe mais (lotes de teste excluídos;
  aba/link antigo). Conferido no banco: ELMORANE (gerente, Eldorado + Monte Sinai, tela pdv.lotes) lê os 4 lotes atuais.
  `carregarLote` usa `maybeSingle()` e a tela mostra "Lote não encontrado: não existe mais ou é de loja sem acesso" + botão para a lista.
- **Editar custo** (21/11): no "Inserir produto" (todas as abas) os campos "% custo" (começa no % do lote) e "Custo (R$)" são
  editáveis (digitado à mão vence o %; "usar %" volta ao automático). Em cada produto do lote: botão "Editar" → tela
  `EditarItemDialog` (custo em R$ ou % do preço, margem, preço ML, preço de venda, quantidade, grade, pallet, código de barras).
  A coluna Custo da tabela também é editável (com o olho aberto). "Reaplicar preços e custo %" e "Recalcular custo pelo valor pago"
  substituem custos editados (agora avisam na confirmação).
- **Compartilhar no celular** (21/11): o menu de compartilhar do aparelho não abria porque a imagem era gerada DEPOIS do toque
  (o celular só aceita `navigator.share` na hora do toque) e caía no "baixar". Agora a arte é gerada ao abrir o diálogo
  ("Preparando imagem…") e o toque chama `share` sem espera; a legenda vai junto e é copiada depois.
- **0028 só foi aplicada de fato em 21/11 ~01:30** (a conferência anterior com `head: true` deu "ok" falso); salvar layout de post voltou.
- **Visual Salvados LP: preto e amarelo** (`src/styles.css`: primary amarelo da logo ≈ #F7AC03 com texto preto, barra lateral preta;
  `text-primary` no tema claro vira dourado escuro para dar leitura). Logo em `src/assets/logo-salvados.jpg` (barra lateral e login),
  símbolo em `src/assets/logo-simbolo.png` (topo no celular) e `public/favicon.png`; título da aba "Salvados LP — Gestão".
  Original: `LOGO SALVADOS LP.jpg` (fora do Git).
- **Menu sempre na barra lateral esquerda**: saiu o visual "ERP" (menu no topo) e a escolha em Minha conta (`layout-topo.tsx` e `visual.ts` apagados).
- Testes 142 (novo `post.test.ts`); build ok. Publicado com push na `main` (Vercel).


## Sessão 08/11/2026 (noite, 3) — CADASTROS com abas, Excluir produto e Excluir usuário
- **Menu final:** DASHBOARD · PDV · FRENTE DE LOJA · CADASTROS (Produtos, Pessoas, Empresas) · FINANCEIRO · CRM E WHATSAPP.
  O grupo PRODUTOS saiu (virou item de CADASTROS) e "Login de acesso" saiu do menu. A árvore de permissões no banco NÃO mudou.
- **Produtos** = tela com abas CADASTRO | MERCADOLÓGICO | LOTES | ETIQUETAS | TRANSFERÊNCIAS (`ABAS_PRODUTOS` em `nav.ts`;
  `/produtos?aba=...`). Cada aba só aparece com a tela liberada; quem só tem uma aba entra direto nela.
  Endereços antigos (/mercadologico, /lotes, /etiquetas, /transferencias) abrem a aba; `/lotes/123` continua página própria.
- **Pessoas**: ao abrir, abas DADOS | LOGIN E PERMISSÕES (`src/components/aba-login.tsx`, só admin): CRIAR LOGIN, perfil,
  senha, desativar, empresas e permissões, Excluir usuário. `/usuarios` → `/pessoas?filtro=usuario`.
- **REGRA RÍGIDA (corrigida a pedido do usuário): só exclui o que NUNCA teve nenhum movimento; NUNCA apagar histórico.**
- **Excluir produto** (aba CADASTRO): admin, ou gerente com a área Produtos → Excluir (`pode_excluir_produto()`). Bloqueia se
  tem QUALQUER `stock_movements` (inclusive entrada), venda, transferência, item de lote, etiqueta impressa, pedido no CRM ou
  estoque. Com histórico: "Não pode excluir, já tem histórico. Use Inativar." Filtro Ativos/Inativos/Todos e Reativar.
- **Etiquetas impressas pela tela Produtos agora ficam registradas** (`public.etiquetas_impressas`, `registrar_etiquetas()`),
  sem apagar em cascata e sem edição. Etiqueta impressa conta como movimento.
- **"Excluir" no catálogo da tela Produtos** (`tela_acoes`) + linhas em `usuario_permissoes` iguais às de hoje (gerente com a área).
  Atenção: se um dia rodarem `sincronizar_permissoes_legado()` de novo, essas linhas somem (a regra dela não tem Produtos → Excluir).
- **Excluir usuário** (só admin, função `admin-usuarios` ações `motivos` e `excluir`): qualquer registro bloqueia — venda, caixa,
  sangria/suprimento, lançamento, transferência, movimento de estoque, lote/triagem, produto cadastrado, etiqueta, CRM, DRE,
  pessoas cadastradas, conexão do Mercado Livre, alteração de permissões, auditoria ou uso do Gestão RH (o login é o mesmo).
  Ninguém exclui a si mesmo; admin não é excluído. Apaga só o login e as permissões; a pessoa continua.
- **Dashboard**: tirado o botão "Abrir frente de loja" (a frente continua no menu PDV · FRENTE DE LOJA).
- **Migration `20261108000022_excluir_produto_usuario.sql`**. Ensaio com rollback: `supabase/scripts/ensaio_0022_excluir.sql`
  (cria produtos de teste dentro da transação e prova: entrada e etiqueta BARRAM, só cadastrado exclui; o erro "ENSAIO 0022" no fim
  é proposital e desfaz tudo). Regras travadas em `src/lib/__tests__/excluir-regras.test.ts`. A 0021 continua parada.
- Testes: 127; build ok. **Ensaios rodados e conferidos (08/11), 0022 APLICADA e função `admin-usuarios` publicada.** Ensaio: entrada, etiqueta e venda BARRAM; só cadastrado exclui; usuários: só VIVIANE (vendedor) sem nenhum movimento; 4 permissões por unidade criadas (1 liberada, ELMORANE gerente). Comandos de banco: `npx supabase db query --remote=blqgmueqsqqpflorusrm --yes -f "<arquivo>"`; função: `npx supabase functions deploy <nome> --remote=blqgmueqsqqpflorusrm --yes --workdir "<pasta do PDV>"`.

## Sessão 08/11/2026 (noite, 2) — Dashboard com abas RESUMO | RELATÓRIOS
- A tela **Dashboard** agora tem duas abas: **RESUMO** (vendas de hoje, caixas abertos, estoque, contas, gráficos) e **RELATÓRIOS**
  (o conteúdo da antiga tela Relatórios, com Resultados/Auditoria). Endereço da aba: `/dashboard?aba=relatorios`.
- A aba RELATÓRIOS só aparece para quem tem a tela `pdv.relatorios` liberada (as permissões no banco não mudaram).
- O item "Relatórios" saiu do menu (`oculto` em `nav.ts`); o endereço antigo `/relatorios` leva para a aba nova. Grupo DASHBOARD
  ficou com uma tela só, então vira link direto.
- **"Sistemas" saiu do menu** (lateral, topo/ERP e celular); `menu-sistemas.tsx` apagado. A escolha de sistema agora é pelo **Portal**.
- Clicar em **"Eco Sistema TB"** no topo do menu (os dois visuais e o cabeçalho do celular) abre o Portal na mesma aba
  (`PORTAL_URL` em `nav.ts` = https://portal-grupotb.vercel.app).
- Testes: 95; build ok. Commit `dc6e1bf`, **publicado em 08/11** (push na branch e no `main`).

## Sessão 08/11/2026 (noite) — Etapa 0 (RH no Git) e Etapa A (menu novo do PDV)
- **GESTAO-RH entrou no Git** (sem .env/.env.local/.env.db, CSVs, prints, senhas, supabase/.temp). Vercel do gestao-rh precisa de
  **Root Directory = `GESTAO-RH`**; depois disso o RH publica pelo push no `main` (igual ao PDV) e o deploy pela CLI de dentro da pasta deixa de funcionar.
- **Menu novo** (`nav.ts`: `GRUPOS_MENU`, `montarMenu()`; os dois visuais): DASHBOARD (Dashboard, Relatórios) · PDV · FRENTE DE LOJA (PDV,
  Vendas e notas) · PRODUTOS (Cadastro de produtos, Mercadológico, Lotes, Etiquetas, Transferências) · FINANCEIRO (Financeiro, Movimentações
  de caixa, Formas e meios de pagamento, Contas bancárias, Plano de contas) · CADASTROS (Empresas, Pessoas, Login de acesso) · CRM E WHATSAPP (CRM).
  Clicar no grupo abre a 1ª tela liberada e mostra as subtelas; grupo com 1 tela só vira link direto. Grupos = `public.grupos` (teste confere).
- "Lojas e configurações" → **Empresas** (rede → unidades, Tipo matriz/filial, rede ao criar unidade, "Unidades de outros sistemas" só consulta).
  "Produtos e estoque" → **Cadastro de produtos**. **Pessoas**: colunas "Tem login" e "Abrir no Portal" (desligado até o Portal existir).
- Testes: 94 (novo `src/lib/__tests__/menu.test.ts`).

## Sessão 08/11/2026 (tarde) — Portal, fase 1: Grupo TB → REDE → UNIDADE e permissões por unidade
- Migration **`20261108000018_portal_redes_unidades.sql` (APLICADA e conferida em 08/11)**. Histórico completo e requisitos da
  fase 2 em `../PORTAL/HISTORICO_PORTAL.md`.
- Unidade = `public.lojas` (+ `rede_id`, `tipo` matriz/filial pelo CNPJ (/0001 = matriz), `sistemas`). `public.redes`. Monte Sinai (ex "SALVADOS LP MS")
  e Eldorado (ex "SALVADOS LP") na rede SALVADOS LP; SUPERMIX BRAZ com Supermix Loja 1 (= loja "SUPER MIX BRAZ" do PDV, CNPJ 17.890.178/0001-58,
  reaproveitada, só RH), Loja 2 e 3. O PDV só lista unidades com 'pdv' em `sistemas` (`minhas_lojas`, `lojas_ativas`, `relatorio_por_loja`, tela Empresas).
- Grupos do PDV = menu novo: Dashboard; PDV · Frente de loja; Produtos; Financeiro; Cadastros; CRM e WhatsApp (o menu na tela muda na fase 3).
- `public.acoes`, `public.tela_acoes`, `public.usuario_permissoes` (usuário+unidade+tela+ação), `pode()`, `minhas_unidades()`, `minhas_permissoes()`,
  `copiar_permissoes()`, `sincronizar_permissoes_legado()` (só antes da fase 3). Nenhum comportamento muda até a fase 3.
- Gestão RH: loja nova vira unidade automaticamente; `adicionar_loja` e `criar_empresa` só admin.
- Conferência: `supabase/scripts/conferir_portal_antes.sql`. Testes: 88 passando.

- **PUBLICAÇÃO DO PDV (mudou em 08/11)**: a Vercel tem *Root Directory = `PDV SALVADOS`* e publica **pelo push no `main`**
  do GitHub. O `npx vercel deploy --prod` de dentro da pasta NÃO funciona mais (erro "Root Directory does not exist").
  Branch de trabalho do PDV: **`fase1-lotes-pdv-multiloja`** (igualada ao `main` em 08/11, commit `573a40d`). Para publicar:
  `git -C "C:\GTB_ PROJETOS_CLAUDE\ECO-SISTEMA-TB" push origin fase1-lotes-pdv-multiloja` e depois
  `git -C "C:\GTB_ PROJETOS_CLAUDE\ECO-SISTEMA-TB" push origin fase1-lotes-pdv-multiloja:main`.
  Existe também a branch `feat/meu-supervisor` (criada pela sessão do Meu Supervisor), hoje no mesmo commit.
  O Gestão RH continua publicando pela CLI dentro de `GESTAO-RH` (`npx --yes vercel@latest deploy --prod --yes`).
- **Status 08/11**: migration 0017 APLICADA e conferida (6 sistemas, 9 grupos, 24 telas, 84 linhas, 34 liberadas, 45 políticas,
  1 admin). PDV e Gestão RH publicados com a versão nova. Falta o teste com uma vendedora.
- Migration 0017 aplicada com: `npx supabase db query --remote=blqgmueqsqqpflorusrm --yes -f "<arquivo>.sql"`
  (o `--linked --project-ref` está descontinuado; conferência só leitura usa `--read-only` no lugar do `--yes`).
- **Pastas novas**: tudo está em `C:\GTB_ PROJETOS_CLAUDE\ECO-SISTEMA-TB` (espaço depois de `GTB_`). O sistema
  continua em `PDV SALVADOS\`; o Gestão RH fica em `GESTAO-RH\` (schema `rh`, mesmo login, https://gestao-rh-tau.vercel.app).
  Regras de TODO sistema da pasta: `CLAUDE.md` da raiz (seção "Ecossistema TB"). Catálogo: `MEU SUPERVISOR/sistemas.json`.
  Os caminhos `C:\PROJETOS_CLAUDE\...` citados abaixo são antigos.
- **Migration `20261108000017_permissao_por_tela.sql` (APLICADA em 08/11, depois de ensaiada com rollback)**:
  `public.sistemas` (pdv, rh ativos; crm, checklist, pop, supervisor inativos), `public.grupos` (PDV: Vendas, Caixa, Estoque,
  Cadastros, Financeiro, Relatórios, CRM; RH: Lançamentos, Consolidado), `public.telas` (24; `app` = FK do sistema, código
  `<sistema>.<tela>`), `public.usuario_telas` (**sem linha = bloqueado**), `pode_ver_tela`, `minhas_telas(app)`, `meus_sistemas()`.
  Exclusivas do Admin: `pdv.login_acesso`, `pdv.lojas`, `rh.usuarios`. Políticas restritivas de gravação em tabelas de uma tela
  só. Flags dos usuários atuais geradas pelo acesso de hoje. Auditoria em `usuario_telas`; ninguém tira o próprio Login de acesso.
  RH: `rh.criar_empresa` só para admin. Ensaio: 6 sistemas, 9 grupos, 24 telas, 84 linhas, 34 liberadas, 45 políticas;
  vendedor barrado ao criar empresa.
- Permissões por área (`permissoes`) e ações especiais (`permissoes_acoes`) continuam valendo, abaixo das telas.
- **Front PDV**: `src/lib/telas.ts` (SISTEMAS, GRUPOS, TELAS e regras puras), `nav.ts` (campo `tela`, item "Sistemas"),
  `permissoes.tsx` (`podeTela`, `sistemas`, `modoLegado`), `components/guard-tela.tsx` ("Acesso negado"),
  `components/editor-telas.tsx` (3 níveis com estado parcial, busca, marcar/desmarcar tudo), `components/menu-sistemas.tsx`.
  Login novo abre as Permissões com o modelo do perfil. `/frente` exige `pdv.pdv`.
- **Gestão RH**: `TelasContext` lê `minhas_telas('rh')` e `is_admin()`; menu/rotas por tela; sem "Criar conta"; só o admin cria
  empresa e dá acesso (`api/admin-users.ts` exige `user_roles.role = 'admin'`); remover da empresa NÃO apaga mais o login.
- **Modo de segurança**: se `minhas_telas`/`meus_sistemas` derem erro, o PDV usa o acesso antigo por perfil (aviso para o admin)
  e o RH libera como antes (aviso).
- Testes: `src/lib/__tests__/telas.test.ts` (86 testes no total). Build OK nos dois apps.
- Conferência só leitura: `supabase/scripts/conferir_telas_antes.sql` (hoje x depois por sistema/grupo/tela, `confere`,
  `alerta_admin` se houver mais de 1 admin). Em 08/11: 5 usuários OK, 1 admin.
- **Como cadastrar uma tela nova**: (1) rota; (2) `TELAS` em `src/lib/telas.ts` (código `<sistema>.<tela>`, grupo, rota, área,
  perfis); (3) no `NAV` (só PDV) `tela: "<código>"`; (4) migration NOVA com `insert into public.telas` (e `public.grupos` se for
  grupo novo); (5) modelos em `permissoes.tsx`; (6) `npm test`.
- **Sistema novo**: checklist do `CLAUDE.md` da raiz (ativar em `public.sistemas` com a url, grupos, telas, `sistemas.json`).
- **Pendente (usuário)**: testar com vendedor; cadastrar a Natália (só Gestão RH). Depois: pôr `GESTAO-RH` no Git
  (sem .env, CSVs, prints, senhas-temporarias.txt). Desligar "Allow new users to sign up" no Supabase (pendência antiga).

## Mudança de pasta (03/11/2026)
- A raiz do git `C:\PROJETOS_CLAUDE\ECO-SISTEMA-TB` agora é uma pasta guarda-chuva. O sistema fica em
  **`PDV SALVADOS\`**, ao lado de `CHECK LIST OPERACIONAL\` e `PROJETOS POP\` (essas duas não estão no git).
- Todos os comandos (`npm ...`, `npx vercel ...`, `npx supabase ...`) rodam dentro de `PDV SALVADOS`.
- **Vercel**: Settings → Build and Deployment → **Root Directory = `PDV SALVADOS`** precisa estar
  configurado ANTES do próximo push, senão o deploy quebra.
- O modo automático do Claude bloqueou `vercel deploy --prod`: o usuário roda com `!`.

Leia este arquivo inteiro antes de qualquer coisa. Depois `CLAUDE.md`, `docs/escopo.md`,
`docs/migracao-dados.md`, `docs/mercado-livre-api.md` e `docs/ANALISE-PRECIFICALOTE.md`.

## Usuário
- Dono de lojas de salvados (lotes de seguradora/leilão, inclusive planilhas de lote do Mercado Livre).
- Iniciante em programação: explicar passo a passo, **sempre em português do Brasil**, sem jargão,
  com comandos prontos para o PowerShell dele.
- **Nunca** pedir, repetir ou digitar senhas, Client Secret ou chaves. Ele faz isso sozinho.
- Arquivos com dados pessoais (e-mails, vendas) ficam FORA do repo, em
  `C:\PROJETOS_CLAUDE\PROJETO LOVABLE\ECO-SISTEMA-TB-main\TABELAS LOVABLE\...`.

## Stack e ambiente
- Vite + React 19 + TanStack Router (SPA; `routeTree.gen.ts` é gerado — `npx vite build` regenera)
  + Tailwind v4 + Supabase (`blqgmueqsqqpflorusrm`, São Paulo).
- `npm run dev` → http://localhost:5173 · `npm test` (Vitest, 49 testes) · `npm run build` (tsc + vite).
- **Migrations**: o usuário aplica no PowerShell dele:
  `npx supabase db query --linked --project-ref blqgmueqsqqpflorusrm -f "<caminho>.sql"`.
  - "already exists" = já estava aplicada (o arquivo roda inteiro numa transação, nada fica pela metade).
  - Arquivos > ~1 MB dão erro 413: dividir.
  - Conferência das 12–14: `supabase/scripts/conferir_migrations_12_14.sql` (só leitura).
- Modo automático do Claude Code bloqueia: SQL remoto, deploy de função com `--no-verify-jwt`,
  `npm install` de URL, `vercel git connect` (mexe na conta). Deploy de Edge Function com JWT funciona.
- Salvar arquivos em `src` recarrega a tela aberta (HMR) e **interrompe o robô de planilha**.
- Chrome conectado ao Claude não abre localhost:5173 (outra máquina/perfil): pedir ao usuário para conferir telas.
- Diálogos `window.confirm/prompt` travam a automação do Chrome.

## Git e publicação
- Repo: github.com/Thiago-b2026/ECO-SISTEMA-TB, local `C:\PROJETOS_CLAUDE\ECO-SISTEMA-TB`.
- Branch de trabalho: `fase1-lotes-pdv-multiloja`. Commits com
  `git -c user.name="Thiago" -c user.email="comprassupermixms@gmail.com" commit ...`
  e rodapé `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Vercel** (conta `comprassupermixms-7340`, time `grupotb`, projeto `eco-sistema-tb`):
  - Site oficial: **https://eco-sistema-tb.vercel.app** (publicado em 01/11/2026 pela CLI).
  - GitHub já conectado: push na `main` atualiza o site; push na branch gera site de teste.
  - Para publicar, o usuário roda:
    `git -C "C:\PROJETOS_CLAUDE\ECO-SISTEMA-TB" push origin fase1-lotes-pdv-multiloja`
    `git -C "C:\PROJETOS_CLAUDE\ECO-SISTEMA-TB" push origin fase1-lotes-pdv-multiloja:main`
  - Ou o Claude publica direto: `npx --yes vercel@latest deploy --prod --yes` (na pasta do projeto; já logado).
  - Variáveis na Vercel (production + preview): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
  - `vercel.json`: rotas do SPA → index.html, cache de /assets, cabeçalhos de segurança.
  - `.vercelignore`: nunca envia `.env`, prints, planilhas.
- **Domínio**: `grupotbdearaujo.com.br` comprado no Registro.br (Pix, 01/11/2026), aguardando publicação.
  Plano: `sistema.grupotbdearaujo.com.br` → CNAME para o valor que a Vercel mostrar (Settings → Domains).

## Lojas e dados
- **SALVADOS LP MS** — CNPJ 65.297.057/0001-40 (código `MATRIZ`): 5.374 vendas legadas, 26 com data
  suspeita, início 01/05/2026.
- **SALVADOS LP** (M A LTDA) — CNPJ 61.387.931/0001-89, Araguaína/TO: 9.088 vendas legadas
  (8.741 finalizadas, 347 canceladas com motivo), R$ 799.826,94, 17 suspeitas, início 01/11/2025.
- **SALVADOS LP MS (duplicada)**: desativada, sem CNPJ; não aparece em relatórios.
- Histórico legado vai até out/2026 (hoje é 01/11/2026).

## O que está pronto (funcionalidades)
- **Acesso**: login, "Esqueci minha senha" (`/nova-senha`), Minha conta (`/conta`, visual Clássico/ERP),
  sem "Criar conta".
- **Empresa por usuário**: não-admin fica preso à loja dele (sem "Todas as lojas"); com mais de uma loja
  escolhe a empresa logo após o login (`src/components/escolher-empresa.tsx`, sessionStorage).
  Admin vê e compara todas. Usuário novo NÃO entra mais automaticamente na Matriz (migration 0013).
- **Permissões** (`src/lib/permissoes.tsx`, `src/components/editor-permissoes.tsx`, tela
  Cadastros → Login de acesso → botão Permissões):
  - empresas do usuário; modelos prontos (Vendedor/caixa, Estoquista, Gerente, Só consulta, Liberar tudo);
    copiar de outro usuário; aviso de alterações não salvas;
  - por área (`permissoes`): vendas, caixa, pessoas, crm, produtos, lotes, financeiro,
    cadastros_financeiros, relatorios × ver/inserir/editar/excluir — políticas RESTRITIVAS no banco
    + gatilho `checa_permissao` (sem "ver" o item some do menu);
  - ações especiais (`permissoes_acoes`): vendas.desconto, vendas.cancelar, caixa.sangria,
    caixa.suprimento, produtos.alterar_preco, produtos.ajustar_estoque (barradas no banco por
    `checa_acoes`), produtos.ver_custo e dados.exportar (só na tela);
  - sem linha = liberado (vale o perfil); admin sempre pode tudo. Formas/meios de pagamento sempre
    legíveis (o PDV precisa).
- **Auditoria** (tabela `auditoria`, gatilho `registra_auditoria`; aba Auditoria em Relatórios, só admin):
  quem inseriu/alterou/excluiu, antes/depois por campo, filtros e exportação. Registra desde a migration 0013.
- **Relatórios** (`src/routes/_app.relatorios.tsx`, `src/components/relatorios-extra.tsx`): atalhos de período
  (padrão 30 dias), filtro de loja próprio, barra fixa, 5 indicadores com variação, colunas por dia/mês,
  formas de pagamento, vendedores, comparativo entre lojas ativas, curva ABC, resultado por lote, itens parados.
- **Exportar Excel/PDF** em todas as telas de dados (`src/lib/exportar.ts`, `src/components/exportar.tsx`):
  CSV com ";" e BOM para o Excel brasileiro; PDF via janela de impressão.
- **Tabelas**: estilo global em `src/styles.css` (cabeçalho fixo, zebra, hover, totais em tfoot).
- **Menu** (`src/lib/nav.ts`, campo `modulo` liga ao controle de permissão): Dashboard, PDV, Lotes, CRM,
  Relatórios, Financeiro, Lojas e configurações; grupo Cadastros (Pessoas, Login de acesso, Produtos,
  Etiquetas, Mercadológico, Formas/meios de pagamento, Contas bancárias, Plano de contas); grupo Movimento
  (Vendas e notas, Movimentações de caixa, Transferências).
- **Multiloja**: `lojas`, `usuario_lojas`, `pode_ver_loja`, `minhas_lojas()`, `src/lib/loja.tsx`.
- **Mercado Livre**: Edge Functions `ml-oauth-start`, `ml-oauth-callback` (sem JWT), `ml-buscar`;
  Client ID 6994712218468875, conta SL20260203173040; retorno usa o secret `APP_URL`.
- **Lotes** estilo PrecificaLote (planilha ML: H produto, E qtd, J valor, F grade, L categoria, M subcategoria),
  robô, desmembrar, avaria parcial, transferir, gráficos, lançar no estoque.
- **Leitor pela câmera** (03/11, `@zxing/browser`, `src/components/leitor-camera.tsx`): lê código de barras
  no lote e no produto avulso.
- **DRE gerencial** (05/11, aba do Financeiro, `src/components/financeiro-dre.tsx`, migration 0016): veio do projeto
  Lovable `rhsupermixms-alt/marketwise-margin-map` (Supabase dele: `bnjkflwykzomjotrqfnn`). UNIFICADO: despesas = contas a pagar,
  agrupadas por `plano_contas.dre_categoria_id` (subcontas herdam); SEPARADO POR EMPRESA; faturamento = vendas do mês ou
  valor digitado em `dre_faturamento` (prioridade); benchmark padrão em `dre_categorias` e por empresa em `dre_benchmark_loja`.
  Dados do Lovable importados e conferidos (101 lançamentos `origem='importacao'`, documento `LOV-<id>`; faturamento mai–jul
  das duas lojas) com `scripts/importar-dre-lovable.mjs` (CSV → SQL; CSVs fora do repo, em Downloads).
- Supabase CLI novo: escrita pede confirmação → usar `--yes`; o Claude consegue conferir com `--read-only`.
- Pessoas e Lojas: só admin (03/11). Erro 403 do Mercado Livre aparece traduzido.
- **Estoque/Produtos**, etiquetas Code128 com editor, dados fiscais.
- **PDV** (`/pdv` abre `/frente` em janela própria): caixa embutido, venda atômica `finalizar_venda`,
  cupom 80 mm, impressões de caixa.
- **Pessoas** (cliente/fornecedor/funcionário/usuário, CNPJ via BrasilAPI), login pela Edge Function
  `admin-usuarios`. **Financeiro** (pagar/receber, fluxo, saldos). **CRM WhatsApp** manual (wa.me).

## Migrations
- `20261031000001`–`0004` e `20261101000001`–`0014`: aplicadas e conferidas.
- **`20261101000015_corrige_checa_permissao.sql`**: corrige "invalid input value for enum caixa_status:
  cancelada" ao abrir caixa (bug da 0013/0014). **O usuário precisa aplicar** — confirmar se rodou.

## Pendências
0. Configurar Root Directory na Vercel e publicar (push na `main`). Investigar o 403 do ML que o
   repositor Eder recebeu ao buscar produto no lote (falta saber se o admin também recebe).
1. Usuário aplicar a migration 0015 e testar: abrir caixa, sangria/suprimento, ajuste de estoque.
2. Supabase → Authentication → URL Configuration: Site URL e Redirect URLs com
   `https://eco-sistema-tb.vercel.app` (manter localhost); secret `APP_URL` nas Edge Functions.
3. Configurar permissões e empresa de cada vendedora (modelo "Vendedor(a)/caixa"); criar logins das
   6 vendedoras e ligar vendas antigas em "Vendedores do sistema antigo".
4. Rodar `supabase/scripts/auditoria_por_loja.sql` e conferir vendas/logins por CNPJ.
5. Segurança: trocar senha de admin, desligar "Allow new users to sign up", renovar Client Secret do ML,
   apagar senha em texto do arquivo `PROJETO SALVADOS.txt`.
6. Domínio `sistema.grupotbdearaujo.com.br` quando o Registro.br publicar.
7. Futuro: NFC-e/NF-e (Focus NFe ou Nuvem Fiscal), uazapi (WhatsApp automático), robô no servidor,
   seguir responsivo para celular.

## Sessão 22/11/2026 (cont.) — Exportação no modelo PrecificaLote e junção de itens repetidos
- **Baixar/Exportar** do lote agora gera **.xlsx** no mesmo modelo de `PRODUTOS 127V.xlsx` (exceljs, carregado só ao exportar):
  - aba Planilha1: nome do lote em C2:I4, Qnt. Pallet, Qnt. Categorias, SUBTOTAL na linha 6 e as colunas
    Pallet · Qtd · Condição (Grade) · Descrição do Item · Valor Unit (preço de venda) · Valor Total · Custo Unit (só para quem vê custo) · Categoria · Link · Codigo (SKU);
  - abas Resumo por Pallet e Resumo por Categoria. Itens "não chegou" e "avaria total" ficam de fora.
- **Importar planilha:** linhas do mesmo produto viram um item só, com a quantidade somada (`unificarLinhas` em `src/lib/duplicados.ts`):
  mesmo código de barras ou mesmo nome normalizado, e a mesma grade. Nome igual com códigos de barras diferentes não junta.
- Lotes já importados (ex.: LOTE MOGI 220V NOVEMB) continuam com as linhas repetidas; juntar esses só com o OK do usuário.
- **Feito com OK do usuário:** no LOTE MOGI 220V NOVEMB (ainda em criação, nada lançado) foram juntados 6 grupos de linhas repetidas,
  mesmo modelo e mesmo anúncio do ML: PMO23B (3→1), MO-02-34, ME23B, PCL10QF, BLQ1300 e L-99-FB. O lote passou de 101 para 94 itens,
  e a quantidade total (128) não mudou. Valor da planilha e custo ficaram pela média ponderada, então o custo total não mudou.
  Ficaram separados de propósito, porque a descrição é diferente: "Liquidificador Série 5000" (P3696/P3697) e "Ventilador de parede 50cm" (P3777/P3779).
- A importação também junta pelo **código do modelo** (`modeloParaJuntar` em `src/lib/similaridade.ts`): "Microondas PMO23B 220v" = "Micro-ondas PMO23B".
  Não junta 220V com 127V (sem voltagem junta com qualquer uma), não junta kit com unidade e não junta códigos de barras diferentes.
  Nome sem código de modelo (ex.: "Ventilador de parede 50cm") só junta se o nome for igual. O valor da planilha vira a média ponderada.

## Sessão 23/11/2026 — % no editar produto e pallets nomeados/renomear
- **Editar produto do lote:** "Custo %" (da planilha, ou do preço) e "Desconto %" (sobre o preço ML) agora vêm preenchidos e dá para editar.
  Mudar o % recalcula o custo / preço de venda, e mudar o valor recalcula o %. O preço de venda usa o arredondamento do lote.
- **Editar produto do cadastro:** novo campo "Custo % do preço" (custo = preço de venda × %), para quem vê custo.
- **Pallets:**
  - na importação da planilha há a coluna opcional "Pallet": cria os pallets com o nome da planilha e liga os itens a eles;
  - a junção de itens repetidos não junta o mesmo produto em pallets diferentes;
  - a tela "Pallets" (botão ao lado do filtro de pallet e em Parâmetros) cria, renomeia e exclui pallets vazios;
  - `codigoPallet` padroniza o nome: até 15 caracteres, maiúsculas, espaço vira hífen.
- A partir de agora o deploy vai só para o `main`, não mais para a branch também, por causa do limite de deploys da Vercel (6 projetos por envio).

## Sessão 24/11/2026 — Tabela do lote sem rolagem lateral e impressão igual ao PrecificaLote
- **Tabela do lote:** cabe sem rolar para o lado (larguras fixas a partir de 1280 px; testado em 1280 e 1366). Planilha ficou embaixo do preço ML;
  ícones aprovar/opções/desmembrar/avaria/excluir foram para a coluna Situação; botões Editar/Etiqueta/Compartilhar embaixo do nome.
  Abaixo de 1280 px (tablet/celular) cada produto vira um cartão.
- **Impressão** (comparada com o PrecificaLote, só leitura): diálogo "Pré-visualização da Etiqueta" (Impressora, prévia em tamanho real, Cancelar/Imprimir);
  etiqueta redesenhada: nome em 2 linhas, SKU na vertical, De / % OFF com 2 casas, Por, código de barras e logo. Modelos prontos: 100x50/1, 33x22/3,
  50x25/2, 70x30/1, 50x30/2. Modelos personalizados (★) usam o desenho novo, com os campos que já tinham (sem logo até marcar "Logo" no editor).
  Nos modelos prontos, Grade e nome da loja não saem mais (igual ao PrecificaLote); dá para ligar num modelo próprio.
- **x/y impressos:** migration `20261124000033_etiquetas_impressas_lote.sql` APLICADA (`lote_itens.etiquetas_impressas`, `registrar_etiquetas_lote`).
  Botão Etiqueta: cinza = nenhuma, amarelo = parte, verde = todas. Etiquetas impressas antes desta data não foram contadas.
- Não verificado: impressão em papel (conferir tamanho e leitura do código de barras na impressora) e o "Imprimir Todos" do PrecificaLote (não foi clicado).

## Sessão 24/11/2026 (cont.) — Lógica do preço da etiqueta igual ao PrecificaLote
- Varredura (só leitura): no PrecificaLote **De = preço atual do ML** (não o cheio) e **Por = preço atual − desconto do lote**. Exemplos: cheio 499 / atual 376 →
  etiqueta "De 376,00"; encontrado 339 / 288 com 70% → 90,99 (lote com planilha arredonda). Nos lotes sem planilha vistos, o preço é exato (415,28 − 10% = 373,75).
- Nossa etiqueta nunca usou o custo. O erro: ao lançar no estoque, o "De" do Cadastro ia com o preço CHEIO (`preco_ml_original`), e o % OFF não batia com o desconto.
  Corrigido na migration `20261124000034_preco_de_igual_preco_ml.sql` (APLICADA): `lancar_lote_estoque` grava `preco_de = preco_ml` (e preenche o De de produto somado que não tinha).
- Editar produto (Cadastro): campos **Preço ML ("De")**, **Desconto %** e **Preço de venda ("Por")**; o custo ficou separado. O "Custo % do preço" tinha sido
  confundido com desconto (P3687: custo foi de 42,71 para 13,50).
- **Feito com OK do usuário (24/11):** De de 43 produtos já lançados corrigido do preço cheio para o preço atual do ML (preço de venda, custo e estoque não mudaram).
  Valores antigos (SKU De antigo→novo), para desfazer se precisar: P3663 659→539, P3668 636.9→463.89, P3669 764.9→568, P3674 649→499, P3683 299.9→194.93, P3686 154.9→98.84, P3688 172.9→109.91, P3691 289.9→204.24, P3692 134.51→114, P3697 419.9→227.99, P3698 266.9→139.9, P3701 207→141, P3703 410.51→344.82, P3705 269.99→190.92, P3711 489.9→286.29, P3717 177.14→119.89, P3723 566.03→484.9, P3731 849.9→783.79, P3734 519→464.17, P3737 631.9→415.9, P3738 529→470.81, P3740 669→515, P3743 735.71→380, P3745 999→648, P3746 504.9→394.99, P3748 129.9→110.9, P3749 397.65→349, P3752 449.9→282, P3754 462.9→237.91, P3758 309.99→227.79, P3760 699.9→561.79, P3761 489.24→463.05, P3762 459.99→349.9, P3764 322.9→187.78, P3765 229.9→134.89, P3767 248.75→189, P3769 199→179.55, P3771 269.9→211, P3772 449.9→341.92, P3775 229.9→156.56, P3776 299→221.56, P3779 305→247, P3780 260.95→229.9.
- **Feito com OK do usuário (24/11):** os 5 com preço alterado à mão passaram a preço ML − 10% exato, com De = preço ML (Por antigo→novo): P3694 174,99→133,99,
  P3713 299,99→269,91, P3687 144,99→85,41, P3727 319,20→172,37, P3750 65,49→48,39. De antigo: 194,90, 470,00, 154,90, 399,00, 72,67.
- **Feito com OK do usuário (24/11):** custo do P3687 voltou de 13,50 para 42,71 (o do lote).
- Observação: o arredondamento (cima, ,99) faz o % OFF ficar um pouco menor que o configurado ("Arredondamento de preços").

## Sessão 25/11/2026 — Etiqueta da loja 2 (impressora nova Elgin/Bematech, rolo com 2 colunas)
- Foto: etiqueta única no meio do rolo, em cima do vão. **Causa confirmada por PDF:** modelo "Meu modelo" (100x50, 1 por linha) impresso com o papel do Windows em 50x25
  (uma etiqueta só): o Chrome reduziu pela metade e a impressora centralizou. A de baixo da foto (P3729, 14:57) saiu em 100x50 real, ocupando 2 linhas.
- Banco: P3717 4 impressões (até 14:48), P3729 1 (14:57), P3675 5 (15:28), P3669 1 (15:28); "Meu modelo" salvo às 15:40 (depois da foto, continua 100x50/1).
  O banco não guarda a impressora nem o modelo usados em cada impressão, nem a loja de onde se imprimiu o lote.
- Computador novo já vinha com o 1º da lista ("Meu modelo"). Agora precisa **escolher a impressora** antes de imprimir (fica salvo no computador).
- Novo no diálogo: "Papel na impressora (Windows): 103 × 25 mm", "Teste e ajuste" (folha de molduras que não conta como impressa; ajuste fino em mm por computador,
  `eco.ajusteEtiqueta`). Cada linha de etiquetas é uma página (`paginas`), conferido em PDF: 103x25, sem página sobrando.
- Editor de etiquetas: "Salvar como novo" sempre disponível; "Salvar alterações" avisa que o modelo vale para todas as lojas.
- PENDENTE: configurar o papel no Windows da loja 2 (103 × 25 mm, medir o rolo) e imprimir o teste.
- **Vídeo da loja 2 (25/11 15:49):** calça jeans A100114, 3 cópias por tentativa (15:40, 15:47:27, :38, :49, 15:48:08, usuário ELMORANE): modelos de 3, 2 e 1 por linha,
  todos espremidos em ~50 mm no meio do rolo. Confirma que o papel do Windows está com 50 mm de largura; nenhum modelo do sistema resolve sem criar o papel 103 × 25.
- Ajuste fino passou a ser **por modelo** e por computador (`eco.ajustesEtiqueta`). Criado no banco o modelo "LOJA 2 - Elgin L42 (50x25, 2 por linha)"; "Meu modelo" e os
  prontos não foram alterados: as duas configurações ficam.
- **Foto das 16:02 (25/11):** ventilador P3774 (7 tentativas, 16:00–16:03) com 2 por linha: saiu 25 mm de largura, começando 25 mm da borda = página de 103 mm encolhida para 50 mm.
  O papel do Windows continua em 50 mm. Usuário confirmou: etiqueta 50x25.
- **PrecificaLote (código público):** imprime HTML com `@page { size: 103mm 25mm }` (largura × por linha + vão), igual ao nosso; a diferença era imprimir num quadro da própria página
  (nós abríamos janela). Igualado: computador usa quadro, celular continua com janela. Com o papel em 50 mm, o PrecificaLote também encolhe: testar lá para confirmar.
- Passo a passo do driver Elgin/Seagull na tela "Teste e ajuste" (abas Configuração de página e Papel de etiquetas).
- **18:15 (25/11):** mais 3 tentativas (P3774), ainda encolhido. Conta: página 103 mm num papel de 50 mm = 48,5% (metade, encostado em cima), como nas fotos.
  O Chrome guarda o último tamanho de papel de cada impressora; tem que trocar em "Mais definições → Tamanho do papel". Teste ganhou régua (mede o tamanho real).
  Modelo "LOJA 2 - Elgin L42" passou a página 101,6 × 25 mm (vão 1,6), o tamanho 4 × 1 pol que costuma existir nesses drivers.
- **Varredura PrecificaLote (25/11 noite, só leitura):** Perfil → Impressora Padrão: 100x50/1 (vão 0), 33x22/3 (3), 50x25/2 (3), 70x30/1 (0), 50x30/2 (3); editor de etiqueta
  "Somente visualização". "Imprimir 1 (HTML)": `@page` 103×25 mm; "Imprimir todas (PDF)": página do PDF também 103×25 mm (largura × por linha + vão).
  Mesma geometria do nosso: com o papel do Chrome em 50 mm, os dois encolhem. Aguardando: teste do PrecificaLote no computador da loja 2 e prints do papel.
- **Excluído com OK do usuário (25/11):** modelo "LOJA 2 - Elgin L42 (50x25, 2 por linha)". Fica só "Meu modelo" + os 5 prontos (usar o 50x25/2 na loja 2).

## Sessão 26/11/2026 — Etiqueta da loja 2 (continuação)
- Foto 10:14: P3687 (tentativas 09:01–09:02 e 10:10) em 100x50, 50x25/2 e 33x22/3, todas centralizadas no meio do rolo de 2 colunas (metade em cada etiqueta).
  A Elgin L42 imprime centralizada: a impressora centraliza a imagem pela largura do papel que o driver manda. Com o papel do driver/Chrome em ~50 mm, tudo cai no meio.
  A loja 1 funciona porque o rolo de lá é de 1 coluna (100x50).
- Este computador (DESKTOP-UMQFTHO) não tem a Elgin instalada; tem AnyDesk. Próximo passo: configurar o papel do driver na loja 2 (largura da linha inteira) ou acesso remoto.
- **AnyDesk na loja 2 (26/11 11:24–11:28, com autorização do usuário):** impressora "ELGIN L42-DT" usa o driver **4BARCODE 4B-2074B** (Seagull), não o da Elgin.
  Preferências de impressão (do usuário): já tinham "ROLO 2 COLUNAS (103,0 x 25,0 mm)", térmica direta, etiquetas com intervalo 3,0 mm.
  **Padrões de Impressão (Propriedades → Avançado), que valem para o Windows/Chrome: estavam em "USER (100 x 180 mm)"** → trocado para ROLO 2 COLUNAS, Aplicar/OK.
  Na lista do driver também existem "ETIQUETA DUPLA 50x25 (102 x 25)" e "Novo papel de etiquetas (103 x 25)", criados antes por alguém da loja.
  Falta: fechar o Chrome inteiro na loja 2, imprimir o teste (50x25/2) e conferir a régua; se o Chrome ainda guardar o papel antigo, escolher ROLO 2 COLUNAS em Mais definições.
- **CAUSA REAL (26/11 11:37, AnyDesk):** no Chrome da loja 2, janela de imprimir → Mais definições → **Escala "Personalizado" = 50** (fica gravada no Chrome).
  Por isso tudo saía pela metade e no meio do rolo. Trocado para **Padrão**; com ROLO 2 COLUNAS a prévia ficou com as 2 molduras de 50×25 lado a lado. Teste enviado à impressora.
  A tela "Teste e ajuste" agora avisa da Escala primeiro.
- **Teste 11:48 (26/11):** tamanho certo (escala Padrão). Impressão ~2,5 mm deslocada para a esquerda: corta o "C" do nome e o SKU vertical; moldura da 1ª etiqueta
  termina antes da borda. Provável faixa de liner exposto na lateral do rolo. Correção: "Teste e ajuste" do 50x25/2 nesse computador, Direita (+) = 2,5 mm.
- **11:55 (26/11, AnyDesk):** o ajuste do 50x25/2 no Chrome da loja 2 estava em 0 (não tinha ficado salvo). Colocado Direita = 2,5 mm (fica no navegador daquele computador);
  prévia com escala Padrão e papel ROLO 2 COLUNAS; teste de molduras impresso. Aguardando a foto do resultado.
- **RESOLVIDO (26/11):** usuário confirmou que a etiqueta da loja 2 saiu certa. Receita para impressora de rolo com 2 colunas: modelo 50x25/2; padrão da impressora
  (Propriedades → Avançado → Padrões de impressão) = papel 103×25 (ROLO 2 COLUNAS); no Chrome, Escala = Padrão (não "Personalizado"); ajuste fino Direita = 2,5 mm.

## Sessão 02/12/2026 — Vivi (vendedora) sem desconto e sem venda retroativa
- Banco conferido: VIVIANE (vendedor, Monte Sinai) com `vendas.desconto` e `vendas.retroativa` = true desde 01/12 18:22 e tela `pdv.vendas` liberada.
  Simulado como ela no banco: `permite_acao('vendas.desconto')` e `pode_venda_retroativa()` = true. Último login dela: 01/12 15:21 (antes da liberação).
- Causa: o front só lia as permissões ao abrir a página. Agora `PermissoesProvider` relê ao voltar para a janela (no máx. 1 vez por minuto)
  e a cada 5 minutos. Testado com dados simulados (desconto aparece sem sair e entrar).
- O botão "Lançar venda retroativa" fica só em Vendas e notas (pedido antigo do Thiago), não no PDV de frente de loja.
- Supabase CLI: `npx supabase` passou a baixar a 3.5.0, que não abre neste Windows (spawn UNKNOWN). Usar `npx -y supabase@3.0.0 ...`.
- **Limite de desconto por colaborador (02/12):** migration `20261202000035_limite_desconto.sql` APLICADA: `permissoes_acoes.limite` (só na chave
  `vendas.desconto`; vazio = sem limite), `limite_desconto_pct()` e a trava `trg_limite_desconto` (constraint trigger adiada: no fim da venda soma o
  desconto dos itens + o da venda e compara com o valor bruto; vale no PDV e na venda retroativa; vendas legado não passam). Ensaio como a VIVIANE com
  limite 10: 5% e 10% passam, 15% bloqueia ("Desconto de 15% passa do seu limite de 10%"). Ninguém tem limite ainda (comportamento igual ao de antes).
  Editor de permissões: campo "até __ %" ao lado de "Dar desconto na venda". PDV: mostra "Desconto X% · seu limite Y%", trava antes de fechar e o
  desconto por item agora também respeita a permissão (antes ficava liberado na tela).
- **Cadastro de produtos × Cadastro de usuários (02/12):** migration `20261202000036_grupos_cadastro_produtos_usuarios.sql` APLICADA (só nomes e
  ordem dos grupos `pdv.produtos` e `pdv.cadastros`). Menu com dois grupos: "Cadastro de produtos" (Produtos e abas) e "Cadastro de usuários"
  (Pessoas e usuários, Empresas). Ninguém ganhou nem perdeu acesso: as telas e os códigos continuam os mesmos.
- **Importar produtos por planilha (02/12):** Produtos → Cadastro ganhou "Planilha modelo" e "Importar planilha" (para quem pode cadastrar).
  Modelo .xlsx (`baixarModeloProdutos`): Nome*, Preço de venda*, Quantidade, Código de barras, Grade, Custo, Categoria + aba "Como preencher".
  Leitura (`src/lib/importar-produtos.ts`): acha as colunas pelo título (aceita outra ordem), valida nome/preço, junta repetidos da planilha
  (mesmo nome ou código, mesma grade, soma a quantidade) e marca o que já existe na loja. Prévia com Novo / Já cadastrado / Erro; opção de somar
  a quantidade nos já cadastrados (`movimentar_estoque` entrada). Os novos entram pela `criar_produto` (mesmas travas do Produto avulso).
  Sem migration. Testado com dados simulados no navegador (modelo → preencher → prévia → importar).

### 02/12/2026 — Cadastro de pessoas x Cadastro de usuário; planilha de produtos por letras
- Grupo "Cadastro de usuários" do PDV agora tem DUAS telas com flag própria no editor de permissões:
  **Cadastro de pessoas** (`pdv.pessoas`, /pessoas: clientes, fornecedores, funcionários) e
  **Cadastro de usuário** (`pdv.usuarios`, /cadastro-usuarios: quem tem login). Migration 0037 APLICADA
  (quem tinha Pessoas ganhou Cadastro de usuário com o mesmo valor; ações ver/editar/exportar).
  Criar login e dar permissões continua só do admin. /usuarios e /pessoas?filtro=usuario abrem a tela nova.
  A tela é a mesma (`src/components/pagina-pessoas.tsx`, prop `modo`).
- Importar produtos por planilha: letras das colunas configuráveis como no lote (padrão do modelo A nome, B preço,
  C qtd, D EAN, E grade, F custo, G categoria; primeira linha 2), prévia refeita ao trocar letra. Aba "Como preencher"
  do modelo mostra a letra de cada coluna.
- Importação de produtos: **Relatório dos duplicados** (.xlsx) na prévia e depois de importar. Lista os já cadastrados
  (SKU, preço do cadastro mantido x preço da planilha não usado, estoque antes, quantidade somada, estoque depois,
  situação/erro) e os repetidos na própria planilha (juntados). Do já cadastrado só a quantidade é aproveitada.

### 02/12/2026 (cont.) — Cadastro numa tela só; venda retroativa com limite em meses
- Desfeita a tela separada "Cadastro de usuário": o menu tem só **Cadastro** (/pessoas) com filtros Todos, Clientes,
  Fornecedores, Funcionários e **Usuários (login)**; o que a pessoa é se marca por flag no cadastro. A tela
  `pdv.usuarios` virou só a permissão "Cadastro: ver usuários e login" (mostra o filtro Usuários). /cadastro-usuarios e
  /usuarios abrem /pessoas?filtro=usuario. `pagina-pessoas.tsx` removido.
- Venda retroativa: limite em MESES por pessoa (`permissoes_acoes.limite` da ação vendas.retroativa; vazio = sem
  limite; admin sem limite). Editor de permissões: "até [N] meses" ao lado da chave. Banco:
  `limite_retroativa_meses()`, `inicio_retroativa(meses)` e `lancar_venda_retroativa` reescrita (era fixo 30 dias).
  Quem já tinha a permissão ficou com 1 mês. Migration 0038 APLICADA. Front: `inicioRetroativa()` em sale-datetime.
- Editor de permissões: grupo **Cadastro** (antes "Cadastro de usuários") com 4 flags — Cadastro de cliente, fornecedor
  e funcionário (pdv.pessoas), Cadastro de usuário e login (pdv.usuarios), Cadastro de produto (pdv.produtos, saiu do
  grupo de produtos) e Cadastro de empresa (pdv.lojas, deixou de ser só do admin; nasce desmarcado; criar empresa
  continua só do admin no banco). O grupo "produtos" das permissões virou "Produtos e estoque". O MENU LATERAL NÃO
  MUDOU (Cadastro de produtos / Cadastro de usuários) — menu.test tem a exceção documentada. Migration 0039 APLICADA.
- Correção (teste da Vivi): Produto avulso / Planilha modelo / Importar planilha só apareciam para admin, gerente e
  estoquista (perfil). Agora: perfil de estoque OU tela "Cadastro de produto" + área Produtos com "Inserir".
  Banco: `pode_cadastrar_produto()`; `criar_produto` usa ela; `movimentar_estoque` libera só ENTRADA por ela
  (ajuste/perda continuam com pode_estoque). Migration 0040 APLICADA. Nagila (vendedora) também tem a marcação.

### 02/12/2026 (noite) — Relatórios: média por dia, vendas por horário e ranking de desconto
- Dashboard → RELATÓRIOS ganhou (como no painel antigo do Lovable, prints na pasta):
  KPIs Média por dia (faturamento ÷ dias corridos do período, sem dias futuros), Itens vendidos, Descontos (R$ e % do
  valor cheio) e Cancelado (R$, nº e %); "média por dia" no título do Faturamento por dia; seções **Vendas por horário**
  (0h–23h, pico) e **Ranking de desconto por vendedor** (vendas, c/ desconto, vendido, desconto R$, %; ordena por valor
  ou por %; Excel/PDF). Banco: `relatorio_vendas_extra(loja, de, ate)` (migration 0041 APLICADA). Desconto = valor
  cheio (preço × qtd dos itens) − total. Front: `src/lib/relatorio-extra.ts`, `src/components/relatorio-desconto-hora.tsx`.
- Atenção: as vendas lançadas como retroativas ficam na hora digitada (padrão 12:00), então em novembro quase tudo
  aparece às 12h.
- Auditoria: nas ALTERAÇÕES o gatilho `registra_auditoria` gravava registro_id e loja vazios (lia o id depois de
  reduzir antes/depois aos campos alterados). Corrigido (migration 0042 APLICADA); as 16 vendas canceladas antigas
  recuperadas pelo instante exato do cancelamento. As 89 alterações antigas de produto ficam "(não identificado)".
  Tela: venda sempre "nº X" (busca o número pelo id quando a alteração não guarda), produto pelo nome; tipo em
  destaque (as linhas com nome de produto entre as vendas eram cadastros de PRODUTO, não vendas).
- **Busca no ML sem preço (06/12, links de catálogo `/p/MLB…`):** a API do ML deixou de mandar o preço do catálogo
  (`buy_box_winner` vazio em todos; `/products/{id}/items` responde 403 PolicyAgent). E a extensão não lia a página de catálogo,
  porque ela publica um `ProductGroup` com as variações em `hasVariant` (não um `Product`). Extensão **1.2.0**: lê o ProductGroup,
  usa a variação do próprio link (productID = MLB do /p/), marca do grupo; preço reserva pelo `meta itemprop=price`. Testado no
  Chrome: MLB26284634 → 34,90 / de 39,99; MLB38664056 → 35,47. Inserir produto mostra aviso amarelo para extensão < 1.2
  (`extensaoLeCatalogo()`). Cada computador precisa baixar o zip de novo, descompactar por cima e recarregar a extensão.
  - 1.2.1: no catálogo o preço vem do `meta itemprop=price` (o que a página mostra, do vendedor do link; ex. meli.la/131KzVw
    → 57,01 / de 69,71), a oferta da variação fica de reserva (pode ser de outro vendedor: 63,34). Inserir produto → Link mostra
    "Extensão X instalada". Se a pessoa "atualizou" e nada mudou: o Extrair tudo cria outra pasta e o Chrome segue na antiga →
    remover a extensão e "Carregar sem compactação" na pasta nova (a que tem o manifest.json).
- **Trocar a loja atualiza a tela na hora (12/12):** várias telas buscavam os dados só ao abrir e não olhavam a loja (precisava F5).
  Agora o `_app.tsx` remonta a tela aberta com `key={lojaAtual}` no GuardTela, e a `/frente` remonta o PDV com `key={filtroLoja}`
  (o carrinho recomeça: não dá para vender produto de uma loja na outra).
- **Estoque mais claro (13/12, migrations 0043 e 0044 APLICADAS):** item de lote só aparece no PDV depois de "Lançar no estoque"
  (lançar de novo ignora os já lançados e soma no produto que já existe — não duplica).
  - 0043: `lotes_resumo` ganhou `itens_lancados`, `itens_fora_estoque`, `itens_prontos_lancar` (coluna "No estoque" na lista de
    lotes); `produtos_em_lote_nao_lancado(_loja_id, _termo)` (security definer) → PDV avisa "está no LOTE X, ainda não lançado".
    Dentro do lote: faixa amarela "X itens ainda NÃO estão no estoque" + botão "Lançar X no estoque" (verde quando tudo lançado).
  - 0044: tela nova `pdv.estoque` (grupo produtos, ordem 55, mesmos usuários/valores de Transferências). Aba ESTOQUE em Produtos
    (`src/components/estoque-aba.tsx`): totais, busca, filtro por lote, paginação (25/50/100/200), um botão por produto que abre
    `EstoqueProdutoDialog` (Resumo/histórico, Entrada/devolução, Balanço = contagem, Perda, Transferir), marcar vários e
    "Transferir marcados" (uma transferência com todos os itens), botão "Transferências" (receber/cancelar; aviso "X a receber").
  - A aba TRANSFERÊNCIAS saiu (a tela `pdv.transferencias` continua como permissão de transferir dentro do Estoque; /transferencias
    leva para o Estoque). Em Cadastro saíram os ícones histórico/movimentar; clicar no número do estoque abre a mesma janela.
- **Autorização de desconto acima do limite (13/12, migration 0045 APLICADA):** tabela `autorizacoes_desconto`; ação nova
  `vendas.autorizar_desconto` (restrita: desligada até o admin marcar; admin sempre pode). Funções: `pedir_autorizacao_desconto`,
  `responder_autorizacao_desconto(_id, _aprovar, _modo)` (só até o PRÓPRIO limite; ninguém aprova o próprio pedido),
  `cancelar_autorizacao_desconto`, `autorizacoes_desconto_painel()`. `trava_limite_desconto` aceita a venda com autorização
  aprovada (mesmo vendedor e loja, % ≥ o da venda, 15 min) e marca como usada (uma venda só).
  - PDV (`src/components/autorizacao-desconto.tsx`): janela com as duas opções — senha de quem autoriza no caixa (cliente de uso
    único `clienteTemporario()`, signOut scope local) ou pedido à distância (PDV confere a cada 4 s). `AvisoAutorizacoes` (canto
    da tela + bipe, a cada 10 s) no `_app.tsx` e na `frente.tsx` para quem pode autorizar. Só aparece com o sistema aberto
    (notificação no celular com o sistema fechado = etapa futura, se pedirem).
- **Lote:** botão "Ver só os X que faltam" na faixa amarela e o motivo em cada item ("falta aprovar / dar preço / clicar em Lançar").
- **Pedido de estoque de outra loja (13/12, migration 0046 APLICADA):** PDV sem estoque → `procurarSemEstoque` (lote não lançado,
  `estoque_outras_lojas(_loja_id,_termo)` por nome/EAN — SKU não, e produtos zerados desta loja). Caixa amarela com "Pedir"
  (`pedir_estoque`) ou vermelha "ESTOQUE ZERADO" / "PRODUTO NÃO CADASTRADO". Tabela `pedidos_estoque`; quem responde
  (`responder_pedido_estoque`: Transferir = `enviar_transferencia` de verdade, ou Negar) = perfil de estoque + loja de origem +
  tela `pdv.transferencias`. Avisos no canto: `AvisosFlutuantes` (desconto + estoque) em `_app.tsx` e `frente.tsx`;
  vendedor acompanha em "Meus pedidos de estoque" (`meus_pedidos_estoque`). Recebimento continua em Estoque → Transferências.
- **Dashboard e Relatórios abrem no mês atual (01 até hoje)**, não mais "últimos 14/30 dias" (que pegavam o mês anterior).
- **Custo 45% (13/12, migration 0047 APLICADA):** todos os produtos já cadastrados (as 2 lojas) ficaram com custo = 45% do preço
  do ML (produto de lote) ou do preço cadastrado (avulso). Cópia do custo anterior em `backup.custo_produtos_20261213`
  (schema `backup`, sem acesso pela API). Daqui para frente vale a margem real negociada: o cadastro avulso tem
  um campo "Custo" com seletor R$ | % (`src/components/campo-custo.tsx`, lembra a escolha; também no Editar produto). SKU (código interno) já é automático: A… avulso, P… lote.
- **Editar venda (13/12, migration 0048 APLICADA):** ação nova `vendas.editar` (restrita). `editar_venda(_venda_id, _data_venda,
  _pagamentos, _motivo)` muda só data/hora e pagamento (mesmas regras de troco da finalizar_venda), limpa data_suspeita,
  refaz esperado/diferença do caixa se ele já estava fechado e o dinheiro mudou; histórico em `vendas_edicoes`.
  Tela: lápis em Vendas e notas → `src/components/editar-venda-dialog.tsx`; histórico aparece ao abrir a venda.
  Regra combinada: toda função nova com controle ganha flag em Permissões + teste com e sem a permissão.
- **Pedido de alteração de venda (13/12, migration 0049 APLICADA):** quem não tem `vendas.editar` pede
  (`pedir_edicao_venda`, vale 15 min); quem tem (ou admin) responde com senha no balcão ou pelo aviso
  (`responder_edicao_venda`, aplica via `_aplicar_edicao_venda`). Aviso `AvisoPedidosEdicao` dentro de AvisosFlutuantes.
  Histórico em `vendas_edicoes.autorizado_por`.
- **14/12:** venda retroativa ganhou o pedido de autorização de desconto (igual ao PDV); PDV abre o pedido sozinho se
  o banco barrar o desconto; `src/components/aviso-versao.tsx` (no __root) mostra "Saiu uma versão nova · Atualizar agora"
  comparando o /assets/index-*.js da aba com o do /index.html publicado (só em produção, a cada 3 min e ao voltar à janela).
- **Produtividade do cadastro (14/12, migration 0050 APLICADA):** `produtividade_cadastro(_de,_ate,_loja_id)` junta lote_itens
  (operador, origem busca/planilha/manual) + produtos sem lote (created_by, `produtos.cadastro_origem` avulso/planilha — antigos
  classificados por rajada <5 s = planilha). `criar_produto` ganhou `_forma` (default 'avulso'; planilha manda 'planilha').
  Ação nova restrita `produtos.produtividade` (sem ela vê só a própria). Tela: `src/components/produtividade-cadastro.tsx`,
  botão "Produtividade" em Produtos → Cadastro e em Lotes.
- **Correção 14/12 (migration 0051 APLICADA):** a 0050 tinha recriado `criar_produto` com `pode_estoque()` (versão de 21/11) e tirou o
  cadastro de quem só tem a flag "Cadastro de produto" (Nagila/Viviane). 0051 volta `pode_cadastrar_produto()`.
  LIÇÃO: antes de recriar função, pegar a versão do BANCO (`pg_get_functiondef`), não a da migration mais antiga.
- **Avulso com busca no ML (14/12, migration 0052 APLICADA):** `src/components/busca-ml-avulso.tsx` (Link pela extensão /
  Nome / Código pela API) no topo do Produto avulso; `criar_produto` ganhou `_marca, _foto_url, _ml_link, _preco_de` (opcionais).
- **14/12 (tarde):** função `ml-buscar` publicada aceitando também `pode_cadastrar_produto()` (vendedor com a flag Cadastro de
  produto) — `exigirPapel(req, papeis, permissaoExtra)`. Captura pela extensão aceita links curtos `meli.la`.
  Editar produto ganhou "Buscar no ML" para completar foto/marca/link (e "Usar o nome do anúncio").
- **16/12:** migration 0053 APLICADA: `estoque_outras_lojas` acha por palavras (qualquer ordem, sem acento). PDV: botão "Procurar nas outras
  lojas" no fim da lista de resultados; produto zerado procura também pelo nome. Produto avulso: aviso fixo quando a extensão
  não está ativa/antiga e motivo do erro fica na tela (Vivi cadastrou sem foto em 16/12, provável extensão desligada no PC dela).
  Pendente (ideia): botão para pedir o lançamento de produto que está em lote não lançado.
- **16/12 (Lotes):** migration 0054 APLICADA: `pode_lotes()` aceita quem tem a tela `pdv.lotes` + área Lotes "ver" (antes só por perfil; a aba
  abria vazia para vendedor). Inserir/editar/excluir seguem a área Lotes. `lancar_lote_estoque` e mercadológico continuam com `pode_estoque()`.
- **17/12 (custo 45%):** migration 0055 APLICADA: 30 avulsos da Viviane e da Nágila (depois da 0047) voltaram a custo = 45% do preço
  (estavam 50% em 14/12, 40% e, desde 16/12, R$ 45,00 digitado no modo R$ do CampoCusto). Cópia em `backup.custo_produtos_20261217`.
  ELMORANE (Eldorado) tem 150 de 160 fora dos 45%: não mexido (não foi pedido).
- **17/12 (custo 45% Elmorane):** migration 0056 APLICADA: 54 avulsos da Elmorane voltaram a 45% do preço (44 tinham custo >= preço);
  produtos de lote NÃO mexidos (custo do rateio do lote). Cópia em `backup.custo_produtos_20261217b`.
  `CampoCusto` agora abre SEMPRE em % (não lembra mais a escolha); para valor em R$ troca no seletor.
  Pendente de decisão: perfil "Financeiro" (Eva Regina está como gerente) e tela "Auditoria e Produtividade" (proposta feita).
- **17/12 (perfil Financeiro + Auditoria):** migrations 0057 (enum `financeiro`), 0058 (`pode_financeiro()` = admin/gerente/financeiro; 6 funções do financeiro e 24 políticas trocaram is_gestor() por pode_financeiro(); "pessoas: ler" inclui financeiro; EVA REGINA → financeiro) e 0059 (tela `pdv.auditoria` "Auditoria e produtividade", grupo Dashboard, rota /auditoria, ações ver/exportar; política "auditoria: tela lê"; RPC `auditoria_produtividade(_de,_ate,_loja_id)` com tempo ativo = soma de intervalos ≤15 min) TODAS APLICADAS. admin-usuarios publicada com PAPEIS + financeiro. Front: modelo "Financeiro" no editor de permissões; tela /auditoria com abas Produtividade, Tempo e Auditoria (reusa AuditoriaRelatorio). Financeiro NÃO tem caixa, vendas, estoque, lotes nem transferências (is_gestor/pode_estoque continuam).
- **18/12 (vendas/relatórios):** migration 0060 APLICADA: `venda_pagamentos.parcelas` (1–24, >1 só no crédito); finalizar_venda, lancar_venda_retroativa e _aplicar_edicao_venda gravam `parcelas` (alteradas a partir do banco por replace); relatorio_vendas separa `credito_parcelado` em por_forma; relatorio_vendas_extra ganha parcelado_valor/vendas e pagamento_por_vendedor. Front: parcelas no PDV/retroativa/editar venda ("Crédito 3x"); Vendas com filtros nº (qualquer data), vendedor e pagamento, sem Hoje/Este mês; Relatórios sem atalhos de período, com "Média por mês" (≥2 meses) e tabela "Formas de pagamento por vendedor", sem a aba Auditoria (fica em /auditoria); Resumo do Dashboard com calendário De/Até (padrão mês atual; compara com período anterior); Produtividade do cadastro sem atalhos.

## Sessão 19/12/2026 — Aviso "pedir estoque" na venda retroativa
- Viviane não conseguia lançar: o aviso de produto em outra loja/lote só existia no PDV e ela lança pela **venda retroativa**. A janela
  (`venda-retroativa-dialog.tsx`) agora usa o mesmo `PainelSemEstoque` + `MeusPedidosEstoque`, com o link "Procurar nas outras lojas"; a busca acha
  pelas palavras em qualquer ordem. Banco sem mudança (simulado como Viviane: acha na Eldorado e pede).
- Quem responde o pedido da Eldorado: Elmorane ou admin. Quem confirma o recebimento no Monte Sinai: Elmorane, Eder ou admin (vendedor não).
- **Importação do lote 668/1346 do PrecificaLote: parada.** O site proíbe leitura automática (403) e o Baixar/Exportar dá erro 500 no servidor deles.
  Aguardando a planilha (o usuário está resolvendo). Combinado: loja Eldorado, só os que faltam, custo 35%, mostrar a lista antes de gravar; estoque ele ajusta depois.

## Sessão 19/12/2026 (cont.) — Um modelo só de planilha (o do lote / PrecificaLote)
- **Modelo único:** títulos na linha 7, produtos na 8: Pallet, Qtd, Condição, Descrição do Item, Valor Unit, Valor Total, Custo Unit, Categoria, Link, Codigo
  (`CABECALHO_LOTE` em `src/lib/importar-produtos.ts`), usado no Baixar/Exportar do lote, nas duas importações e na planilha modelo do cadastro (+ K Código de Barras).
- **Reconhecimento automático** pelos títulos: lote (`linhaModeloLote`) e cadastro (`reconhecerPlanilha`, que aceita também o modelo antigo). Outras planilhas: letras à mão.
- **Robô: nome ou link primeiro** (`lotes.ordem_busca`, migration 0061 APLICADA); o segundo caminho só entra se o primeiro não bater. `lote_itens.link_planilha` e
  `codigo_planilha` guardam o que veio. Achado pelo link sem preço = "similar" (conferir). Custo do lote = % do lote sobre o Valor Unit (coluna Custo Unit ignorada).
- **Cadastro:** grava o link; custo zerado usa a % da tela (35 sugerido no modelo do lote). Não busca no ML.
- Testado com `LOTE OUTUBRO ABERTURA PALETES.xlsx` (1.575 itens, 2.927 un., 0 erros), sem gravar. **Falta:** testar a busca pelo link com o ML de verdade (lote pequeno).

## Sessão 19/12/2026 (cont.) — Pedir para lançar produto de lote
- Viviane tentou vender o Multiprocessador Turbo Chef (LOTE RICARDO 24/11, Monte Sinai, não lançado): o aviso não tinha botão e ela cadastrou de novo (5 un.).
- Migration 0062 APLICADA: `pedidos_lancamento` + RPCs `pedir_lancamento`, `meus_pedidos_lancamento`, `pedidos_lancamento_painel`, `negar_…`, `cancelar_…`.
  Botão **Pedir para lançar** no aviso (PDV e venda retroativa); aviso flutuante **Abrir o lote / Negar** só para admin, gerente e estoquista da loja com a tela Lotes.
  Fecha sozinho quando o item é lançado. `produtos_em_lote_nao_lancado` agora acha pelas palavras em qualquer ordem.
- **A conferir com o usuário:** cadastros avulsos da Viviane com quantidade redonda (ex.: 100 moletons, 1 vendido) podem ser estoque estimado; o Multiprocessador vai
  duplicar/somar quando o LOTE RICARDO for lançado; lote TESTEE (Monte Sinai) talvez seja só teste.
- LOTE OUTUBRO ABERTURA PALETES criado no **Monte Sinai** com desconto 0% (robô rodando; perguntado se a loja e o desconto estão certos, sem resposta).
- **Em aberto:** sem preço no ML, usar o Valor Unit da planilha? (sugerido, sem resposta).

## Sessão 19/12/2026 (cont.) — Preço da planilha e tela "Something went wrong!"
- Decidido: LOTE OUTUBRO ABERTURA PALETES fica no Monte Sinai, desconto 0%.
- Sem preço no ML (e planilha com link do anúncio): preço de venda = Valor Unit da planilha, sem desconto nem arredondamento (`precoDaPlanilha` em `lotes.ts`);
  item fica Similar e a tela mostra "preço da planilha". Os 2 itens já buscados sem preço foram preenchidos.
- Erro "Failed to fetch dynamically imported module": quem abre o site no meio da troca de versão recebe 404 e o Chrome guarda (assets são `immutable`), nem F5 resolve.
  `src/lib/recuperar-carga.ts` + `src/components/tela-erro.tsx` (defaultErrorComponent) renovam os arquivos e recarregam sozinhos (máx. 1x por minuto).
  Ao conferir uma publicação, só abrir o site DEPOIS do "success" da Vercel.

## Sessão 19/12/2026 (cont.) — Hora da venda na Frente de Caixa
- Migration 0063 APLICADA: ação especial `vendas.editar_hora` (grupo Caixa, desligada até o admin marcar) e `finalizar_venda` com `_hora` opcional (HH:MM, sempre hoje, nunca futuro).
  Campo **Hora da venda** no PDV (`pdv-tela.tsx`), vale só para uma venda. `created_at` guarda a hora real; Vendas e notas mostra "Lançada no sistema em…".
- É temporário: o usuário vai desmarcar a permissão quando o estoque estiver em ordem.

## Sessão 19/12/2026 (cont.) — Lote: busca sem abrir o site
- O ML passou a pedir verificação após poucas buscas na aba do robô (não contornamos). Alternativa: **Buscar sem abrir o site** = consulta oficial (`ml-buscar`),
  link primeiro, 1 chamada por item, 20/200/todos. Exato do link + preço da planilha = Sucesso; parecido pelo nome = Similar. Sorteio de 24: 8 exatos, 10 parecidos, 6 fracos.
- **Pelo link** (por item): mesma captura do avulso (extensão). **Não achados: usar a planilha**: nome, preço e custo, sem foto, vai para Sucesso.
- Corrigido: a busca apagava a categoria da planilha (`camposDoCandidato`); categorias dos 21 itens já buscados devolvidas.
- Teste real de 20 itens pela consulta oficial: 8 sucesso, 9 similar, 3 não achados, ~1 min, sem verificação. O usuário tinha clicado no botão antigo:
  **Buscar na fila** (destaque) agora é a consulta oficial; a busca pela aba virou "Buscar abrindo o site" (secundário).

## Sessão 20/12/2026 — Lote: modo rápido
- Conferir Similar um por um tomava muito tempo. Consulta oficial agora faz 5 buscas juntas (60 itens em 20 s, sem erro) e cada item já sai **Sucesso**:
  exato do link = nome e foto do ML; parecido >= 85 (`NOTA_FOTO`) = foto do ML com nome e preço da planilha; abaixo disso = só planilha, sem foto (`fecharPelaPlanilha`).
- **Resolver o resto pela planilha**: o mesmo para os que já estavam Similar/Não encontrado/Erro. **Pelo link** também aparece em Sucesso sem foto.
- LOTE OUTUBRO (Monte Sinai): busca terminou sem erro (1.525 sucesso, aprovados pelo usuário). O usuário confirmou que os repetidos do estoque vieram deste lote:
  14 itens ligados ao cadastro avulso (`lancado_produto_id`), entrando só a diferença (Faca +43, Forma N18 +7). Chaleira Atacama fica para somar normal (veio de outro lote).
  Vários avulsos têm mais unidades que o lote (C-30, L-99, Creatina, Interruptor, VSP-40, Wanke): falta o usuário contar.
- **Lançar no estoque não gravava lote grande**: limite de 8 s do site, e 1.548 itens levavam ~80 s (cancelava tudo). Migration **0064** (aplicada): índices hash por nome
  normalizado e código de barras + `lancar_lote_estoque` em partes de até 4 s, devolvendo `restam`; a tela repete até acabar. Ensaio: ~3 s, 2.811 un.
  Próxima migration: 0065. Falta o usuário clicar em Lançar de novo e conferirmos as quantidades.
- **LOTE OUTUBRO lançado e conferido** (20/12): 1.548 itens, 2.811 un., sem erro, negativo ou duplicado; saldo = movimentos em todos os produtos da Monte Sinai.
  Suspeitas para o usuário resolver: 196 dos 394 avulsos entraram com quantidade redonda (20, 30, 50, 100...), parece estimativa, precisa contar; A100552 com 23,64 un.
  (cadastrado 28,64); C-30 em dois cadastros (58 a 119,90 e 59 a 85,00); Kit 2 Filtros Ap-35 com custo 22,62 acima do preço 20,99.
- **Janela Estoque do produto** (migration **0065**, aplicada): aba Histórico com todas as movimentações (quem fez, saldo depois, filtro, Excel/PDF);
  `balanco_estoque(produto, contado, esperado)` recusa se o estoque mudou enquanto contava; Inativar no Resumo só com estoque zerado e sem transferência
  a caminho (gatilho `trg_trava_inativar_produto`); flag nova `produtos.inativar` (restrita; gerentes já ganharam). Filtro Inativos na aba Estoque;
  botão de estoque também no Cadastro. Próxima migration: 0066. Pendente do usuário: AREIA DE GATO 2KG (A100043, Eldorado) inativa com 30 un.
- **Trava de cadastro repetido** (migration **0066**, aplicada e publicada em 20/12): comparação nova em `src/lib/duplicados.ts`
  (`compararProdutos`/`indiceParecidos`/`paresRepetidos`: plural, "700 ML"="700ml", ordem das palavras, código de modelo sem medidas, mesmo anúncio ML;
  220v×127v e EAN diferente nunca juntam). Lote: janela "Conferir antes de lançar" (somar neste / criar novo) → `lancar_lote_estoque(_lote_id, _vinculos)`.
  Avulso: "É outro produto" pede motivo (gravado em `produtos.motivo_parecido`, aparece na Auditoria). Planilha: situação "Parecido" com escolha por linha.
  Aba Estoque → "Possíveis repetidos": `juntar_produtos(_fica,_sai)` (precisa inativar + ajustar estoque; move estoque com histórico e inativa o outro)
  e "Não são o mesmo" (`produtos_nao_repetidos`). Na publicação: Monte Sinai 73 pares (23 fortes), Eldorado 23. Próxima migration: 0067.
- **Plano Cadastro único + Depósito** decidido em 20/12 (ver docs/PLANO-CADASTRO-UNICO.md). Próximo passo: Fase 1, aguardando o ok.
- **Cadastro único – Fase 1** (migration **0067**, aplicada e publicada em 20/12): tabela `catalogo` + `produtos.catalogo_id` (not null; único por loja).
  `produtos` = ficha do local (estoque, SKU, custo, histórico). Gatilho `produtos_catalogo_ins` liga ficha nova ao cadastro (mesmo SKU, EAN ou nome
  de outro local) e copia nome/preço; `produtos_catalogo_sync` repete nome, código, foto, link, categoria, fiscal e PREÇO nas fichas irmãs.
  `vincular_catalogo(_produto,_ao)` (precisa `pode_inativar_produto`). Loja nova **Depósito Salvados** (`lojas.deposito = true`, código DEP;
  gerente e estoquista com acesso); `trg_trava_venda_deposito` bloqueia venda; PDV mostra aviso. `lancar_lote_estoque` aceita vínculo a cadastro de
  outro local; `receber_transferencia` acha destino pelo cadastro. Migração: 3.009 cadastros para 3.015 fichas; 6 ligados entre lojas; Ventilador
  Arno e Scanner com preços diferentes ficaram para "Possíveis repetidos → Entre os locais" (38 pares na Eldorado). Item de lote ligado a cadastro
  existente fica com o preço do cadastro (imprimir etiqueta depois de lançar). Próximo: Fase 2 (enviar do Depósito / pedido pelo PDV), Fase 3
  (variações). Próxima migration: 0068.
- **Preço no cadastro único** (migration **0068**, aplicada e publicada em 20/12): lote/cadastro com o mesmo produto e outro preço →
  maior atualiza sozinho em todos os locais (`precos_alterados`; `checa_acoes` libera com `app.preco_auto`); menor vira `pedidos_preco`
  (um pendente por cadastro) com aviso "Baixar preço?" (`AvisoPedidosPreco`, `pedidos_preco_painel`, `responder_pedido_preco`).
  Flag nova restrita `produtos.autorizar_preco` (gerentes ganharam; admin sempre). Ensaio: estoquista/vendedor sem permissão; gerente aprovou e
  baixou nos 3 locais. Próxima migration: 0069. Pendente: Fase 2 (enviar do Depósito / pedido pelo PDV) e Fase 3 (variações).
- **Cadastro único – Fase 2** (migration **0069**, aplicada e publicada em 20/12): flag restrita `produtos.enviar_deposito`
  (`pode_enviar_deposito()`; gerente e estoquista com acesso ao Depósito ganharam). `enviar_transferencia` e `responder_pedido_estoque`
  recusam origem Depósito sem a flag; `pedidos_estoque_painel` só mostra pedidos do Depósito para quem tem. PDV: "No Depósito / em outras lojas"
  (já vinha de `estoque_outras_lojas`). Estoque com Depósito: "Enviar marcados para a loja"; janela do produto: aba "Enviar p/ loja".
  Próxima migration: 0070. Pendente: Fase 3 (variações número/cor/voltagem e campos por categoria).
- **Parecidos no pedido e no envio** (migration **0070**, aplicada e publicada em 20/12): `palavras_produto`/`nota_parecido` (plural, "700 ML"=700ml,
  voltagem diferente = 0); `parecidos_outros_locais` (PDV mostra etiqueta "parecido"); `parecidos_no_destino`/`parecidos_do_pedido` +
  `ligar_para_transferir` (quem pode enviar daquela origem) → tela `src/components/mesmo-cadastro.tsx` "Usar o mesmo cadastro?" nos 3 envios
  (marcados, aba "Enviar p/ loja", Transferir do pedido). `vincular_catalogo` agora chama `vincular_catalogo_interno` (fechada ao público).
  Próxima migration: 0071. Pendente: Fase 3 (variações e campos por categoria).
- **Cadastro único – Fase 3** (migration **0071**, aplicada e publicada em 20/12): `categoria_campos` (campos por categoria, só admin altera;
  cartão "Campos por categoria" na aba Mercadológico), `produto_grupos`, `catalogo.atributos`/`grupo_id`. Avulso: categoria obrigatória e,
  se a categoria tem campos, lista de variações → `criar_produto_variacoes` (cada variação = produto com SKU/estoque, nome "Base 40 Preto").
  Editar produto: `definir_atributos` cobra os obrigatórios. Lote/planilha/existentes ficam como estão. Front: `src/lib/categorias.ts`,
  `src/components/variacoes-campos.tsx`, `src/components/campos-categoria-admin.tsx`. Próxima migration: 0072. As 3 fases do plano concluídas.
- **Cadastro em todos os locais + limpeza de nomes** (migrations **0073** e **0074**, aplicadas e publicadas em 23/12): o usuário confirmou o
  modelo multiloja: um cadastro só, visível em qualquer local com estoque 0; estoque só muda com entrada/transferência.
  `cadastro_outros_locais(_loja)` (jsonb; tira o que já tem mesmo nome/EAN ali) e `garantir_ficha(_produto,_loja)` (cria a ficha do local só ao
  abrir; `produtos.ficha_auto` não conta na produtividade). NÃO criar todas as fichas de uma vez: `vincular_catalogo` recusa cadastros com
  ficha na mesma loja. Front: `src/lib/cadastro-locais.ts`; com busca digitada, zerados aparecem. `limpar_nome_produto` + gatilho
  `trg_a_limpa_titulo` (produtos e lote_itens) = `src/lib/limpar-nome.ts` (manter iguais); 36 nomes com avaliação/preço/repetição corrigidos.
  Lote e avulso novos ainda entram na loja escolhida em "Loja atual" (não vão sozinhos para o Depósito). Próxima migration: 0075.
- **Lotes em todos os locais** (migration **0075**, aplicada e publicada em 23/12): a aba Lotes não filtra mais pela "Loja atual" (`listarLotes()`),
  tem coluna "Local" e filtro "Todos os locais"; a RLS continua: cada um vê os lotes dos locais liberados. `cadastro_outros_locais` devolve
  `lote_id`, para o filtro por lote do Estoque funcionar no Depósito. Lançar o lote continua entrando no local do lote. Próxima migration: 0076.
