-- Esquema mínimo para provar a migração 20270670090000_restaurante_cortar_fraudes.sql num Postgres local.
set check_function_bodies = off;
-- Só as colunas e as funções que as funções novas usam. As funções da produção que a migração não muda vêm
-- copiadas da produção (_pedido_de, _conta, _linhas, _linha_anulada_em) ou simplificadas (stubs).
do $r$ begin create role authenticated; create role anon; create role service_role; exception when duplicate_object then null; end $r$;
create schema auth; create schema restaurante;
create extension if not exists pgcrypto;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true),'')::uuid $$;
create table public.companies (id uuid primary key);
create table public.establishments (id uuid primary key);
create table public.profiles (id uuid primary key, full_name text);
create table restaurante.mesas (id uuid primary key default gen_random_uuid(), company_id uuid, establishment_id uuid, nome text, activa boolean default true);
create table restaurante.definicoes (company_id uuid, establishment_id uuid, codigo_visita boolean default false);
create table restaurante.pedidos (id uuid primary key default gen_random_uuid(), company_id uuid, numero bigint, tipo text default 'mesa',
  mesa_id uuid, mesa_nome text, pessoas int, estado text default 'aberto', chamada_em timestamptz, conta_pedida_em timestamptz,
  aberto_por uuid, aberto_em timestamptz default now(), fechado_por uuid, fechado_em timestamptz, total numeric,
  codigo_visita text, chave_visita text, establishment_id uuid, codigo_erros int default 0);
create table restaurante.pedido_linhas (id uuid primary key default gen_random_uuid(), company_id uuid,
  pedido_id uuid references restaurante.pedidos(id) on delete cascade, product_id uuid, nome text, preco_unitario numeric,
  taxa_iva numeric default 0, codigo_isencao text, quantidade numeric check (quantidade > 0), nota text, estacao_id uuid,
  estado text default 'por_enviar', origem text default 'equipa', lote uuid, criado_por uuid, criado_em timestamptz default now(),
  enviado_em timestamptz, iniciado_em timestamptz, pronto_em timestamptz, servido_em timestamptz, anulado_por uuid,
  anulado_motivo text, facturada numeric default 0, establishment_id uuid, anulado_em timestamptz, anulado_antes text, anulada_de uuid);
create table restaurante.avisos (id uuid primary key default gen_random_uuid(), company_id uuid, establishment_id uuid,
  pedido_id uuid references restaurante.pedidos(id) on delete cascade, tipo text check (tipo in ('chamou','conta','pedido_cliente','pronto')),
  criado_em timestamptz default now(), tentativas int default 0, enviado_em timestamptz, enviados int, erro text);
create table restaurante.pedido_facturas (id uuid primary key default gen_random_uuid(), pedido_id uuid, total numeric);
create table restaurante.visita_telemoveis (pedido_id uuid);
create table restaurante.reservas (id uuid, pedido_id uuid, estado text, mesa_id uuid, mesa_antes uuid, quando timestamptz, duracao int, mudado_por uuid, mudado_em timestamptz);

create function restaurante._papel() returns text language sql stable as $$ select current_setting('teste.papel', true) $$;
create function restaurante._casa() returns uuid language sql stable as $$ select null::uuid $$;
create function restaurante._exige(variadic p text[]) returns uuid language plpgsql stable as $$
begin
  if not (restaurante._papel() = any (p)) then raise exception 'Sem permissão para esta operação.' using errcode = 'insufficient_privilege'; end if;
  return '00000000-0000-0000-0000-0000000000c1'::uuid;
end $$;
create function restaurante._iva(p_base numeric, p_taxa numeric) returns numeric language sql immutable as $$ select round(p_base * coalesce(p_taxa,0) / 100, 2) $$;
create function restaurante._preco_final(p numeric, iva numeric) returns numeric language sql immutable as $$ select p + restaurante._iva(p, iva) $$;
create function restaurante._facturas(uuid) returns jsonb language sql as $$ select '[]'::jsonb $$;
create function restaurante._pagamentos(uuid) returns jsonb language sql as $$ select '[]'::jsonb $$;
create function restaurante._aviso_novo(p_pedido uuid, p_tipo text) returns void language sql as $$
  insert into restaurante.avisos (company_id, pedido_id, tipo) select company_id, id, p_tipo from restaurante.pedidos where id = p_pedido $$;
create function restaurante._aviso_mensagem(a restaurante.avisos) returns jsonb language sql as $$ select jsonb_build_object('titulo', 'antigo:' || a.tipo) $$;
create function restaurante._aviso_casa_nome(uuid, uuid) returns text language sql as $$ select null::text $$;
create function restaurante._aviso_gerentes(uuid, uuid) returns uuid[] language sql as $$ select array['00000000-0000-0000-0000-00000000000a'::uuid] $$;
create function restaurante._aviso_destinatarios(uuid, uuid) returns uuid[] language sql as $$ select array['00000000-0000-0000-0000-00000000000e'::uuid, '00000000-0000-0000-0000-00000000000a'::uuid] $$;
create function restaurante.avisos_reclamar(p_limite integer default 20) returns jsonb language sql as $$ select '[]'::jsonb $$;
create function restaurante._reserva_choque(uuid, timestamptz, int, uuid) returns restaurante.reservas language sql as $$ select null::restaurante.reservas $$;
create function restaurante._fecho(p_emp uuid, p_casa uuid, p_dia date) returns jsonb language sql as $$
  select jsonb_build_object('inicio', p_dia::timestamptz, 'fim', (p_dia + 1)::timestamptz, 'anulacoes_lista', restaurante._anulacoes(p_emp, p_casa, p_dia::timestamptz, (p_dia + 1)::timestamptz)) $$;
create function restaurante._anulacoes(uuid, uuid, timestamptz, timestamptz) returns jsonb language sql as $$ select '[]'::jsonb $$;
create function restaurante._resumo(p restaurante.pedidos) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function restaurante.pedido(p_pedido uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function restaurante.anular_linha(p_linha uuid, p_motivo text, p_quantidade numeric) returns void language sql as $$ select $$;
create function restaurante.alterar_linha(p_linha uuid, p_quantidade numeric, p_nota text default null) returns void language sql as $$ select $$;
create function restaurante.cancelar_pedido(p_pedido uuid) returns void language sql as $$ select $$;

-- Copiadas da produção (27/12/2026).
create function restaurante._pedido_de(p_pedido uuid, p_emp uuid, p_em_curso boolean default true)
returns restaurante.pedidos language plpgsql security definer set search_path = '' as $$
declare v restaurante.pedidos;
begin
  select * into v from restaurante.pedidos where id = p_pedido and company_id = p_emp and establishment_id is not distinct from restaurante._casa() for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if p_em_curso and v.estado not in ('aberto', 'conta_pedida') then raise exception 'Este pedido já está fechado.'; end if;
  return v;
end $$;
create function restaurante._conta(p_pedido uuid)
returns table(product_id uuid, nome text, preco_unitario numeric, taxa_iva numeric, codigo_isencao text, quantidade numeric, subtotal numeric, iva numeric, total numeric)
language sql stable security definer set search_path = '' as $$
  select g.product_id, g.nome, g.preco_unitario, g.taxa_iva, g.codigo_isencao, g.quantidade,
         g.sub, restaurante._iva(g.sub, g.taxa_iva), g.sub + restaurante._iva(g.sub, g.taxa_iva)
  from (select l.product_id, l.nome, l.preco_unitario, l.taxa_iva, l.codigo_isencao, sum(l.quantidade - l.facturada) as quantidade,
           round(sum(l.quantidade - l.facturada) * l.preco_unitario, 2) as sub, min(l.criado_em) as primeiro
    from restaurante.pedido_linhas l
    where l.pedido_id = p_pedido and l.estado not in ('anulado', 'por_confirmar') and l.quantidade > l.facturada
    group by l.product_id, l.nome, l.preco_unitario, l.taxa_iva, l.codigo_isencao) g order by g.primeiro;
$$;
create function restaurante._total(p_pedido uuid) returns numeric language sql stable as $$ select coalesce(sum(total), 0) from restaurante._conta(p_pedido) $$;
create function restaurante._linhas(p_pedido uuid) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'nome', l.nome, 'estado', l.estado, 'quantidade', l.quantidade) order by l.criado_em, l.id), '[]'::jsonb)
  from restaurante.pedido_linhas l where l.pedido_id = p_pedido $$;
create function restaurante._linha_anulada_em() returns trigger language plpgsql as $$
begin
  if new.estado = 'anulado' and new.anulado_em is null and (tg_op = 'INSERT' or old.estado is distinct from 'anulado') then new.anulado_em := now(); end if;
  return new;
end $$;
create trigger pedido_linhas_anulada_em before insert or update of estado on restaurante.pedido_linhas for each row execute function restaurante._linha_anulada_em();


-- Para a segunda migração (avisos sem internet e aviso ao dono).
create table public.user_roles (user_id uuid, company_id uuid, role text);
create table public.notifications (id uuid primary key default gen_random_uuid(), company_id uuid not null, user_id uuid, type text, title text,
  message text, link text, reference_id uuid, is_read boolean default false, created_at timestamptz default now());
create table restaurante.envios (id uuid primary key default gen_random_uuid(), company_id uuid, establishment_id uuid, user_id uuid,
  pedido_id uuid, feita_em timestamptz, recebido_em timestamptz default now(), estado text, mensagem text);
create function restaurante._dia_servico(uuid, uuid, timestamptz) returns date language sql stable as $$ select current_date $$;
create table restaurante.equipa (company_id uuid, user_id uuid, papel text, activo boolean default true);
create table restaurante.equipa_casa (company_id uuid, establishment_id uuid, user_id uuid, pode_caixa boolean default false);
create function public.is_owner_or_manager(uuid) returns boolean language sql stable as $$ select $1 = '00000000-0000-0000-0000-00000000000d'::uuid $$;
create function public.get_user_company_id(uuid) returns uuid language sql stable as $$ select '00000000-0000-0000-0000-0000000000c1'::uuid $$;
-- Imita a resposta da produção: com p_total diferente de 1000, «aviso»; com p_numero 99, «repetida».
create function restaurante.pagar_contingencia(p_aparelho uuid, p_serie uuid, p_numero integer, p_feita_em timestamptz, p_data date,
    p_local uuid, p_pedido uuid, p_linhas jsonb, p_pagamentos jsonb, p_total numeric, p_hash text, p_cliente_nif text default null,
    p_cliente_nome text default null, p_emitida_por uuid default null) returns jsonb language sql as $$
  select jsonb_build_object('estado', case when p_total <> 1000 then 'aviso' else 'feito' end, 'repetida', p_numero = 99,
    'mensagem', case when p_total <> 1000 then 'A conta no BOSS dava 1000 Kz e a factura emitida sem internet tem ' || p_total || ' Kz.' end,
    'numero', 'FR CONT/' || p_numero, 'total', p_total, 'pedido_id', p_pedido, 'invoice_id', null) $$;

insert into public.companies values ('00000000-0000-0000-0000-0000000000c1');
insert into public.profiles values ('00000000-0000-0000-0000-00000000000e', 'Nsimba Empregado'), ('00000000-0000-0000-0000-00000000000a', 'Gil Gerente');
insert into public.profiles values ('00000000-0000-0000-0000-00000000000d', 'Jordão Dono');
insert into public.user_roles values ('00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-0000000000c1', 'owner');
insert into public.profiles values ('00000000-0000-0000-0000-00000000000c', 'Rosa Caixa');
insert into restaurante.equipa values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000e', 'empregado', true),
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000c', 'empregado', true);
insert into restaurante.equipa_casa values ('00000000-0000-0000-0000-0000000000c1', null, '00000000-0000-0000-0000-00000000000c', true);

-- Quiosque (para a chave «quiosque_sem_pagar» do fecho): só as colunas usadas; função copiada da produção (30/12/2026).
create table restaurante.quiosque_pedidos (
  id uuid primary key default gen_random_uuid(), company_id uuid not null, establishment_id uuid, dia date not null default current_date,
  codigo text not null, modo text not null default 'comer', pagamento text not null, linhas jsonb not null default '[]',
  total numeric(14,2) not null, expira_em timestamptz not null, estado text not null, pedido_id uuid, motivo text,
  impresso_em timestamptz, criado_em timestamptz not null default now());
create or replace function restaurante._quiosque_sem_pagar(p_emp uuid, p_casa uuid, p_ini timestamptz, p_fim timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', q.id, 'codigo', q.codigo, 'hora', q.criado_em, 'total', q.total, 'modo', q.modo, 'dia', q.dia,
           'como', case when q.estado = 'desistido' then 'desistiu' else 'caducou' end,
           'impresso', q.impresso_em is not null,
           'linhas', case when jsonb_typeof(q.linhas) = 'array' then
                      (select jsonb_agg(jsonb_build_object('nome', l ->> 'nome',
                                'quantidade', case when l ->> 'quantidade' ~ '^[0-9]+([.][0-9]+)?$' then (l ->> 'quantidade')::numeric end)
                              order by ord)
                         from jsonb_array_elements(q.linhas) with ordinality as x(l, ord)) end)
         order by q.criado_em desc), '[]'::jsonb)
    from (select * from restaurante.quiosque_pedidos x
           where x.company_id = p_emp and x.establishment_id is not distinct from p_casa
             and x.pagamento = 'balcao' and x.pedido_id is null
             and x.criado_em >= p_ini and x.criado_em < p_fim
             and (x.estado = 'expirado'
                  or (x.estado = 'por_pagar_balcao' and x.expira_em < now())
                  or (x.estado = 'desistido' and coalesce(x.motivo, '') not in ('pago_por_qr', 'qr_por_tratar')))
           order by x.criado_em desc limit 200) q;
$$;
