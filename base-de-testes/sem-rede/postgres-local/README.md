# Provas de `restaurante.pedido_sem_rede` num Postgres local

Não precisam da base de testes nem da do BOSS: um esquema mínimo com só as colunas que a função usa.

```
initdb -D /tmp/pg && pg_ctl -D /tmp/pg -o "-p 5499 -k /tmp" start
P="psql -h /tmp -p 5499 -U postgres -v ON_ERROR_STOP=1"
$P -f 01_esquema_minimo.sql
sed -n 50,57p <appbossao>/supabase/migrations/20270424090000_restaurante_sem_rede.sql | $P   # _envio_json
# a função pedido_sem_rede, tal como está na migração mais recente do appbossao (20270613090000)
$P -f 02_provas_pedido_sem_rede.sql
```

24/12/2026: 9 de 9 (ao vivo entra como enviado; repetido; tarde entra como servido; mesa reaberta por outros clientes fica numa venda à parte e o segundo envio segue-a; mesa aberta antes junta-se; pedido fechado vai para pedido novo; relógio adiantado; tudo inválido é recusado).
