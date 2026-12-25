#!/bin/sh
# Volta a criar o esquema mínimo, aplica a migração do appbossao e corre as provas. Uso: ./repor.sh <appbossao>
P="psql -h /tmp -p 5499 -U postgres -q -v ON_ERROR_STOP=1"
$P -c "drop schema if exists restaurante cascade; drop schema if exists auth cascade; drop schema if exists extensions cascade;" >/dev/null 2>&1
$P -c "drop schema public cascade; create schema public;" >/dev/null 2>&1
$P -f "$(dirname "$0")/01_esquema.sql" >/dev/null && $P -f "$1/supabase/migrations/20270615090000_restaurante_contingencia.sql" >/dev/null && $P -f "$(dirname "$0")/02_provas.sql" 2>&1 | grep -v NOTICE
