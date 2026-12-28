# Provas da nota do empregado num Postgres local

O empregado junta ou corrige a nota de um artigo enquanto está «por confirmar» (pedido do cliente) ou «por enviar»
(migração `20270710090000_restaurante_nota_do_empregado.sql` do appbossao). Não precisam de nenhuma base do BOSS.

```
initdb -D /tmp/pg && pg_ctl -D /tmp/pg -o "-p 5499 -k /tmp" start
P="psql -h /tmp -p 5499 -U postgres -v ON_ERROR_STOP=1"
$P -f 01_esquema_minimo.sql
$P -f <appbossao>/supabase/migrations/20270710090000_restaurante_nota_do_empregado.sql
$P -f 02_provas_nota.sql
```
