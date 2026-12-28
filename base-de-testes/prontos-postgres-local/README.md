# Provas dos artigos prontos num Postgres local

Os artigos prontos ficam na cozinha e no bar até serem servidos, e fica registado quem marcou «Pronto» e «Servido»
(migração `20270662090000_restaurante_prontos_ate_servir.sql` do appbossao). Não precisam de nenhuma base do BOSS.

```
initdb -D /tmp/pg && pg_ctl -D /tmp/pg -o "-p 5499 -k /tmp" start
P="psql -h /tmp -p 5499 -U postgres -v ON_ERROR_STOP=1"
$P -f 01_esquema_minimo.sql
$P -f <appbossao>/supabase/migrations/20270662090000_restaurante_prontos_ate_servir.sql
$P -f 02_provas_prontos.sql
```

27/12/2026: 8 de 8 (pronto há 8 dias continua na cozinha; pedido pago sai 6 horas depois do envio; quem marcou pronto;
nomes no ecrã da mesa; quem marcou servido; servido sai da estação; recuar limpa quem marcou; a sala conta o que falta
entregar dos pedidos pagos).
