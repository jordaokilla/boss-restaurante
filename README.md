# BOSS Restaurante

Aplicação do restaurante para clientes do BOSS: sala e mesas, pedidos, ecrãs da cozinha e do bar, venda ao balcão, menu digital por QR e conta fechada com Factura-Recibo certificada emitida pelo BOSS.

## Como está montada

| Parte | Onde | O que faz |
| --- | --- | --- |
| Aplicação | este repositório (Next.js, projecto Vercel `boss-restaurante`, em `rest.boss.ao`) | Ecrãs da equipa e menu do cliente |
| Base de dados | esquema `restaurante` no projecto Supabase do BOSS; a migração vive no repositório `appbossao` (`supabase/migrations/20261230090000_restaurante.sql`) | Tabelas, regras de acesso e funções |
| Login | o do BOSS (mesma conta, mesma palavra-passe, mesmo segundo factor) | A equipa entra com a conta BOSS; o cliente do restaurante nunca entra |

Regras que o código segue:

- A aplicação só fala com a base pelas funções do esquema `restaurante` (`lib/api.ts`). Não escreve em tabelas do BOSS.
- O restaurante toca no BOSS por seis guichés, todos dentro dessas funções: ler produtos, ler clientes, criar um cliente só com nome e NIF no fecho da conta (`cliente_novo`: se a empresa já tiver esse NIF, usa esse cliente e não cria outro), ler quem é a empresa e a equipa, emitir a Factura-Recibo (o mesmo caminho da Venda rápida) e ler os dados do talão dessa factura.
- O público (menu por QR) só usa as funções `publico_*`, com o código da mesa. Não lê tabelas.
- O QR da mesa é fixo, por isso não chega para pedir: cada abertura de mesa tem um código de 4 algarismos (`pedidos.codigo_visita`), que o empregado vê no ecrã da mesa e diz ao cliente. O cliente escreve-o uma vez (`publico_entrar`) e o telemóvel guarda a chave dessa visita (`chave_visita`), que segue em `publico_estado`, `publico_pedir` e `publico_chamar`. Sem a chave, o QR só mostra o menu e diz que a mesa está aberta. Oito códigos errados em dez minutos fecham a entrada nessa mesa até a janela acabar; quem já entrou continua. Dez errados na mesma visita fecham a entrada até o empregado mudar o código. O ecrã da mesa mostra quantos telemóveis entraram (`telemoveis`) e tem «Mudar o código» (`codigo_novo`): código e chave novos, todos os telemóveis saem e só entra quem receber o código novo. Quem lê o QR de uma mesa ocupada sem o código vê «Esta mesa está ocupada» e o menu, nunca o que a mesa pediu. O restaurante pode dispensar o código em Gestão › Definições (`definicoes.codigo_visita`).
- Preços, IVA e totais calculam-se na base, nunca no navegador.
- Um artigo pronto fica no ecrã da cozinha ou do bar até ser servido (antes saía ao fim de 30 minutos); passados 30 minutos fica a vermelho, «À espera do empregado há…». A base guarda quem marcou «Pronto» e «Servido» (`pronto_por`, `servido_por`), e o ecrã da mesa mostra-o ao tocar no artigo. Uma conta aberta há mais de 12 horas aparece na sala como esquecida («Aberta desde 19/12»), com aviso no topo e na mesa.
- A conta de uma **mesa** só fecha (inteira, dividida, separada ou no quarto) depois de tudo o que se paga estar servido (`_exige_entregue`; `por_entregar` no resumo). O empregado marca como servido o que já foi à mesa, também sem ecrã da cozinha, ou anula o que o cliente já não quer (o empregado anula o que a estação ainda não começou; o resto, o gerente). Ao **balcão** paga-se primeiro e a estação entrega depois, como sempre.
- O fecho envia a versão da conta que a pessoa viu (`p_versao`) e uma tentativa (`p_chave`) que se repete igual depois de uma falha de rede, para uma resposta perdida não emitir duas facturas.
- Um pedido pode ter várias Facturas-Recibo (`restaurante.pedido_facturas`): nas facturas separadas, `facturar_parte` emite a de cada pessoa e `pedido_linhas.facturada` guarda o que já foi pago; o pedido fecha quando não sobra nada. O total da parte de cada pessoa calcula-se na base (`conta` com `p_linhas`).
- A conta dividida é uma só Factura-Recibo com várias partes de pagamento (`restaurante.pedido_pagamentos`). As contas da divisão fazem-se em cêntimos (`lib/partes.ts`) e a base confere que as partes somam o total.
- A entrada segue as regras do BOSS (`lib/segundoFactor.ts`, espelho de `src/lib/mfa.ts` e do `MfaGate` do appbossao): email ou nome de utilizador, código da aplicação autenticadora ou por SMS para quem tem segundo factor, dispositivo de confiança durante 7 dias. Falha fechada. As funções do BOSS (SMS, envio à AGT) só aceitam pedidos de domínios `*.boss.ao`, por isso a produção vive em `rest.boss.ao`.
- Depois de fechar a conta, a aplicação pede o envio do documento à AGT em segundo plano (`agt-submit-document`), como a Venda rápida; se falhar, a tarefa de reenvio do BOSS repete.
- Os QR das mesas levam sempre o endereço de produção (`ENDERECO_PUBLICO`), porque ficam impressos.
- O talão usa o gerador do BOSS, copiado para `lib/boss/` sem alterações (ver `lib/boss/LEIAME.md`).
- Estabelecimentos (várias casas na mesma empresa, o mesmo NIF; migrações `20270116090000_restaurante_por_estabelecimento.sql` e `20270117090000_restaurante_equipa_por_estabelecimento.sql` do `appbossao`): uma empresa com estabelecimentos no BOSS pode ter um restaurante em cada um. As definições, as salas, as mesas, os pedidos e as contas ficam presos à casa (`establishment_id`; vazio = o restaurante da empresa, o de sempre); o menu, as estações e os papéis da equipa são da empresa, e cada casa só esconde um artigo ou dá-o por esgotado para si (`restaurante.menu_itens_casa`). Todas as funções e políticas trabalham «na casa em que a pessoa está» (`restaurante._casa`). É quem gere a empresa que põe cada pessoa no seu estabelecimento, **no BOSS** (Configurações › Estabelecimentos), e o restaurante só assume: o funcionário entra directamente no restaurante da casa em que foi posto e nunca escolhe; só escolhe quem gere a empresa (trabalha em todas) e quem foi posto em mais de uma (só entre as suas, `lib/casas.ts`, `components/EscolherCasa.tsx`); quem ainda não foi posto em nenhuma não entra («Ainda não está em nenhum estabelecimento»). A aplicação nunca escreve na equipa dos estabelecimentos: em Gestão › Equipa só mostra a casa de cada pessoa. A Factura-Recibo leva a casa do pedido e o talão imprime o nome, a morada e o telefone do estabelecimento, com o NIF da empresa. Numa empresa sem estabelecimentos nada disto aparece.
- A demonstração dos comerciais é uma empresa normal do BOSS registada em `restaurante.demo` (nunca `companies.is_demo`, que é só da demonstração do BOSS), com uma conta por papel em `restaurante.demo_contas`. A base repõe-a sozinha de 30 em 30 minutos quando ninguém está a mexer (`_demo_manter`): senha, mesas, menu, equipa, vendas do dia e mesas em curso. A aplicação só mostra a faixa «Demonstração» e o botão «Repor agora» (`eu.demonstracao`, `demo_repor`).

## Ecrãs

- `/entrar`, `/configurar` (primeira ligação do restaurante, só o dono ou gestor).
- `/sala`: mesas por sala, venda ao balcão. `/mesa?p=…`: o pedido. `/conta?p=…`: fechar a conta e imprimir o talão. Três maneiras de pagar: uma pessoa paga tudo; dividir a conta (uma só factura, várias partes de pagamento); facturas separadas (cada pessoa paga os artigos que escolher e leva a sua factura, com o seu NIF se quiser; a mesa fica aberta até não sobrar nada).
- `/estacao?id=…`: fila da cozinha ou do bar, ao vivo.
- `/gestao`: mesas e QR, menu, equipa, aparelhos, definições e fecho do dia. `/gestao/qr`: folha de QR para imprimir.
- `/pin`: «O meu PIN» (criar, mudar ou apagar o PIN de 4 algarismos).
- `/m?c=…`: menu do cliente (sem login): ver o menu e, depois de escrever o código da mesa, pedir, chamar o empregado, pedir a conta.

## Entrada com PIN

Num tablet ou telemóvel que fica na casa, a equipa entra a tocar no nome e a escrever um PIN de 4 algarismos.

- **Activar o aparelho**: o gerente entra com o email e a palavra-passe, vai a Gestão › Aparelhos e toca em «Activar a entrada por PIN neste aparelho» (`restaurante.terminal_registar`). O segredo do aparelho fica só no `localStorage` dele (`boss-restaurante-terminal`); a base guarda apenas o seu resumo.
- **Entrar**: `/entrar` mostra a equipa da casa que tem PIN (função `restaurante-pin`, acção `nomes`) e o teclado. Com o PIN certo a função devolve um bilhete de acesso de 1 hora, sem bilhete de renovação, que fica no `sessionStorage` (`boss-restaurante-pin`). A aplicação renova-o 8 minutos antes do fim (acção `renovar`) até ao fim do turno.
- **Trocar**: com o PIN, o botão «Trocar» termina a sessão no servidor (`pin_sessao_terminar`) e volta à equipa; o aparelho continua activado. A pessoa sai sozinha ao fim dos minutos sem uso definidos para o aparelho e, se o gerente escolheu, depois de cada pedido. Quem entra com a palavra-passe sai só deste aparelho (`signOut({ scope: "local" })`).
- **Limites**: com o PIN só se trabalha no restaurante e só na casa do aparelho. A base recusa o resto (`restaurante._pin_pre_request`), e o ecrã esconde mudar de casa, o atalho para o BOSS, «O meu PIN» e a gestão. A gestão dos aparelhos e do PIN de outras pessoas pede sempre a palavra-passe.
- **Erros**: ao 5.º PIN errado seguido a entrada da pessoa fica bloqueada (5, 15, 45 minutos…). O gerente vê quem está bloqueado em Gestão › Equipa e desbloqueia (até 3 vezes por dia). A função responde sempre com a mesma frase genérica; o «faltam N tentativas» do ecrã é uma conta deste aparelho.
- **Origem**: a função só aceita pedidos de `https://rest.boss.ao` (e das origens em `EXTRA_ALLOWED_ORIGINS`). Em `localhost` e nas antevisões da Vercel a entrada com PIN responde «Origem não autorizada», a não ser que essas origens se juntem na base de testes.

## Desenvolvimento

```bash
npm install
npm run dev
```

Por omissão a aplicação liga-se à **base de testes** (`lib/config.ts`) e mostra uma faixa a avisar. Em produção (Vercel, ambiente Production) `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` apontam para o projecto do BOSS, que tem o esquema `restaurante` exposto na API. A lista de esquemas expostos vive na base, no papel `authenticator` (`pgrst.db_schemas`), e manda sobre a de Settings › API do Supabase.

Verificações antes de enviar:

```bash
npx tsc --noEmit
npx eslint .
npx next build
```

## Base de testes

`base-de-testes/` prepara uma base separada, nunca a do BOSS:

1. `01_nucleo_boss_minimo.sql`: réplica mínima das tabelas e funções do BOSS de que o restaurante depende.
2. As migrações do restaurante e dos módulos (do repositório `appbossao`), pela ordem das datas; `01b_estabelecimentos_minimo.sql` (réplica mínima dos estabelecimentos do BOSS) corre antes das duas do restaurante por estabelecimento.
3. `02_dados_de_teste.sql`: duas empresas, utilizadores e produtos de exemplo.
4. `provas.mjs`: as provas pela API, com logins reais (papéis, isolamento entre empresas, pedidos do cliente, código da visita, factura, talão, conta dividida, facturas separadas, balcão, fecho do dia e um restaurante por estabelecimento).

```bash
URL=https://<projecto>.supabase.co CHAVE=<chave publicável> SENHA=<senha de teste> node base-de-testes/provas.mjs
```

`provas_mesa_e_conta.mjs`: a mesa ocupada e o QR (estranhos, vários telemóveis da mesma mesa, mudar o código, tentativas erradas) e o fecho com artigos por entregar (inteira, dividida, separada, anular, balcão), com o restaurante da Kianda já ligado.

`provas_pin.mjs`: as provas da entrada com PIN (O meu PIN, activar um aparelho, equipa, PIN errado e certo, o que o bilhete do PIN pode e não pode, trocar, bloqueio e desbloqueio, desligar o aparelho), com as contas da empresa «Muxima PIN (teste)». Muda os PIN destas contas. `pin_regras.test.mjs`: as regras do ecrã do PIN, sem rede.

```bash
URL=https://<projecto>.supabase.co CHAVE=<chave publicável> SENHA=<senha das contas Muxima> node base-de-testes/provas_pin.mjs
node --test base-de-testes/pin_regras.test.mjs
```

`provas_caixa.mjs`: a caixa pela API (abrir, saídas, fechar às cegas, histórico, uma caixa por estabelecimento), depois de `provas.mjs`. `provas_caixa_ecra.mjs`: o que cada papel vê do resultado de um fecho, no navegador e com a base simulada (não toca em nenhuma base).

```bash
npx next build && npx next start -p 3100
node base-de-testes/provas_caixa_ecra.mjs /tmp/capturas-caixa
```

`03_repor.sql` limpa o restaurante e as facturas para repetir as provas do princípio.

A réplica não tem os gatilhos reais do BOSS (numeração, hash, stock, AGT). Esses só se confirmam com a migração aplicada num ambiente com o BOSS completo.

## Aplicação instalável (PWA) e Progressier

A aplicação instala-se no telemóvel e no computador («Adicionar ao ecrã principal» / «Instalar»): manifesto em
`public/manifest.webmanifest`, ícones `public/icone-*.png`, service worker em `/progressier.js`
(`app/progressier.js/route.ts`, registado por `components/ServiceWorker.tsx`). A aplicação abre sem rede (ver «Sem internet» abaixo);
só sem cópia da página mostra `public/offline.html`.

Para ligar o Progressier (notificações push): criar a aplicação no painel do Progressier com o domínio rest.boss.ao,
pôr o código dela na variável `NEXT_PUBLIC_PROGRESSIER_ID` da Vercel (produção) e publicar de novo. A aplicação passa
a usar o manifesto e o script do Progressier (só pode haver um manifesto) e o `/progressier.js` importa o service worker
dele. Antes, confirmar que os endereços em `lib/config.ts` (`PROGRESSIER`) são os do código que o painel dá.

## Sem internet

Quando a internet cai, a sala e a mesa continuam a trabalhar no aparelho (peça comum `lib/sem-rede/`, copiada do
BOSS Hotel tal como está; a ligação ao restaurante vive em `lib/semRede.ts`):

- A sala, o menu e cada pedido visto ficam em cópia no aparelho (IndexedDB), por restaurante (empresa e casa).
- O empregado abre a mesa ou a venda ao balcão **neste aparelho**, junta os artigos e envia: o aparelho imprime o
  talão da cozinha e do bar (`lib/imprimirPedido.ts`, «não é factura») e guarda o envio numa fila, com um número único.
  Cada mesa fica num só aparelho durante a falha; se dois aparelhos abrirem a mesma, a base junta os artigos e avisa.
- O ecrã da cozinha não recebe nada durante a falha: a cozinha trabalha com o papel. Os artigos enviados sem internet
  entram na base como «servido», para não aparecerem outra vez no ecrã da cozinha.
- **Sem internet não se fecham contas nem se emitem facturas** (as regras da AGT para facturar em contingência ainda
  não estão confirmadas). A venda ao balcão fica em «Balcão» na sala e a factura emite-se quando a ligação voltar.
- Quando a ligação volta, a fila envia tudo por ordem para `restaurante.pedido_sem_rede` (migração
  `20270424090000_restaurante_sem_rede.sql` do appbossao), que nunca faz o mesmo envio duas vezes. A faixa mostra o que
  chegou e o que precisa de atenção (mesa junta noutro aparelho, preço mudado, artigo que saiu do menu).
- Entrada com PIN sem internet (`lib/pinSemRede.ts`): o aparelho guarda a equipa a cada leitura com internet e, em cada
  entrada com internet, uma chave do PIN da pessoa (PBKDF2-SHA-256 com sal e o segredo do terminal; o PIN nunca fica
  guardado). Sem internet entra quem já entrou neste aparelho com internet nos últimos 3 dias; 5 PIN errados bloqueiam
  essa pessoa no aparelho (5, 15, 60 minutos). A sessão sem internet não vai ao servidor; quando a ligação volta,
  confirma-se sozinha com o PIN que ficou só na memória do separador (se a página recarregou, volta à equipa a pedir o
  PIN). Um bilhete que expira sem internet passa a sessão sem internet, até ao fim do turno (12 horas).

Provas no navegador, com a base simulada (não toca em nenhuma base):

```bash
npx next build && npx next start -p 3100
node base-de-testes/sem-rede/provas_navegador.mjs /tmp/capturas
node base-de-testes/sem-rede/provas_pin_sem_rede.mjs /tmp/capturas-pin
node --test base-de-testes/pin_sem_rede.test.mjs
```
