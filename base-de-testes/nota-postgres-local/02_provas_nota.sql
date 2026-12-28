\set ON_ERROR_STOP 1
-- Mesa 4 com um bife pedido pelo cliente (por confirmar), uma cuca por enviar e um prato já enviado; mesa 5 fechada.
insert into restaurante.pedidos (id,company_id,numero,tipo) values ('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001',4,'mesa');
insert into restaurante.pedidos (id,company_id,numero,tipo,estado) values ('10000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001',5,'mesa','fechado');
insert into restaurante.pedido_linhas (id,company_id,pedido_id,nome,quantidade,nota,estado,origem) values
 ('20000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Bife',2,'Sem cebola','por_confirmar','cliente'),
 ('20000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Cuca',1,null,'por_enviar','equipa'),
 ('20000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Funge',1,null,'enviado','equipa'),
 ('20000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','Água',1,null,'por_enviar','equipa'),
 ('20000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','Outra casa',1,null,'por_confirmar','cliente');

do $$ declare ok boolean; begin
  perform set_config('teste.papel','empregado',false);
  perform restaurante.nota_linha('20000000-0000-0000-0000-000000000001', '  Sem cebola · mal passada  ');
  assert (select nota = 'Sem cebola · mal passada' and quantidade = 2 and estado = 'por_confirmar' and preco_unitario = 100 from restaurante.pedido_linhas where id='20000000-0000-0000-0000-000000000001'), '1. o empregado junta à nota do cliente; quantidade, preço e estado não mudam';
  raise notice '1 ok';
  perform restaurante.nota_linha('20000000-0000-0000-0000-000000000002', 'Sem gelo');
  assert (select nota = 'Sem gelo' from restaurante.pedido_linhas where id='20000000-0000-0000-0000-000000000002'), '2. por enviar também';
  raise notice '2 ok';
  perform restaurante.nota_linha('20000000-0000-0000-0000-000000000002', '   ');
  assert (select nota is null from restaurante.pedido_linhas where id='20000000-0000-0000-0000-000000000002'), '3. nota vazia apaga';
  raise notice '3 ok';
  ok := false; begin perform restaurante.nota_linha('20000000-0000-0000-0000-000000000003', 'Bem passado'); exception when others then ok := sqlerrm like 'Este artigo já foi enviado%'; end;
  assert ok, '4. já enviado: recusa'; raise notice '4 ok';
  ok := false; begin perform restaurante.nota_linha('20000000-0000-0000-0000-000000000004', 'x'); exception when others then ok := sqlerrm = 'Este pedido já está fechado.'; end;
  assert ok, '5. pedido fechado: recusa'; raise notice '5 ok';
  ok := false; begin perform restaurante.nota_linha('20000000-0000-0000-0000-000000000005', 'x'); exception when others then ok := sqlerrm = 'Linha não encontrada.'; end;
  assert ok, '6. linha de outra empresa: não encontrada'; raise notice '6 ok';
  ok := false; begin perform restaurante.nota_linha('20000000-0000-0000-0000-000000000001', repeat('a', 201)); exception when others then ok := sqlerrm like 'A nota tem no máximo%'; end;
  assert ok, '7. mais de 200 letras: recusa'; raise notice '7 ok';
  perform set_config('teste.papel','cozinha',false);
  ok := false; begin perform restaurante.nota_linha('20000000-0000-0000-0000-000000000001', 'x'); exception when others then ok := sqlerrm = 'sem permissao'; end;
  assert ok, '8. a cozinha não muda notas'; raise notice '8 ok';
end $$;
