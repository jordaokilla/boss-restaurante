create role authenticated; 
create schema auth; create schema restaurante;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true),'')::uuid $$;
create table public.companies (id uuid primary key);
create table public.establishments (id uuid primary key);
create table public.profiles (id uuid primary key);
create table public.billing_products (id uuid primary key default gen_random_uuid(), name text, vat_rate numeric, tax_exemption_code text, price numeric, promo_price numeric, promo_until date, is_active boolean default true);
create function public.product_current_price(p numeric, pp numeric, pu date) returns numeric language sql immutable as $$ select case when pp is not null and (pu is null or pu >= current_date) then pp else p end $$;
create table restaurante.mesas (id uuid primary key default gen_random_uuid(), company_id uuid, establishment_id uuid, nome text, activa boolean default true);
create table restaurante.menu_categorias (id uuid primary key default gen_random_uuid(), estacao_id uuid);
create table restaurante.menu_itens (id uuid primary key default gen_random_uuid(), company_id uuid, product_id uuid, categoria_id uuid);
create table restaurante.pedidos (id uuid primary key default gen_random_uuid(), company_id uuid, establishment_id uuid, numero int, tipo text, mesa_id uuid, mesa_nome text, pessoas int, aberto_por uuid, aberto_em timestamptz default now(), estado text default 'aberto');
create table restaurante.pedido_linhas (id uuid primary key default gen_random_uuid(), company_id uuid, pedido_id uuid, product_id uuid, nome text, preco_unitario numeric, taxa_iva numeric, codigo_isencao text, quantidade numeric, nota text, estacao_id uuid, estado text, origem text, lote uuid, criado_por uuid, criado_em timestamptz, enviado_em timestamptz, servido_em timestamptz);
create table restaurante.envios (
  id uuid primary key, company_id uuid not null references public.companies (id), establishment_id uuid, user_id uuid, aparelho uuid,
  accao text not null default 'pedido' check (accao in ('pedido')), pedido_local uuid not null,
  pedido_id uuid references restaurante.pedidos (id) on delete set null, feita_em timestamptz not null,
  recebido_em timestamptz not null default now(), estado text not null check (estado in ('feito', 'aviso', 'recusado')),
  mensagem text, linhas int not null default 0, pedido jsonb);
create sequence restaurante.num;
create function restaurante._exige(variadic text[]) returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000c1'::uuid $$;
create function restaurante._casa() returns uuid language sql as $$ select null::uuid $$;
create function restaurante._novo_numero(uuid) returns int language sql as $$ select nextval('restaurante.num')::int $$;
create function restaurante._preco_final(p numeric, iva numeric) returns numeric language sql as $$ select round(p*(1+iva/100),2) $$;
insert into public.companies values ('00000000-0000-0000-0000-0000000000c1');
insert into public.billing_products (id,name,vat_rate,price) values ('00000000-0000-0000-0000-0000000000b1','Cuca',0,500);
insert into restaurante.menu_categorias (id) values ('00000000-0000-0000-0000-0000000000a1');
insert into restaurante.menu_itens values ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1');
insert into restaurante.mesas (id,company_id,nome) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c1','Mesa 1'),('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000c1','Mesa 2'),('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000c1','Mesa 3'),('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-0000000000c1','Mesa 4');
