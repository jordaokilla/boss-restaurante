-- Esquema mínimo para provar a migração 20270735090000_restaurante_chamar_empregado.sql num Postgres local.
-- As funções _limite, _sinal e _aviso_primeiro_nome são as da produção (lidas a 28/12/2026); as outras são simulações.
create role anon; create role authenticated;
create schema auth; create schema restaurante;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('teste.uid', true),'')::uuid $$;
create table public.companies (id uuid primary key);
create table public.establishments (id uuid primary key, company_id uuid);
create table public.profiles (id uuid primary key, full_name text);
create table restaurante.estacoes (id uuid primary key, company_id uuid, nome text, tipo text, ordem int default 0);
create table restaurante.pedidos (id uuid primary key default gen_random_uuid(), company_id uuid, establishment_id uuid, numero int, tipo text, mesa_nome text, estado text default 'aberto', aberto_por uuid);
create table restaurante.sinais (id bigserial primary key, company_id uuid, establishment_id uuid, chave text, em timestamptz default now());
create table restaurante.limites (chave text, janela timestamptz, n int default 1, primary key (chave, janela));
-- Simulações: papel, casa, caixa e equipa da sala vêm de definições da sessão.
create function restaurante._papel() returns text language sql stable as $$ select current_setting('teste.papel') $$;
create function restaurante._casa() returns uuid language sql stable as $$ select null::uuid $$;
create function restaurante._exige(variadic p text[]) returns uuid language plpgsql stable as $$ begin if not (current_setting('teste.papel') = any(p)) then raise exception 'Sem permissão para esta operação.'; end if; return 'c0000000-0000-0000-0000-000000000001'::uuid; end $$;
create function restaurante._pode_caixa(p_emp uuid, p_casa uuid) returns boolean language sql stable as $$ select restaurante._papel() = 'gerente' or (restaurante._papel() = 'empregado' and coalesce(current_setting('teste.caixa', true), '') = 'sim') $$;
create function restaurante._aviso_destinatarios(p_emp uuid, p_casa uuid) returns uuid[] language sql stable as $$ select coalesce(string_to_array(nullif(current_setting('teste.sala', true), ''), ',')::uuid[], '{}') $$;
-- Da produção:
CREATE FUNCTION restaurante._limite(p_chave text, p_max integer, p_segundos integer) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
declare v_janela timestamptz := to_timestamp(floor(extract(epoch from now()) / p_segundos) * p_segundos); v_n int;
begin
  insert into restaurante.limites (chave, janela) values (p_chave, v_janela)
  on conflict (chave, janela) do update set n = restaurante.limites.n + 1 returning n into v_n;
  delete from restaurante.limites where janela < now() - interval '1 day';
  return v_n <= p_max;
end $function$;
CREATE FUNCTION restaurante._sinal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
begin
  if tg_op = 'DELETE' then
    insert into restaurante.sinais (company_id, establishment_id, chave)
    select distinct v.company_id, v.establishment_id, coalesce(v.establishment_id, v.company_id)::text from velhas v;
  else
    insert into restaurante.sinais (company_id, establishment_id, chave)
    select distinct n.company_id, n.establishment_id, coalesce(n.establishment_id, n.company_id)::text from novas n;
  end if;
  delete from restaurante.sinais s
   where s.id in (select x.id from restaurante.sinais x where x.em < now() - interval '2 minutes' order by x.id limit 200 for update skip locked);
  return null;
end $function$;
CREATE FUNCTION restaurante._aviso_primeiro_nome(p_user uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  select coalesce(nullif(split_part(btrim(coalesce((select pr.full_name from public.profiles pr where pr.id = p_user), '')), ' ', 1), ''), 'Um colega');
$function$;

insert into public.companies values ('c0000000-0000-0000-0000-000000000001');
insert into public.profiles values
  ('a0000000-0000-0000-0000-00000000000b','Bia do Bar'), ('a0000000-0000-0000-0000-00000000000c','Kiala Cozinheiro'),
  ('a0000000-0000-0000-0000-00000000000e','Maria Empregada'), ('a0000000-0000-0000-0000-00000000000f','Nsimba Empregado'),
  ('a0000000-0000-0000-0000-0000000000ca','Marta Caixa');
insert into restaurante.estacoes values
  ('e0000000-0000-0000-0000-00000000000c','c0000000-0000-0000-0000-000000000001','Cozinha','cozinha',0),
  ('e0000000-0000-0000-0000-00000000000b','c0000000-0000-0000-0000-000000000001','Bar','bar',1);
-- Balcão 35 aberto pela Maria; mesa 4 aberta por alguém que já saiu.
insert into restaurante.pedidos (id, company_id, numero, tipo, mesa_nome, aberto_por) values
  ('10000000-0000-0000-0000-000000000035','c0000000-0000-0000-0000-000000000001',35,'balcao',null,'a0000000-0000-0000-0000-00000000000e'),
  ('10000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000001',12,'mesa','4','a0000000-0000-0000-0000-0000000000ff');
