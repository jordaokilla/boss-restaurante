-- Provas de restaurante.contingencia_preparar e restaurante.pagar_contingencia (migração 20270615090000).
\set ON_ERROR_STOP 1
set teste.uid = '00000000-0000-0000-0000-0000000000f1';
create temp table r (n int, nome text, ok boolean, det text);

-- O que o aparelho faz (lib/contingencia.ts): linhas agrupadas, IVA por excesso ao cêntimo, hash data;número;total;anterior.
create function pg_temp.linha(p uuid, nome text, q numeric, preco numeric, taxa numeric, isencao text) returns jsonb language sql as $$
  select jsonb_build_object('produto', p, 'nome', nome, 'quantidade', q, 'preco', preco, 'taxa', taxa, 'isencao', isencao,
    'subtotal', round(q * preco, 2), 'iva', restaurante._iva(round(q * preco, 2), taxa)) $$;
create function pg_temp.hash(d date, num text, total numeric, ant text) returns text language sql as $$
  select encode(digest((d::text || ';' || num || ';' || to_char(total, 'FM999999999990.00') || ';' || coalesce(ant, '0'))::bytea, 'sha256'), 'hex') $$;

do $$
declare
  c uuid := '00000000-0000-0000-0000-0000000000c1'; casa uuid := '00000000-0000-0000-0000-0000000000e5';
  ap uuid := '11111111-1111-4111-8111-111111111111'; outro_ap uuid := '22222222-2222-4222-8222-222222222222';
  couvert uuid := '00000000-0000-0000-0000-0000000000b1'; agua uuid := '00000000-0000-0000-0000-0000000000b2';
  j jsonb; s jsonb; serie uuid; codigo text; hoje date := (now() at time zone 'Africa/Luanda')::date;
  loc uuid := gen_random_uuid(); ped uuid; ped2 uuid; ped3 uuid; cx uuid; cxa uuid; l jsonb; tot numeric; h text; h1 text; k int; erro text;
begin
  -- 1. preparar: série do aparelho (em Dezembro, também a do ano seguinte), preços e o consumidor final
  j := restaurante.contingencia_preparar(ap);
  serie := (j->'series'->0->>'id')::uuid; codigo := j->'series'->0->>'series_code';
  insert into r select 1, 'preparar cria a série do aparelho, inactiva e com dono', (j->>'ligada')::boolean and codigo = 'TRONCO-CT1-' || to_char(hoje, 'YY')
    and jsonb_array_length(j->'series') = case when extract(month from hoje) = 12 then 2 else 1 end
    and (select not is_active and offline_terminal = ap::text from public.invoice_series where id = serie)
    and (j->'produtos'->couvert::text->>'preco')::numeric = 5263.16 and j->'cliente'->>'name' = 'Consumidor final'
    and j->'itens'->>'00000000-0000-0000-0000-0000000000a1' = couvert::text
    and j->'clientes' = '[{"nome": "Kianda Comércio, Lda", "nif": "5417000001"}]'::jsonb, j::text;
  -- 2. outra vez: a mesma série; outro aparelho: série CT2
  j := restaurante.contingencia_preparar(ap);
  s := restaurante.contingencia_preparar(outro_ap);
  insert into r select 2, 'preparar de novo não duplica; outro aparelho tem outra série', (j->'series'->0->>'id')::uuid = serie
    and s->'series'->0->>'series_code' = 'TRONCO-CT2-' || to_char(hoje, 'YY')
    and (select count(*) from public.invoice_series where offline_terminal = ap::text) = jsonb_array_length(j->'series'), s::text;

  -- 3. A mesa aberta sem internet (pedido criado pelos envios do aparelho), cobrada sem internet há 20 minutos
  insert into restaurante.caixas (id, company_id, establishment_id, fundo, aberta_em) values (gen_random_uuid(), c, casa, 10000, now() - interval '3 hours') returning id into cx;
  insert into restaurante.pedidos (id, company_id, establishment_id, numero, tipo, mesa_nome, aberto_em) values (gen_random_uuid(), c, casa, 1, 'mesa', 'Mesa 1', now() - interval '1 hour') returning id into ped;
  insert into restaurante.envios values (gen_random_uuid(), c, loc, ped);
  insert into restaurante.pedido_linhas (company_id, pedido_id, product_id, nome, preco_unitario, taxa_iva, quantidade, estado, criado_em) values
    (c, ped, couvert, 'Couvert', 5263.16, 14, 2, 'enviado', now() - interval '50 minutes'),
    (c, ped, agua, 'Água', 500, 0, 1, 'servido', now() - interval '50 minutes');
  update restaurante.pedido_linhas set codigo_isencao = 'M11' where product_id = agua;
  l := jsonb_build_array(pg_temp.linha(couvert, 'Couvert', 2, 5263.16, 14, null), pg_temp.linha(agua, 'Água', 1, 500, 0, 'M11'));
  tot := (select sum((x->>'subtotal')::numeric + (x->>'iva')::numeric) from jsonb_array_elements(l) x);
  h1 := pg_temp.hash(hoje, 'FR ' || codigo || '/1', tot, '0');
  j := restaurante.pagar_contingencia(ap, serie, 1, now() - interval '20 minutes', hoje, loc, null, l,
         jsonb_build_array(jsonb_build_object('forma', 'numerario', 'valor', tot)), tot, h1);
  insert into r select 3, 'cobrada sem internet: factura igual ao talão (hash), conta fechada, servido e facturado, pagamento na caixa',
    j->>'estado' = 'feito' and tot = 12500.01 and j->>'numero' = 'FR ' || codigo || '/1'
    and (select hash = h1 and submission_status = 'contingency' and status = 'issued' and notes like 'Emitido em contingência%' and total = tot
           and system_entry_date < now() - interval '19 minutes' from public.invoices where id = (j->>'invoice_id')::uuid)
    and (select estado = 'fechado' and total = tot from restaurante.pedidos where id = ped)
    and (select bool_and(estado = 'servido' and facturada = quantidade) from restaurante.pedido_linhas where pedido_id = ped)
    and (select caixa_id = cx and forma = 'numerario' and valor = tot from restaurante.pedido_pagamentos where pedido_id = ped)
    and (select count(*) from public.invoice_items where invoice_id = (j->>'invoice_id')::uuid and tax_exemption_code = 'M11' and vat_rate = 0) = 1, j::text;

  -- 4. repetida (a resposta perdeu-se): devolve a mesma, sem duplicar
  j := restaurante.pagar_contingencia(ap, serie, 1, now() - interval '20 minutes', hoje, loc, null, l,
         jsonb_build_array(jsonb_build_object('forma', 'numerario', 'valor', tot)), tot, h1);
  insert into r select 4, 'repetida não duplica factura nem pagamento', (j->>'repetida')::boolean
    and (select count(*) from public.invoices where series_id = serie) = 1 and (select count(*) from restaurante.pedido_pagamentos where pedido_id = ped) = 1, j::text;

  -- 5. fora de ordem: a n.º 3 antes da 2 é recusada (e nada fica gravado)
  begin
    j := restaurante.pagar_contingencia(ap, serie, 3, now(), hoje, gen_random_uuid(), null, l, jsonb_build_array(jsonb_build_object('forma', 'numerario', 'valor', tot)), tot, 'x');
    erro := null;
  exception when others then erro := sqlerrm; end;
  insert into r select 5, 'fora de ordem é recusada', erro like '%seguem por ordem%', erro;

  -- 6. Pedido que já estava no BOSS, cobrado há 30 min numa caixa que entretanto fechou; um artigo lançado depois fica por cobrar; cliente com NIF
  insert into restaurante.caixas (id, company_id, establishment_id, fundo, aberta_em, fechada_em, numerario, saidas, entradas, esperado, resumo)
    values (gen_random_uuid(), c, casa, 5000, now() - interval '2 hours', now() - interval '10 minutes', 0, 0, 0, 5000, '{"facturas":0}') returning id into cxa;
  update restaurante.caixas set fechada_em = now() - interval '2 hours 1 minute' where id = cx;  -- a primeira fechou antes de esta abrir
  insert into restaurante.pedidos (id, company_id, establishment_id, numero, tipo, mesa_nome, aberto_em) values (gen_random_uuid(), c, casa, 2, 'mesa', 'Mesa 2', now() - interval '1 hour') returning id into ped2;
  insert into restaurante.pedido_linhas (company_id, pedido_id, product_id, nome, preco_unitario, taxa_iva, quantidade, estado, criado_em) values
    (c, ped2, couvert, 'Couvert', 5263.16, 14, 1, 'pronto', now() - interval '45 minutes'),
    (c, ped2, couvert, 'Couvert', 5263.16, 14, 1, 'enviado', now() - interval '5 minutes');
  l := jsonb_build_array(pg_temp.linha(couvert, 'Couvert', 1, 5263.16, 14, null));
  tot := (select sum((x->>'subtotal')::numeric + (x->>'iva')::numeric) from jsonb_array_elements(l) x);
  h := pg_temp.hash(hoje, 'FR ' || codigo || '/2', tot, h1);
  j := restaurante.pagar_contingencia(ap, serie, 2, now() - interval '30 minutes', hoje, gen_random_uuid(), ped2, l,
         jsonb_build_array(jsonb_build_object('forma', 'numerario', 'valor', 4000), jsonb_build_object('forma', 'multicaixa', 'valor', tot - 4000)), tot, h,
         '500 123 4567', 'Empresa Cliente, Lda');
  insert into r select 6, 'caixa já fechada é recontada; artigo lançado depois fica por cobrar; cliente novo com o NIF; hash encadeado',
    j->>'estado' = 'aviso' and j->>'mensagem' like '%recontado%' and j->>'mensagem' like '%Ficaram por cobrar%'
    and (select numerario = 4000 and esperado = 9000 and (resumo->>'facturas')::int = 1 and (resumo->>'sem_internet')::boolean from restaurante.caixas where id = cxa)
    and (select estado = 'aberto' from restaurante.pedidos where id = ped2)
    and (select sum(quantidade - facturada) from restaurante.pedido_linhas where pedido_id = ped2) = 1
    and (select bc.nif = '5001234567' and bc.client_type = 'empresa' from public.invoices i join public.billing_clients bc on bc.id = i.client_id where i.id = (j->>'invoice_id')::uuid)
    and (select hash = h from public.invoices where id = (j->>'invoice_id')::uuid), j::text;

  -- 7. O mesmo NIF outra vez usa o cliente que já existe; conta já fechada no BOSS = aviso de cobrança dupla; preço diferente = aviso
  insert into restaurante.pedidos (id, company_id, establishment_id, numero, tipo, mesa_nome, estado) values (gen_random_uuid(), c, casa, 3, 'balcao', null, 'fechado') returning id into ped3;
  insert into restaurante.pedido_facturas (company_id, pedido_id, ordem, factura_numero, total) values (c, ped3, 1, 'FR TRONCO-26/9', 500);
  l := jsonb_build_array(pg_temp.linha(agua, 'Água', 1, 450, 0, 'M11'));
  j := restaurante.pagar_contingencia(ap, serie, 3, now() - interval '2 minutes', hoje, gen_random_uuid(), ped3, l,
         jsonb_build_array(jsonb_build_object('forma', 'transferencia', 'valor', 450)), 450, pg_temp.hash(hoje, 'FR ' || codigo || '/3', 450, h), '5001234567', 'Outro nome');
  insert into r select 7, 'mesmo NIF reaproveita o cliente; conta já fechada avisa de cobrança dupla',
    j->>'estado' = 'aviso' and j->>'mensagem' like '%FR TRONCO-26/9%cobrada duas vezes%'
    and (select count(*) from public.billing_clients where nif = '5001234567') = 1
    and (select count(*) from restaurante.pedido_facturas where pedido_id = ped3) = 2, j::text;

  -- 8. Linha com IVA errado é recusada
  begin
    l := jsonb_build_array(jsonb_build_object('produto', couvert, 'nome', 'Couvert', 'quantidade', 1, 'preco', 5263.16, 'taxa', 14, 'subtotal', 5263.16, 'iva', 600));
    j := restaurante.pagar_contingencia(ap, serie, 4, now(), hoje, gen_random_uuid(), null, l, jsonb_build_array(jsonb_build_object('forma', 'numerario', 'valor', 5863.16)), 5863.16, 'x');
    erro := null;
  exception when others then erro := sqlerrm; end;
  insert into r select 8, 'linha com IVA errado é recusada', erro like '%linhas da factura não é válida%', erro;

  -- 9. Série de outro aparelho é recusada
  begin
    j := restaurante.pagar_contingencia(outro_ap, serie, 4, now(), hoje, gen_random_uuid(), null, jsonb_build_array(pg_temp.linha(agua, 'Água', 1, 500, 0, 'M11')),
           jsonb_build_array(jsonb_build_object('forma', 'numerario', 'valor', 500)), 500, 'x');
    erro := null;
  exception when others then erro := sqlerrm; end;
  insert into r select 9, 'série de outro aparelho é recusada', erro like '%não é deste aparelho%', erro;

  -- 10. Artigos que não chegaram ao restaurante: a factura fica no BOSS, com aviso, sem conta
  j := restaurante.pagar_contingencia(ap, serie, 4, now() - interval '1 minute', hoje, gen_random_uuid(), null, jsonb_build_array(pg_temp.linha(agua, 'Água', 2, 500, 0, 'M11')),
         jsonb_build_array(jsonb_build_object('forma', 'numerario', 'valor', 1000)), 1000, 'x');
  insert into r select 10, 'sem pedido no restaurante: factura gravada e aviso (o talão já saiu)',
    j->>'estado' = 'aviso' and j->>'mensagem' like '%não chegaram ao restaurante%' and (j->>'invoice_id') is not null
    and j->>'mensagem' like '%hash%', j::text;

  -- 11. Desligada na casa: o aparelho não recebe série
  update restaurante.definicoes set contingencia = false;
  j := restaurante.contingencia_preparar(ap);
  insert into r select 11, 'desligada: não prepara', not (j->>'ligada')::boolean and j->'series' is null, j::text;
  update restaurante.definicoes set contingencia = true;

  -- 12. Data fora dos 60 dias é recusada
  begin
    j := restaurante.pagar_contingencia(ap, serie, 5, now(), hoje - 61, gen_random_uuid(), null, jsonb_build_array(pg_temp.linha(agua, 'Água', 1, 500, 0, 'M11')),
           jsonb_build_array(jsonb_build_object('forma', 'numerario', 'valor', 500)), 500, 'x');
    erro := null;
  exception when others then erro := sqlerrm; end;
  insert into r select 12, 'data fora dos 60 dias é recusada', erro like '%60 dias%' or erro like '%ano da série%', erro;

  -- 13. A série com dono não se usa fora da contingência
  begin
    insert into public.invoices (company_id, client_id, document_type, issue_date, series_id, invoice_number) values (c, '00000000-0000-0000-0000-0000000000d1', 'FR', hoje, serie, 5);
    erro := null;
  exception when others then erro := sqlerrm; end;
  insert into r select 13, 'série do aparelho fechada aos outros caminhos', erro like '%só para as facturas emitidas sem internet%', erro;
end $$;

select n, case when ok then 'ok' else 'FALHOU' end as resultado, nome, case when not ok then det end as detalhe from r order by n;
select count(*) filter (where ok) || ' de ' || count(*) as total from r;
