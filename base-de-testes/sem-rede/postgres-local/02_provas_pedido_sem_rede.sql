\set ON_ERROR_STOP 1
set teste.uid = '00000000-0000-0000-0000-0000000000f1';
create temp table r (n int, nome text, ok boolean, det text);
do $$
declare j jsonb; c uuid := '00000000-0000-0000-0000-0000000000c1'; it text := '00000000-0000-0000-0000-0000000000e1';
  m1 uuid := '00000000-0000-0000-0000-000000000001'; m2 uuid := '00000000-0000-0000-0000-000000000002';
  m3 uuid := '00000000-0000-0000-0000-000000000003'; m4 uuid := '00000000-0000-0000-0000-000000000004';
  l jsonb := jsonb_build_array(jsonb_build_object('item', it, 'quantidade', 2, 'preco', 500));
  e1 uuid := gen_random_uuid(); loc3 uuid := gen_random_uuid(); outro uuid; pid uuid; k int;
begin
  -- 1 ao vivo, mesa livre
  j := restaurante.pedido_sem_rede(e1, gen_random_uuid(), null, m1, 2, l, now() - interval '20 seconds');
  insert into r select 1, 'ao vivo: linhas enviado, sem servido_em, estado feito',
    j->>'estado'='feito' and (select bool_and(estado='enviado' and servido_em is null) from restaurante.pedido_linhas where lote=e1), j::text;
  -- 2 repetido
  j := restaurante.pedido_sem_rede(e1, gen_random_uuid(), null, m1, 2, l, now());
  insert into r select 2, 'repetido não duplica', (j->>'repetido')::boolean and (select count(*) from restaurante.pedido_linhas where lote=e1)=1, j::text;
  -- 3 tarde, mesa livre
  e1 := gen_random_uuid();
  j := restaurante.pedido_sem_rede(e1, gen_random_uuid(), null, m2, 2, l, now() - interval '30 minutes');
  insert into r select 3, 'tarde: linhas servido com servido_em', (select bool_and(estado='servido' and servido_em is not null) from restaurante.pedido_linhas where lote=e1), j::text;
  -- 4 mesa aberta por outros DEPOIS dos artigos
  insert into restaurante.pedidos (company_id, numero, tipo, mesa_id, mesa_nome, aberto_em) values (c, 900, 'mesa', m3, 'Mesa 3', now() - interval '10 minutes') returning id into outro;
  e1 := gen_random_uuid();
  j := restaurante.pedido_sem_rede(e1, loc3, null, m3, 2, l, now() - interval '40 minutes');
  select pedido_id into pid from restaurante.envios where id=e1;
  insert into r select 4, 'mesa reaberta depois: venda à parte, aviso, conta dos outros intacta',
    j->>'estado'='aviso' and pid <> outro and (select tipo from restaurante.pedidos where id=pid)='balcao'
    and (select count(*) from restaurante.pedido_linhas where pedido_id=outro)=0 and j->>'mensagem' like '%outros clientes%', j::text;
  -- 5 segundo envio do mesmo pedido local vai para a mesma venda à parte
  e1 := gen_random_uuid();
  j := restaurante.pedido_sem_rede(e1, loc3, null, m3, 2, l, now() - interval '35 minutes');
  insert into r select 5, 'mesmo pedido local segue a venda à parte', (j->>'pedido_id')::uuid = pid
    and (select count(*) from restaurante.pedido_linhas where pedido_id=outro)=0, j::text;
  -- 6 mesa aberta ANTES dos artigos (mesmos clientes, outro aparelho): junta
  insert into restaurante.pedidos (company_id, numero, tipo, mesa_id, mesa_nome, aberto_em) values (c, 901, 'mesa', m4, 'Mesa 4', now() - interval '50 minutes') returning id into outro;
  e1 := gen_random_uuid();
  j := restaurante.pedido_sem_rede(e1, gen_random_uuid(), null, m4, 2, l, now() - interval '20 minutes');
  insert into r select 6, 'mesa aberta antes: junta-se ao pedido', (j->>'pedido_id')::uuid = outro and j->>'mensagem' like '%já tinha um pedido aberto%', j::text;
  -- 7 pedido fechado: vai para pedido novo
  update restaurante.pedidos set estado='fechado' where id=outro;
  e1 := gen_random_uuid();
  j := restaurante.pedido_sem_rede(e1, gen_random_uuid(), outro, m4, 2, l, now() - interval '5 minutes');
  insert into r select 7, 'pedido fechado: pedido novo', (j->>'pedido_id')::uuid <> outro and j->>'mensagem' like '%já estava fechado%', j::text;
  -- 8 hora no futuro: tratada como agora (ao vivo)
  e1 := gen_random_uuid();
  j := restaurante.pedido_sem_rede(e1, gen_random_uuid(), null, null, null, l, now() + interval '2 hours');
  insert into r select 8, 'hora do aparelho adiantada: fica agora e ao vivo', (select bool_and(estado='enviado' and criado_em <= now()) from restaurante.pedido_linhas where lote=e1), j::text;
  -- 9 artigos inválidos: recusado, sem pedido vazio
  select count(*) into k from restaurante.pedidos;
  e1 := gen_random_uuid();
  j := restaurante.pedido_sem_rede(e1, gen_random_uuid(), null, null, null, '[{"item":"xx","quantidade":1,"nome":"Fantasma"}]', now());
  insert into r select 9, 'tudo inválido: recusado, sem pedido vazio', j->>'estado'='recusado' and (select count(*) from restaurante.pedidos)=k, j::text;
end $$;
select n, ok, nome from r order by n;
select count(*) filter (where ok) || ' de ' || count(*) as resultado from r;
select n, det from r where not ok;
