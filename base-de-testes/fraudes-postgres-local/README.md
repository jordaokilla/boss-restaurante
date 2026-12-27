# Provas de «cortar fraudes» num Postgres local

Provam a migração `20270670090000_restaurante_cortar_fraudes.sql` do appbossao sem tocar em nenhuma base: um esquema
mínimo (`01_esquema_minimo.sql`, com as funções da produção que a migração usa) e as provas (`02_provas.sql`).

```
initdb -D /tmp/pgf/data -U postgres && pg_ctl -D /tmp/pgf/data -o "-p 5498 -k /tmp/pgf" start
sh corre.sh <pasta do appbossao>
```

27/12/2026: todas passam (empregado não anula o que foi enviado; pede ao gerente; aviso ao gerente; aprovar e recusar;
quem pediu e quem aprovou; tirar e reduzir antes de enviar ficam registados; depois da consulta impressa só o gerente
tira, reduz ou cancela a mesa, e fica no fecho; pedido pendente resolvido quando o gerente anula; conta paga entretanto;
apagar um pedido inteiro). A migração corre duas vezes sem erro.

As capturas dos ecrãs: `node base-de-testes/fraudes/capturas.mjs <pasta>` com a aplicação em `npx next start -p 3100`.
