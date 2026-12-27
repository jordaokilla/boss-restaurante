\set ON_ERROR_STOP 1
-- pedido aberto há 8 dias com sobremesas prontas há 8 dias; balcão pago com bebida pronta há 1 h e outra enviada há 7 h
insert into restaurante.pedidos (id,company_id,numero,tipo,aberto_em) values ('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001',10,'balcao',now()-interval '8 days');
insert into restaurante.pedido_linhas (id,company_id,pedido_id,nome,estacao_id,estado,enviado_em,iniciado_em,pronto_em) values
 ('20000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Mousse','e0000000-0000-0000-0000-00000000000c','pronto',now()-interval '8 days',now()-interval '8 days',now()-interval '8 days'),
 ('20000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Chá','e0000000-0000-0000-0000-00000000000b','a_preparar',now()-interval '1 hour',now()-interval '50 minutes',null);
insert into restaurante.pedidos (id,company_id,numero,tipo,estado,fechado_em) values ('10000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001',11,'balcao','fechado',now()-interval '1 hour');
insert into restaurante.pedido_linhas (id,company_id,pedido_id,nome,estacao_id,estado,enviado_em,pronto_em) values
 ('20000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','Cuca','e0000000-0000-0000-0000-00000000000b','pronto',now()-interval '1 hour',now()-interval '55 minutes'),
 ('20000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','Água','e0000000-0000-0000-0000-00000000000b','pronto',now()-interval '7 hours',now()-interval '7 hours');

do $$ declare j jsonb; begin
  perform set_config('teste.papel','cozinha',false);
  j := restaurante.fila('e0000000-0000-0000-0000-00000000000c', false);
  assert jsonb_array_length(j) = 1 and j->0->>'estado' = 'pronto', '1. a cozinha vê a mousse pronta há 8 dias: ' || j::text;
  raise notice '1 ok';
  perform set_config('teste.papel','bar',false);
  j := restaurante.fila('e0000000-0000-0000-0000-00000000000b', false);
  assert jsonb_array_length(j) = 2, '2. o bar vê o chá a preparar e a cuca paga pronta há 55 min, não a água de há 7 h: ' || j::text;
  raise notice '2 ok';
  perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000b',false);
  perform restaurante.avancar(array['20000000-0000-0000-0000-000000000002'::uuid],'pronto');
  assert (select pronto_por from restaurante.pedido_linhas where id='20000000-0000-0000-0000-000000000002') = 'a0000000-0000-0000-0000-00000000000b', '3. pronto_por';
  raise notice '3 ok';
  perform set_config('teste.papel','empregado',false);
  perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000e',false);
  j := restaurante._linhas('10000000-0000-0000-0000-000000000001');
  assert j->1->>'pronto_por_nome' = 'Bia do Bar' and j->1->>'servido_por_nome' is null and j->1->>'pronto_em' is not null, '4. nomes em _linhas: ' || j::text;
  raise notice '4 ok';
  perform restaurante.avancar(array['20000000-0000-0000-0000-000000000001'::uuid,'20000000-0000-0000-0000-000000000002'::uuid],'servido');
  j := restaurante._linhas('10000000-0000-0000-0000-000000000001');
  assert j->0->>'servido_por_nome' = 'Nsimba Empregado' and j->1->>'servido_por_nome' = 'Nsimba Empregado', '5. servido_por: ' || j::text;
  raise notice '5 ok';
  perform set_config('teste.papel','cozinha',false);
  j := restaurante.fila('e0000000-0000-0000-0000-00000000000c', false);
  assert jsonb_array_length(j) = 0, '6. servido sai da cozinha: ' || j::text;
  raise notice '6 ok';
  -- recuar limpa quem marcou
  perform set_config('teste.papel','bar',false);
  perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000b',false);
  perform restaurante.avancar(array['20000000-0000-0000-0000-000000000003'::uuid],'servido');
  assert (select servido_por from restaurante.pedido_linhas where id='20000000-0000-0000-0000-000000000003') is not null, '7a';
  perform restaurante.recuar(array['20000000-0000-0000-0000-000000000003'::uuid]);
  assert (select servido_por is null and servido_em is null and estado='pronto' from restaurante.pedido_linhas where id='20000000-0000-0000-0000-000000000003'), '7. recuar limpa servido_por';
  perform restaurante.recuar(array['20000000-0000-0000-0000-000000000003'::uuid]);
  assert (select pronto_por is null and pronto_em is null and estado='a_preparar' from restaurante.pedido_linhas where id='20000000-0000-0000-0000-000000000003'), '7b. recuar limpa pronto_por';
  raise notice '7 ok';
  perform set_config('teste.papel','empregado',false);
  j := restaurante.sala();
  assert jsonb_array_length(j->'por_entregar') = 1 and (j->'por_entregar'->0->>'por_entregar')::int = 1, '8. sala por_entregar: ' || j::text;
  raise notice '8 ok';
end $$;
