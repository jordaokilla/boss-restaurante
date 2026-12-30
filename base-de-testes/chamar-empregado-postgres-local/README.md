# Provas de «Chamar empregado» num Postgres local

A cozinha, o bar e a caixa chamam o empregado de sala (migração `20270735090000_restaurante_chamar_empregado.sql` do
appbossao). Não precisam de nenhuma base do BOSS.

```
initdb -D /tmp/pg && pg_ctl -D /tmp/pg -o "-p 5499 -k /tmp" start
P="psql -h /tmp -p 5499 -U postgres -v ON_ERROR_STOP=1"
$P -f 01_esquema_minimo.sql
$P -f <appbossao>/supabase/migrations/20270735090000_restaurante_chamar_empregado.sql
$P -f 02_provas_chamar.sql
```

28/12/2026: 12 de 12 (vai para quem abriu o balcão; tocar logo outra vez não repete; passados 20 s volta a tocar;
mesa de quem já saiu vai para toda a sala; a cozinha não chama como bar; a caixa chama, empregado sem caixa não; a sala
vê para quem é; «Vou já» e quem vai; chamar outra vez depois de atendida; cancelar só da própria estação; limite de
toques; ninguém lê a tabela directamente). A migração aplica-se duas vezes sem erro.

No navegador: `base-de-testes/provas_chamar_ecra.mjs` (58 de 58, base simulada).
