# 📒 HISTÓRICO – PORTAL GRUPO TB (cadastro único de acessos do Ecossistema TB)

## 📍 ONDE PARAMOS
**15/11/2026 → QUADRO GERAL PUBLICADO** (0026 aplicada, Portal no ar com login e quadros por permissão, incluindo Meta de Vendas). **16/11:** arquivos do POP (4) e da Precificação (8) enviados ao bucket; o quadro abre direto no conteúdo principal. **Falta:** liberar o POP para a equipe nas Permissões; conferir/apagar o CSV `categorias-export-2026-11-05_19-35-00.csv` enviado à Precificação.

**AGORA (08/11 noite):** Portal = página aberta, SEM login, com os quadros fixos GESTÃO SALVADOS e GESTÃO RH (Sessão 3). Sistema novo → incluir o quadro em `PORTAL/src/pages/Inicio.tsx`. O resto está pausado.

**Fase 1 (banco): APLICADA e conferida em 08/11** (294 linhas convertidas, 140 liberadas; Natália só RH nas 3 lojas da Supermix; PDV com Monte Sinai e Eldorado). Antes disso: Em 08/11, o usuário achou que tinha aplicado a 0018, mas no banco não existe nada dela. Ela roda inteira de uma vez, então não ficou nada pela metade.

**Etapas combinadas (08/11):** 0 (RH no Git, publicando pelo push) → A (menu novo do PDV) → B (Portal) → C (PDV lê o Portal) → D (RH lê o Portal + tela de entrada) → E (limpeza).
**Etapa 0 e Etapa A: código pronto e commitado.** Falta o usuário configurar o Root Directory do gestao-rh na Vercel (`GESTAO-RH`) e publicar com push no `main`.
**Próximo passo depois disso:** Etapa B (Portal).

**Depois:** fase 2, a tela do Portal (requisitos abaixo).

---

## 🧭 CONTEXTO
- **O que é:** o Portal é o lugar único onde **só o admin** cadastra usuários e dá acessos para todos os sistemas do Ecossistema TB.
- **Código do sistema:** `portal`, inativo até a fase 2.
- **Site:** https://portal-grupotb.vercel.app. Depois, `sistema.grupotbdearaujo.com.br`.
- **Banco:** Supabase ECO-SISTEMA-TB (`blqgmueqsqqpflorusrm`). As tabelas centrais ficam no schema `public`, e as migrations em `PDV SALVADOS/supabase/migrations/` (regra do `CLAUDE.md` da raiz).
- **Estrutura:** Grupo TB → **REDE** (empresa) → **UNIDADES**.
  - Cada unidade tem o seu CNPJ. Matriz ou filial sai do CNPJ: final /0001 = matriz, outro final = filial.
  - A unidade é a tabela `public.lojas`, que ganhou `rede_id`, `tipo` e `sistemas`.
  - **Rede SALVADOS LP:** Monte Sinai (65.297.057/0001-40) e Eldorado (61.387.931/0001-89), as duas matriz.
  - **Rede SUPERMIX BRAZ:** Supermix Loja 1, 2 e 3 (nomes provisórios; o usuário renomeia e põe os CNPJs pelo Portal). Elas são ligadas às lojas `loja1`, `loja2` e `loja3` do Gestão RH, sem mexer nos lançamentos.
- **Permissões por unidade:** sistema → grupo → tela → ação.
  - Tabelas: `public.acoes` (catálogo extensível), `public.tela_acoes` e `public.usuario_permissoes`. Sem linha = bloqueado; o admin pode tudo.
  - Funções: `pode(tela, ação, unidade)`, `minhas_unidades(sistema)`, `minhas_permissoes(sistema, unidade)`, `copiar_permissoes(usuário, de, para)` e `sincronizar_permissoes_legado()`. Esta última só pode ser rodada antes da fase 3.
  - "Marcar a rede inteira" grava em cada unidade que existe hoje. Unidade nova não herda nada.
- **Fases:**
  1. Banco
  2. Tela do Portal
  3. PDV e RH passam a ler o Portal (ações por tela no lugar das áreas e dos papéis Dono/Admin/Operador)
  4. Limpeza: tirar do PDV as telas antigas de permissão

---

## 🎨 REQUISITOS DA FASE 2 – TELA DO PORTAL (pedido do usuário em 08/11/2026)
1. **Topo:** "ECOSSISTEMA TB", em letra de forma (maiúsculas) e negrito.
2. **Logo abaixo:** a lista de **EMPRESAS** (redes) cadastradas, cada uma com as suas unidades (matriz e filiais).
3. **O admin escolhe a empresa** → aparece **"USUÁRIOS DESTA EMPRESA"**, com o botão **"+ ADICIONAR USUÁRIO"**.
4. **Ao abrir um usuário naquela empresa:** unidades → sistemas → grupos → telas → ações (os flags). Deve ter:
   - marcar a rede inteira de uma vez;
   - copiar de uma unidade para outra;
   - estado parcial nos checkboxes de cada nível;
   - busca, "Marcar tudo" e "Desmarcar tudo";
   - modelos prontos e "copiar de outro usuário";
   - aviso de alterações não salvas.
5. **Lista GERAL de usuários:** abro uma pessoa e vejo tudo o que ela acessa em todas as empresas. **Desativar ali tira o acesso de tudo** (todos os sistemas e todas as unidades).
6. **Visual:**
   - títulos, menus e botões em **letra de forma e negrito**;
   - textos longos, valores e tabelas em letra normal, para ler melhor.

7. **Tela de entrada do usuário (depois do login):**
   - Aparece a lista de **EMPRESAS** que ele acessa.
   - Ao clicar numa empresa, logo **abaixo do nome** aparecem só os **SISTEMAS** que essa empresa usa e que ele tem liberados nela.
   - Clicou no sistema, ele abre **já dentro daquela empresa**, sem pedir login de novo e sem perguntar a empresa outra vez. O sistema recebe a empresa ou unidade escolhida e usa a mesma sessão do Supabase.
   - Se a pessoa só tem uma empresa e um sistema, abre direto.
8. **ATIVO / INATIVO / EXCLUIR**, para empresas (redes e unidades) e usuários:
   - **Botão Ativar/Inativar.** Inativo some das listas e não consegue entrar, mas o histórico fica. Dá para reativar.
   - **Filtro** nas listas: Ativos / Inativos / Todos.
   - **EXCLUIR** só aparece se o cadastro nunca teve movimento (cadastro de teste): sem vendas, caixa, estoque, lançamentos do RH nem registros na auditoria. Se tiver, mostrar: **"Não pode excluir, já tem histórico. Use Inativar."**
   - Antes de excluir, confirmar: **"Tem certeza? Não dá para desfazer."**
   - **Excluir usuário** apaga o login e as permissões dele (só quando ele não tem histórico). **Inativar** só bloqueia a entrada.
   - Onde fica o "ativo":
     - `public.redes.ativo` e `public.lojas.ativo` (unidades) **já existem**. A de redes vem na 0018; a de lojas já existia.
     - **Usuário:** `public.profiles.ativo` já existe. Na fase 2, inativar também bloqueia o login no Supabase Auth, pela função de servidor que já faz isso no PDV (`admin-usuarios`, ação "ativo").
     - **Vínculo usuário–unidade:** ainda não existe como tabela, porque as permissões são linhas por unidade. Na fase 2 entra uma **migration nova** (0019) com `public.usuario_unidades (user_id, unidade_id, ativo, atualizado_por, atualizado_em)`. Inativar o vínculo bloqueia aquela unidade sem apagar as marcações. Não precisa refazer a fase 1.
9. **Loja nova no Gestão RH:** só o admin adiciona (`rh.adicionar_loja`). Ela vira **unidade da rede automaticamente** e entra nas análises por loja e global, mas **não libera ninguém**. No Portal, o botão **"Copiar permissões da Loja 1 para a loja nova"** usa `public.copiar_permissoes(usuário, de, para)`. Testado no ensaio: copiou 10 linhas e a Natália passou a ver a Loja 4.
   - Até a fase 3, o Gestão RH ainda mostra todas as lojas da empresa para quem é membro dela, porque hoje o RH controla o acesso por empresa. Na fase 3, passa a ser por unidade.

Também valem na fase 2:
- só o admin entra (telas `portal.*` são exclusivas do Admin);
- login único do Supabase, sem tela de "Criar conta";
- quem cria usuário é o Portal, **sem perfil do PDV e sem loja obrigatória** (resolve o caso de usuário só do RH, como a Natália);
- remover acesso **nunca** apaga a conta de login;
- relatórios por unidade, por rede (global) e pelo grupo todo;
- seguir o checklist de sistema novo do `CLAUDE.md` da raiz (pasta, histórico, `sistemas.json`, publicação na Vercel no time `grupotb`).

---

## 🧭 ORGANIZAÇÃO NOVA DO MENU DO PDV (pedido em 08/11/2026)
Os **grupos no banco já nascem assim na fase 1**. A troca do menu na tela do PDV fica para a **fase 3**.
- **DASHBOARD:** Dashboard, Relatórios
- **PDV · FRENTE DE LOJA:** PDV, Vendas e notas
- **PRODUTOS:** Cadastro de produtos, Mercadológico, Lotes, Etiquetas, Transferências (e Mercado Livre, que é uma rota escondida)
- **FINANCEIRO:** Financeiro (pagar, receber, fluxo, DRE), Movimentações de caixa, Formas e meios de pagamento, Contas bancárias, Plano de contas
- **CADASTROS:** Empresas (antes "Lojas e configurações"), Pessoas. Login de acesso continua aqui até a fase 4, porque vai para o Portal.
- **CRM E WHATSAPP:** CRM

Regras:
- É só agrupamento: cada subtela mantém o seu código e o seu flag. Ninguém perde nem ganha acesso.
- No menu, a tela principal abre e mostra as subtelas logo abaixo.

## 🔑 LOGIN LIGADO À PESSOA (fases 2 e 3)
- No Portal, o login do usuário fica ligado à **PESSOA** (`public.pessoas.user_id`).
- No PDV, a tela Pessoas mostra **"tem login: sim/não"** e um botão que abre o Portal.
- **Caso conhecido:** a Natália tem cadastro em Pessoas ("NATHALIA", `eh_usuario = false`), mas o login dela foi criado pela tela Usuários do Gestão RH e **não está ligado à pessoa**. Ligar os dois no Portal (fase 2).

---

## 🗓️ SESSÕES

### Sessão 1 – 08/11/2026 – Desenho e fase 1 (banco)
**O que foi feito:**
1. Desenho aprovado: Grupo TB → rede → unidades (CNPJ, matriz e filial automáticas); permissões por unidade com ações por tela; Portal em site próprio.
2. Migration da fase 1 escrita, mas ainda não aplicada. Nenhum comportamento muda nos sistemas e nenhum dado é movido. O PDV passa a filtrar as unidades que usam o PDV (`minhas_lojas`, `lojas_ativas` e `relatorio_por_loja`).
3. Conferência só leitura rodada: os 5 usuários deram OK, com 1 admin.
4. Requisitos visuais e de navegação da fase 2 anotados acima.

**Decisões:**
- Unidades da Supermix com nomes provisórios.
- As vendedoras mantêm desconto e sangria na conversão (era o acesso de hoje); o usuário pode tirar depois.

5. A loja "SUPER MIX BRAZ", criada no PDV em 08/11 (CNPJ 17.890.178/0001-58, sem nenhum movimento e sem usuários), foi **reaproveitada** como a unidade da loja1 do RH: vira "Supermix Loja 1" (matriz), só RH, e sai do PDV. Não há unidade duplicada.
6. A Natália (login criado pelo RH, sem perfil do PDV e sem loja) estava sem telas de RH. Pela regra 3c da migration, membro do RH sem nenhuma tela de RH recebe Painel e Histórico.
7. Grupos do PDV refeitos conforme o menu novo (seção acima).
8. Conferência rodada de novo: tudo OK, com a Natália em destaque (só RH, nas 3 unidades da Supermix).
9. **Ensaio desfeito:**
   - vendas, caixa, estoque e lançamentos iguais em 4 de 4 lojas, e lançamentos do RH intactos;
   - faturamento do RH por unidade: Loja 1 = 6.754.074,54, Loja 2 = 3.320.453,99, Loja 3 = 3.050.348,30, somando os mesmos 13.124.876,83;
   - o PDV mostra só Monte Sinai e Eldorado;
   - a Natália lança no Painel, não edita a empresa e não vê o PDV;
   - a NAGILA vende, mas não edita produto nem cancela venda;
   - 294 linhas de permissão, 140 liberadas.

10. **Aplicação:** o usuário disse que aplicou, mas o banco não tem nada da 0018 (sem tabelas, sem colunas, nada pela metade). Aproveitei que ela não estava aplicada e incluí nela:
    - a **loja nova do RH vira unidade automaticamente**: gatilho `trg_rh_loja_cria_unidade`;
    - `rh.adicionar_loja` **só para o admin**;
    - `rh.criar_empresa` também cria a rede.

    No Gestão RH, o "+ Adicionar loja" aparece só para o admin.
11. **Ensaio desfeito, de novo:**
    - dados iguais em 4 de 4 lojas, e lançamentos do RH intactos;
    - a loja SUPER MIX BRAZ continua sendo a mesma, agora "Supermix Loja 1", só RH e matriz;
    - o PDV mostra só Eldorado e Monte Sinai;
    - a Natália foi barrada ao adicionar loja;
    - o admin criou a Loja 4, que virou unidade da SUPERMIX BRAZ com 0 permissões;
    - copiar da Loja 1 → Loja 4 gravou 10 linhas, e a Natália passou a ver a Loja 4;
    - a Natália continua sem PDV.
12. 88 testes OK; build OK no PDV e no Gestão RH.

**Onde parou:** aplicar a 0018 de verdade.

---
### Sessão 2 – 08/11/2026 – Recomeço pelo simples: TELA INICIAL (etapa 1)
**Pedido do usuário:** parar tudo e fazer uma coisa de cada vez.
- A 0019 NÃO foi aplicada: está só no commit 1918825.
- A troca de nomes "Caixa" / "Formas de pagamento" está commitada, mas NÃO publicada.
- O PDV e o RH não foram mexidos.

**O que foi feito:**
1. Site do Portal criado nesta pasta (Vite + React + Supabase, cores do PDV):
   - **login:** mesmo login, sem "Criar conta";
   - **tela inicial:** cabeçalho "ECOSSISTEMA TB" e botão SAIR. Um quadro grande por sistema liberado, lido de `public.meus_sistemas()`: GESTÃO SALVADOS (PDV) e GESTÃO RH. Clicar abre na mesma aba.
2. Nesta etapa os quadros só abrem o site, e a pessoa entra com o login lá. **"Já logado" fica para a próxima etapa, separada.**
3. O site usa só a chave pública (anon). Script `scripts/vercel-variaveis.mjs` cadastra as 2 variáveis públicas na Vercel.
4. Build OK.

5. **Publicado em 08/11:** https://portal-grupotb.vercel.app. Projeto `portal-grupotb` na Vercel, com as 2 variáveis públicas. A Vercel ligou o projeto ao GitHub sozinha.
   - Hoje ele é publicado pela CLI, de dentro da pasta.
   - Antes do próximo push no `main`, configurar **Root Directory = `PORTAL`** e passar a publicar pelo push.

**Onde parou:** o usuário confere a tela inicial. Próxima etapa, separada: "já logado" ao clicar no quadro.

---
### Sessão 3 – 08/11/2026 – Portal SEM senha e nome "ECO SISTEMA TB"
**O que foi feito (só no Portal; PDV, RH e banco intocados; migrations 0019 e 0020 continuam paradas):**
1. O nome passa a ser **"ECO SISTEMA TB"** em letra de forma e negrito, no cabeçalho e na aba do navegador. Fica numa linha só, também no celular.
2. **Página aberta, sem login.** Saem a tela de login e o botão SAIR, e o Portal não consulta mais o banco (sem Supabase).
3. Os quadros são sempre os mesmos: **GESTÃO SALVADOS** (https://eco-sistema-tb.vercel.app) e **GESTÃO RH** (https://gestao-rh-tau.vercel.app), abrindo na mesma aba. A senha é pedida pelo próprio sistema, que mostra só o que a pessoa tem liberado.
4. ⚠️ **SISTEMA NOVO = INCLUIR O QUADRO AQUI:** a lista de quadros é **fixa no código**, na constante `SISTEMAS` em `PORTAL/src/pages/Inicio.tsx`. Ao criar um sistema novo, incluir o quadro (código, título, descrição, endereço, ícone) e também em `MEU SUPERVISOR/sistemas.json`.
5. O script de variáveis e o `.env.example` foram retirados, porque não há mais conexão com o banco. As variáveis antigas na Vercel ficaram, mas não fazem nada.

**Observação:** existe a migration `20261108000020_rh_cadastro_filiais.sql` e há mudanças em `GESTAO-RH/src/pages/Empresas.tsx` que NÃO são desta sessão (outra sessão, talvez o Meu Supervisor). Não foram tocadas.

**Onde parou:** publicar o Portal (`npx --yes vercel@latest deploy --prod --yes` dentro da pasta PORTAL).

---
<!-- NOVAS SESSÕES ENTRAM ABAIXO, NO MESMO FORMATO -->

## Sessão – 10/11/2026 (Check List Operacional entra no Portal)
- Quadro **Check List Operacional** ("Rotinas, fotos e planos de ação por loja", ícone de prancheta) incluído em `src/pages/Inicio.tsx`.
- A url é **prevista** (`https://checklist-grupotb.vercel.app`) e precisa ser confirmada quando o projeto for criado na Vercel (time grupotb, Root Directory `CHECK LIST OPERACIONAL/app-checklist-mobile`).
- Sistema, grupos e telas: migration `GESTAO SALVADOS/supabase/migrations/20261110000023_checklist_telas.sql`, espelhada em `GESTAO SALVADOS/src/lib/telas.ts`. **Ainda não aplicada** (depende do OK do usuário).
- Portal **não publicado** nesta sessão.

## Sessão – 12/11/2026 (QUADRO GERAL: todos os apps dentro do Portal) — 📍 ONDE PARAMOS AGORA
**Pedido do usuário:** o Portal é o "QUADRO GERAL" (print em `MODELO DO QUADO GERAL`): todo app criado deve virar um quadro lá; ele abre o Portal, escolhe o app e entra.
**Para retomar:** o usuário digita `quadrogeral` no terminal (atalho em `%USERPROFILE%\.local\bin\quadrogeral.cmd`).

**Análise feita (nada foi alterado no código nem publicado):**
- No ar e no Portal (conferido 200): Gestão Salvados, Gestão RH, Check List Operacional.
- TREINAMENTOS COM POP: só páginas HTML prontas (29 POPs, 6 fluxos, workbook, aula) → entra como quadro.
- PRECIFICAÇÃO: o cérebro do curso fica em `C:\Users\THIAGO\cerebro-precificacao-ia` (Python local, painel 127.0.0.1:8780, dados confidenciais). Decisão sugerida e aceita na conversa: **NÃO recriar o app do zero** (sistema inteiro + conteúdo do curso trancado no cofre); o quadro mostra só os **resultados** (`dados/saida/`: relatorio_precificacao.html, implantacao_precos.xlsx, simulacao_price.xlsx, plano_de_acao.md).
- CRM (fase 0) e MEU SUPERVISOR (sem tela): quadros "Em breve", sem clique.
- PROJETO LOVABLE e PROMPTS: não são apps, ficam fora.

**Plano proposto:**
1. Portal volta a ter **login** (mesmo e-mail/senha do Supabase `blqgmueqsqqpflorusrm`, sem "Criar conta"). O login foi tirado na Sessão 3; volta porque o Portal vai guardar conteúdo próprio.
2. POP e resultados da Precificação dentro do Portal, num **bucket privado** do Supabase Storage (link solto não abre sem login).
3. Quadros "Em breve" para CRM e Meu Supervisor.
4. Publicar o Portal só com OK do usuário.

**FALTA O USUÁRIO RESPONDER antes de começar:**
- (a) Quem vê o quê: **todos com login veem todos os quadros** OU **cada um vê só os liberados** (via permissões / `meus_sistemas()`; ex.: Precificação só para o Thiago)?
- (b) Pode mandar os resultados da Precificação (custo/margem) para o banco (área privada)?

**RESPOSTAS DO USUÁRIO (12/11/2026, fim do dia):**
- (a) RESPONDIDA: **cada pessoa vê só os quadros que tem liberados**, por permissão, igual já funciona hoje nos sistemas (usar `meus_sistemas()` / permissões por unidade). Vale para TODOS os projetos que entrarem no Portal.
- (b) Não respondida de forma explícita; o usuário disse que "todas as informações que vamos alimentar no Portal" fazem parte do ecossistema → confirmar em uma linha antes de subir os resultados da Precificação.
- **Meu Supervisor** terá acesso a TODAS as informações e TODOS os usuários do ecossistema (ver decisão registrada em `MEU SUPERVISOR/HISTORICO_MEU_SUPERVISOR.md`). Por isso o nome ECO SISTEMA TB: tudo ligado num lugar só.
**Próximo passo ao retomar:** confirmar (b) e começar pelo item 1 do plano (login + quadros por permissão).
- (b) RESPONDIDA em 13/11/2026: **SIM** — os resultados da Precificação (`C:\Users\THIAGO\cerebro-precificacao-ia\dados\saida\`: plano_de_acao.md, relatorio_precificacao.html, implantacao_precos.xlsx, simulacao_price*.xlsx, arquivos_para_o_sistema\precos_semana_*.csv/xlsx) vão para o bucket privado do Supabase. Quadro PRECIFICAÇÃO liberado de início **só para o Thiago** (recomendado e aceito); o Meu Supervisor poderá ler. Ao refazer a precificação, reenviar os arquivos.
**TODAS AS DECISÕES TOMADAS. Próximo passo ao retomar:** começar o item 1 do plano (login no Portal + quadros por permissão), depois POP e Precificação no bucket privado, depois "Em breve" para CRM e Meu Supervisor. Publicar só com OK do usuário.

## Sessão – 13/11/2026 (madrugada) – QUADRO GERAL: login + quadros por permissão + POP e Precificação dentro do Portal
**Feito (NADA aplicado no banco, NADA publicado, NADA commitado — esperando o usuário):**
1. **Portal com login de novo** (mesmo login; sem "Criar conta"). Quadros vêm de `public.meus_sistemas()` → cada pessoa vê só o que tem liberado; admin vê tudo + quadros "EM BREVE" (CRM e Meu Supervisor, sem clique, só para o admin).
   Arquivos: `src/App.tsx`, `src/pages/Login.tsx`, `src/pages/Inicio.tsx`, `src/pages/Arquivos.tsx`, `src/components/Topo.tsx`, `src/lib/{supabase,navegacao,quadros}.ts(x)`. Dependências: `@supabase/supabase-js@2.45.4`, `marked@12.0.2`. Build OK.
2. **POP e Precificação abrem DENTRO do Portal** (`/pop`, `/precificacao`): lista os arquivos do bucket privado `portal-arquivos/<codigo>/`; HTML/MD em iframe sandbox (sem acesso à sessão), PDF abre, planilha baixa (URL assinada de 60 s). Admin: "+ Enviar arquivos" (substitui pelo nome; nome sem acento), "Apagar".
3. **Migration `GESTAO SALVADOS/supabase/migrations/20261113000026_portal_quadros_pop_precificacao.sql`** (NÃO aplicada): POP ativo com url do Portal; sistema novo `precificacao`; grupos/telas `pop.treinamentos` e `precificacao.resultados` (ação ver); bucket privado `portal-arquivos` (50 MB/arquivo); função `portal_pode_ler_pasta` + políticas (lê quem tem tela do sistema; só admin grava).
4. Espelho `GESTAO SALVADOS/src/lib/telas.ts` + teste atualizados (131 testes OK, tsc OK) e `MEU SUPERVISOR/sistemas.json` (pop com url; precificacao novo).
5. `PORTAL/para-enviar/{pop,precificacao}` com as cópias para subir (fora do git e da Vercel). O **vídeo da aula (108 MB) ficou fora**: passa do limite de 50 MB do plano grátis.

**Achado:** o `CLAUDE.md` da raiz (regras do Ecossistema) e a pasta `docs/` aparecem como apagados no git; o CLAUDE.md está igual dentro de `CRM SUPER MIX BRAZ/`. Não mexi; avisar o usuário.

**PRÓXIMOS PASSOS (na ordem, todos do usuário ou com OK dele):**
1. Aplicar a 0026 (na pasta GESTAO SALVADOS): `npx supabase db query --remote=blqgmueqsqqpflorusrm --yes -f "supabase/migrations/20261113000026_portal_quadros_pop_precificacao.sql"`.
2. Publicar o Portal (pasta PORTAL): `npx --yes vercel@latest deploy --prod --yes`. Conferir que as variáveis VITE_SUPABASE_URL/ANON_KEY ainda estão na Vercel (ficaram da Sessão 2).
3. Entrar no Portal como admin → TREINAMENTOS COM POP → "+ Enviar arquivos" (pasta `PORTAL/para-enviar/pop`); PRECIFICAÇÃO → idem (`para-enviar/precificacao`).
4. Para liberar POP para a equipe: publicar o PDV com o telas.ts novo (só DEPOIS da 0026) e marcar em Login de acesso → Permissões. Precificação: só o Thiago (admin já vê).
5. Commitar (branch própria do Portal, sem misturar com o Check List) quando o usuário pedir.

## Sessão – 13/11/2026 (noite) – Limpeza das pastas sem uso
- Movido para `C:\GTB_ PROJETOS_CLAUDE\ARQUIVO-ECO-SISTEMA-TB` (fora do repositório, nada apagado): `PROJETO LOVABLE/` (exports antigos do Lovable, com uma cópia velha do repo), `MODELO DO QUADO GERAL/` (print de referência do quadro), o zip da pasta `PRECIFICAÇAO/` (era um pacote de POP; a pasta vazia saiu), `GESTAO-RH/dados-lovable/` + 4 screenshots do RH, `GESTAO SALVADOS/prints/`, `planilha/` e 3 fotos .jpg. Nenhum desses arquivos estava no git.
- O `CLAUDE.md` da raiz e a pasta `docs/` (que tinham ido parar em `CRM SUPER MIX BRAZ/`) voltaram para a raiz. Conteúdo idêntico ao do git; o achado da sessão anterior está resolvido.
- Continua no lugar, por ainda estar em uso: `TREINAMENTOS COM POP/` (fonte e vídeo de 108 MB), `PORTAL/para-enviar/` (até subir os arquivos no bucket), a tela de permissões do PDV (sai na fase 4) e `GESTAO-RH/api/admin-users.ts`.
- Para reimportar dados do Lovable no RH, copiar `dados-lovable/` de volta do arquivo.

## Sessão – 15/11/2026 – Quadro Geral publicado (junto com o Meta de Vendas)
- Commit `a5af49f`; 0026 aplicada no banco de produção (POP ativo com url, sistema `precificacao`, bucket privado `portal-arquivos` e políticas).
- Merge no `main` (`6fc487a`): Portal no ar com login (mesmo login do ecossistema) e quadros por `meus_sistemas()`; novo quadro **Meta de Vendas** (https://metas-grupotb.vercel.app).
- Falta: enviar os arquivos do POP e da Precificação pelo Portal (admin) e liberar o POP para a equipe.

## Sessão – 16/11/2026 – POP e Precificação com conteúdo, abrindo direto
- **Problema relatado:** Treinamento e Precificação abriam vazios; a Precificação tinha só um arquivo enviado pelo usuário (`categorias-export-2026-11-05_19-35-00.csv`, que é planilha: só baixa, não abre tela).
- **Causa:** os arquivos preparados em `PORTAL/para-enviar` nunca tinham subido ao bucket; e o quadro abria uma LISTA de arquivos, não o conteúdo.
- **Feito:** enviados pelo Supabase CLI (`storage cp --remote`) os 4 do POP e os 8 da Precificação para `portal-arquivos/pop/` e `portal-arquivos/precificacao/` (HTML como text/html). `Arquivos.tsx`: ao entrar, abre o primeiro HTML da pasta (POP → "POPs e fluxos - Operador de Caixa"; Precificação → "2 - Relatorio de precificacao"); botões "Outros arquivos" e "Portal". Publicado (`main` e860076).
- Para trocar o conteúdo principal no futuro: o primeiro HTML em ordem de nome é o que abre.

## Sessão – 24/11/2026 – Precificação ganhou pasta no ecossistema
- Programa copiado de `C:\Users\THIAGO\cerebro-precificacao-ia` para `ECO-SISTEMA-TB\PRECIFICACAO` (fora do Git, pelo `.gitignore` da pasta). O caminho antigo citado acima fica como registro.
- O quadro do Portal não mudou (só resultados). Decisão pendente: virar sistema completo ou não. Ver `PRECIFICACAO/HISTORICO_PRECIFICACAO.md`.

## Sessão – 02/12/2026 – Treinamentos com POP: um cartão por treinamento
- Pedido do Thiago: tudo de cada treinamento (POP, workbook, PDF, vídeo, termo) junto no Portal, separado por treinamento.
- `src/pages/Arquivos.tsx`: subpastas do bucket viram **cartões** na raiz do quadro; dentro de cada pasta aparece a LISTA dos arquivos para escolher (nada abre sozinho, pedido do Thiago); Precificação, sem subpastas, continua abrindo direto; botão "← Todos"; **vídeo mp4/webm toca no Portal** (URL assinada de 3 h, botão "Assistir"); admin: "+ Enviar arquivos nesta pasta" e "+ Nova pasta". A política do bucket olha só a 1ª parte do caminho (`pop`), então nenhuma migration foi preciso. Descrição do quadro em `quadros.tsx`. Build OK.
- Enviados ao bucket (`storage cp --experimental --remote=blqgmueqsqqpflorusrm --yes`, CLI 3.0.0): `pop/Operador de Caixa/` (POPs, workbook HTML e PDF, POP original e **vídeo da aula comprimido para 720p, 45 MB**), `pop/Fiscal de Caixa/` (POPs, workbook HTML e PDF), `pop/Etiqueta na Impressora/` (POPs, workbook HTML e PDF) e `pop/Deposito Salvados LP/` (POPs, termo de ciência e comunicado das Regras Inegociáveis). Cópias locais em `PORTAL/para-enviar/pop/<treinamento>/`.
- Os 4 arquivos antigos do Operador continuam na raiz de `pop/` até a tela nova ser publicada (a tela atual só enxerga a raiz). Depois de publicar: apagar esses 4 da raiz.
- Atualizar um treinamento: gerar de novo na pasta do POP, copiar para `para-enviar/pop/<treinamento>/` com o mesmo nome e enviar (substitui).
- **Publicado em 02/12/2026:** commit `2799752` direto no `main` (feito num worktree temporário a partir do origin/main, sem misturar com a branch feat/meta-vendas); a Vercel publicou sozinha pelo GitHub (portal-grupotb, Ready). Não testado logado antes da publicação (o Thiago pediu para publicar direto).
- Os 4 arquivos antigos do Operador na raiz de `pop/` foram apagados com autorização do Thiago (`storage rm`); as cópias ficam em `pop/Operador de Caixa/`. A raiz de `pop/` agora só tem as 4 pastas.

### 02/12/2026 (continuação) – Voltar um nível por vez
- O treinamento e o arquivo abertos passaram a ficar no endereço (`/pop?t=<pasta>&a=<arquivo>`). O "←" do topo e o voltar do navegador/celular sobem um nível: arquivo → lista do treinamento → cartões → quadros (`navegacao.ts`: `irPara`, `enderecoDoQuadro`, `voltarUmNivel`, `useBusca`). Commit 36d9e4c no main, publicado na Vercel.
- PDF das Regras Inegociáveis (Depósito Salvados LP) trocado pela versão no desenho do termo. Para trocar um arquivo: `storage rm` e depois `storage cp` (o cp não sobrescreve).
