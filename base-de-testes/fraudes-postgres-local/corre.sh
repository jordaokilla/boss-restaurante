#!/bin/sh
# Corre as provas num Postgres local (porta 5498, socket /tmp/pgf). Uso: sh corre.sh <pasta do appbossao>
set -e
A=${1:-../../../appbossao}
P="psql -h /tmp/pgf -p 5498 -U postgres -q -v ON_ERROR_STOP=1"
$P -c "drop database if exists f" -c "create database f"
$P -d f -f 01_esquema_minimo.sql
PGOPTIONS="-c check_function_bodies=off -c client_min_messages=warning" $P -d f -f $A/supabase/migrations/20270670090000_restaurante_cortar_fraudes.sql
# Segunda vez, agora com os corpos das funções conferidos: a migração pode correr duas vezes.
PGOPTIONS="-c client_min_messages=warning" $P -d f -f $A/supabase/migrations/20270670090000_restaurante_cortar_fraudes.sql
for m in 20270670100000_restaurante_conferir_sem_rede_e_avisar_dono.sql 20270775090000_restaurante_fecho_quiosque_sem_pagar.sql; do
  PGOPTIONS="-c client_min_messages=warning" $P -d f -f $A/supabase/migrations/$m
  PGOPTIONS="-c client_min_messages=warning" $P -d f -f $A/supabase/migrations/$m
done
$P -d f -f 02_provas.sql 2>&1 | grep -E "ok:|FALHOU|ERROR|passaram"
