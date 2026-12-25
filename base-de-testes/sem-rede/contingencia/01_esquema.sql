-- Esquema mínimo para provar 20270615090000_restaurante_contingencia.sql num Postgres local (sem a base do BOSS).
-- As funções de facturação do BOSS que entram no caminho (numerar, hash, «pendente» da AGT, regime sem IVA) são
-- cópias das de produção (lidas a 25/12/2026); o resto é o mínimo que as funções usam.
create extension if not exists pgcrypto;
create schema if not exists extensions;
create or replace function extensions.digest(bytea, text) returns bytea language sql as $$ select public.digest($1, $2) $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
create schema auth; create schema restaurante;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true),'')::uuid $$;

create table public.companies (id uuid primary key, name text, nif text, address text);
create table public.establishments (id uuid primary key, company_id uuid, code text, name text, address text, phone text);
create table public.billing_settings (company_id uuid, city text, phone text, vat_regime text);
create table public.billing_clients (id uuid primary key default gen_random_uuid(), company_id uuid, name text, nif text, client_type text, is_active boolean default true, created_at timestamptz default now());
create table public.billing_products (id uuid primary key default gen_random_uuid(), company_id uuid, name text, vat_rate numeric, tax_exemption_code text, price numeric, promo_price numeric, promo_until date, is_active boolean default true);
create table public.invoice_series (id uuid primary key default gen_random_uuid(), company_id uuid not null, series_code text not null, document_type text not null default 'FT', description text,
  current_number int not null default 0, is_active boolean default true, agt_series_code text, series_year int, establishment_id uuid, offline_terminal text,
  check (offline_terminal is null or (offline_terminal ~ '^[0-9a-f-]{36}$' and is_active = false)));
create unique index on public.invoice_series (company_id, offline_terminal, document_type, series_year) where offline_terminal is not null;
create table public.invoices (id uuid primary key default gen_random_uuid(), company_id uuid, client_id uuid, document_type text, issue_date date, due_date date, series_id uuid,
  invoice_number int, full_number text, subtotal numeric(15,2), total_vat numeric(15,2), total numeric(15,2), retention_rate numeric, global_discount_rate numeric, currency text,
  settlement_amount numeric, is_self_billing boolean, warehouse_id uuid, establishment_id uuid, notes text, system_entry_date timestamptz, submission_status text,
  status text default 'draft', issued_by uuid, hash text, previous_hash text, issued_at timestamptz, payment_method text);
create table public.invoice_items (id uuid primary key default gen_random_uuid(), invoice_id uuid, company_id uuid, product_id uuid, description text, quantity numeric, unit_price numeric,
  vat_rate numeric, discount_percent numeric, tax_exemption_code text, subtotal numeric, vat_amount numeric, total numeric, sort_order int);
create table public.invoice_audit_log (id bigserial, company_id uuid, invoice_id uuid, user_id uuid, action text, details jsonb);
create function public.product_current_price(p numeric, pp numeric, pu date) returns numeric language sql immutable as $$ select case when pp is not null and (pu is null or pu >= current_date) then pp else p end $$;
create function public.company_module_state(uuid, text) returns text language sql as $$ select 'activo' $$;
create function public.get_user_company_id(uuid) returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000c1'::uuid $$;
create function public.regime_sem_iva_codigo(p_company uuid) returns text language sql stable as $$
  select case s.vat_regime when 'simplified' then 'M00' when 'exclusion' then 'M04' end from public.billing_settings s where s.company_id = p_company limit 1 $$;

-- assign_invoice_number (produção, só o ramo das séries com dono e o caminho simples de uma série por empresa)
create function public.assign_invoice_number() returns trigger language plpgsql as $$
declare v_series_code text; v_next_num int; v_series_id uuid;
begin
  IF NEW.series_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.invoice_series s WHERE s.id = NEW.series_id AND s.offline_terminal IS NOT NULL) THEN
    IF coalesce(current_setting('loja.contingencia', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Esta série é só para as facturas emitidas sem internet no BOSS Loja.' USING ERRCODE = '23514';
    END IF;
    SELECT s.series_code, s.current_number INTO v_series_code, v_next_num FROM public.invoice_series s WHERE s.id = NEW.series_id AND s.company_id = NEW.company_id FOR UPDATE;
    IF v_series_code IS NULL THEN RAISE EXCEPTION 'A série não é desta empresa.' USING ERRCODE = '23514'; END IF;
    IF NEW.invoice_number IS DISTINCT FROM v_next_num + 1 THEN
      RAISE EXCEPTION 'O número % não é o seguinte da série % (o seguinte é %).', NEW.invoice_number, v_series_code, v_next_num + 1 USING ERRCODE = '23514';
    END IF;
    UPDATE public.invoice_series SET current_number = NEW.invoice_number WHERE id = NEW.series_id;
    NEW.full_number := NEW.document_type || ' ' || v_series_code || '/' || NEW.invoice_number;
    RETURN NEW;
  END IF;
  select id, series_code, current_number + 1 into v_series_id, v_series_code, v_next_num from public.invoice_series
   where company_id = NEW.company_id and document_type = NEW.document_type and is_active limit 1 for update;
  if v_series_id is null then
    insert into public.invoice_series (company_id, document_type, series_code, series_year, current_number) values (NEW.company_id, NEW.document_type, '2026', 2026, 1) returning id, series_code into v_series_id, v_series_code;
    v_next_num := 1;
  else update public.invoice_series set current_number = v_next_num where id = v_series_id; end if;
  NEW.series_id := v_series_id; NEW.invoice_number := v_next_num; NEW.full_number := NEW.document_type || ' ' || v_series_code || '/' || v_next_num;
  return NEW;
end $$;
create trigger trg_assign_invoice_number before insert on public.invoices for each row execute function public.assign_invoice_number();

-- generate_invoice_hash (produção)
create function public.generate_invoice_hash() returns trigger language plpgsql as $$
DECLARE prev_hash TEXT; hash_input TEXT;
BEGIN
  IF NEW.status = 'issued' AND (OLD.status IS NULL OR OLD.status = 'draft') THEN
    SELECT hash INTO prev_hash FROM public.invoices WHERE series_id = NEW.series_id AND company_id = NEW.company_id AND invoice_number < NEW.invoice_number AND status = 'issued'
     ORDER BY invoice_number DESC LIMIT 1;
    NEW.previous_hash := COALESCE(prev_hash, '0');
    hash_input := NEW.issue_date::TEXT || ';' || NEW.full_number || ';' || NEW.total::TEXT || ';' || NEW.previous_hash;
    NEW.hash := encode(extensions.digest(hash_input::bytea, 'sha256'), 'hex');
    NEW.issued_at := now();
  END IF;
  RETURN NEW;
END $$;
create trigger trg_generate_invoice_hash before update on public.invoices for each row execute function public.generate_invoice_hash();
-- mark_invoice_agt_pending (produção)
create function public.mark_invoice_agt_pending() returns trigger language plpgsql as $$
BEGIN
  IF NEW.status = 'issued' AND (OLD.status IS DISTINCT FROM 'issued') AND NEW.document_type IN ('FT','FR') AND NEW.submission_status IS NULL THEN
    NEW.submission_status := 'pending'; NEW.system_entry_date := COALESCE(NEW.system_entry_date, now());
  END IF;
  RETURN NEW;
END $$;
create trigger trg_invoice_agt_pending before update on public.invoices for each row execute function public.mark_invoice_agt_pending();

-- enforce_invoice_items_immutability (produção): linhas de uma factura emitida, ou já com estado da AGT, não mudam
create function public.enforce_invoice_items_immutability() returns trigger language plpgsql as $$
DECLARE parent_locked boolean;
BEGIN
  SELECT (status = 'issued' OR COALESCE(submission_status, '') IN ('sent','submitted','accepted','pending','contingency') OR issued_at IS NOT NULL)
    INTO parent_locked FROM public.invoices WHERE id = COALESCE(NEW.invoice_id, OLD.invoice_id);
  IF COALESCE(parent_locked, false) THEN
    RAISE EXCEPTION 'Linhas de documento fiscal já emitido não podem ser alteradas.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
create trigger trg_enforce_invoice_items_immutability before insert or update or delete on public.invoice_items for each row execute function public.enforce_invoice_items_immutability();

-- restaurante (só as colunas usadas)
create table restaurante.definicoes (company_id uuid, establishment_id uuid, warehouse_id uuid, nome text default 'R');
create table restaurante.menu_itens (id uuid primary key default gen_random_uuid(), company_id uuid, product_id uuid);
create table restaurante.pedidos (id uuid primary key default gen_random_uuid(), company_id uuid, establishment_id uuid, numero int, tipo text, mesa_id uuid, mesa_nome text,
  estado text default 'aberto', aberto_em timestamptz default now(), fechado_em timestamptz, fechado_por uuid, chamada_em timestamptz, total numeric);
create table restaurante.pedido_linhas (id uuid primary key default gen_random_uuid(), company_id uuid, pedido_id uuid, product_id uuid, nome text, preco_unitario numeric, taxa_iva numeric default 0,
  codigo_isencao text, quantidade numeric, estado text, criado_em timestamptz default now(), servido_em timestamptz, facturada numeric not null default 0);
create table restaurante.pedido_facturas (id uuid primary key default gen_random_uuid(), company_id uuid not null, pedido_id uuid not null, ordem int not null, invoice_id uuid, factura_numero text not null,
  cliente_nome text, total numeric not null, criado_por uuid, criado_em timestamptz not null default now(), chave uuid);
create table restaurante.caixas (id uuid primary key default gen_random_uuid(), company_id uuid, establishment_id uuid, fundo numeric not null default 0, aberta_em timestamptz not null default now(),
  fechada_em timestamptz, numerario numeric, saidas numeric, entradas numeric, esperado numeric, resumo jsonb);
create table restaurante.pedido_pagamentos (id uuid primary key default gen_random_uuid(), company_id uuid not null, pedido_id uuid not null, ordem int not null, forma text not null, valor numeric not null,
  criado_em timestamptz not null default now(), factura_id uuid not null, caixa_id uuid);
create function restaurante._pagamento_na_caixa() returns trigger language plpgsql as $$
begin
  if new.caixa_id is null then
    select c.id into new.caixa_id from restaurante.pedidos p join restaurante.caixas c on c.company_id = p.company_id and c.establishment_id is not distinct from p.establishment_id and c.fechada_em is null
     where p.id = new.pedido_id;
  end if;
  return new;
end $$;
create trigger pedido_pagamentos_caixa before insert on restaurante.pedido_pagamentos for each row execute function restaurante._pagamento_na_caixa();
create table restaurante.envios (id uuid primary key, company_id uuid, pedido_local uuid, pedido_id uuid, recebido_em timestamptz default now());
create function restaurante._exige(variadic text[]) returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000c1'::uuid $$;
create function restaurante._casa() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000e5'::uuid $$;
-- _iva, _conta e _caixa_numerario (produção)
create function restaurante._iva(p_base numeric, p_taxa numeric) returns numeric language sql immutable as $$
  select ceil(round(round(coalesce(p_base, 0) * 100) * coalesce(p_taxa, 0) * 100) / 10000) / 100 $$;
create function restaurante._conta(p_pedido uuid) returns table(product_id uuid, nome text, preco_unitario numeric, taxa_iva numeric, codigo_isencao text, quantidade numeric, subtotal numeric, iva numeric, total numeric)
language sql stable as $$
  select g.product_id, g.nome, g.preco_unitario, g.taxa_iva, g.codigo_isencao, g.quantidade, g.sub, restaurante._iva(g.sub, g.taxa_iva), g.sub + restaurante._iva(g.sub, g.taxa_iva)
  from (select l.product_id, l.nome, l.preco_unitario, l.taxa_iva, l.codigo_isencao, sum(l.quantidade - l.facturada) as quantidade,
               round(sum(l.quantidade - l.facturada) * l.preco_unitario, 2) as sub, min(l.criado_em) as primeiro
        from restaurante.pedido_linhas l where l.pedido_id = p_pedido and l.estado not in ('anulado', 'por_confirmar') and l.quantidade > l.facturada
        group by l.product_id, l.nome, l.preco_unitario, l.taxa_iva, l.codigo_isencao) g order by g.primeiro $$;
create function restaurante._caixa_numerario(c restaurante.caixas, p_ate timestamptz) returns numeric language sql stable as $$
  select coalesce(sum(g.valor), 0) from restaurante.pedido_pagamentos g where g.caixa_id = c.id and g.forma = 'numerario' and g.criado_em < p_ate $$;

-- dados
insert into public.companies values ('00000000-0000-0000-0000-0000000000c1', 'Restaurante Teste, Lda', '5000000000', 'Luanda');
insert into public.establishments values ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000c1', 'TRONCO', 'O Tronco', 'Talatona', '900000000');
insert into public.billing_clients (id, company_id, name, nif) values ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'Consumidor final', '999999999'),
 ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'Kianda Comércio, Lda', '5417000001');
insert into public.billing_products (id, company_id, name, vat_rate, tax_exemption_code, price) values
 ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', 'Couvert', 14, null, 5263.16),
 ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c1', 'Água', 0, 'M11', 500);
insert into restaurante.menu_itens values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1'),
 ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b2');
insert into restaurante.definicoes (company_id, establishment_id) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e5');
