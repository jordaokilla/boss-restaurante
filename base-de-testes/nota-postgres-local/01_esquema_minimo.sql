create role authenticated;
create schema auth; create schema restaurante;
create table restaurante.pedidos (id uuid primary key default gen_random_uuid(), company_id uuid, establishment_id uuid, numero int, tipo text, estado text default 'aberto');
create table restaurante.pedido_linhas (id uuid primary key default gen_random_uuid(), company_id uuid, pedido_id uuid, nome text, quantidade numeric default 1, preco_unitario numeric default 100, nota text, estacao_id uuid, estado text, origem text default 'equipa');
create function restaurante._exige(variadic p text[]) returns uuid language plpgsql as $$ begin if not (current_setting('teste.papel') = any(p)) then raise exception 'sem permissao'; end if; return 'c0000000-0000-0000-0000-000000000001'::uuid; end $$;
create function restaurante._casa() returns uuid language sql as $$ select null::uuid $$;
-- Igual à produção (20270116090000_restaurante_por_estabelecimento.sql).
CREATE FUNCTION restaurante._pedido_de(p_pedido uuid, p_emp uuid, p_em_curso boolean DEFAULT true)
 RETURNS restaurante.pedidos LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
declare v restaurante.pedidos;
begin
  select * into v from restaurante.pedidos where id = p_pedido and company_id = p_emp and establishment_id is not distinct from restaurante._casa() for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if p_em_curso and v.estado not in ('aberto', 'conta_pedida') then raise exception 'Este pedido já está fechado.'; end if;
  return v;
end $function$;
