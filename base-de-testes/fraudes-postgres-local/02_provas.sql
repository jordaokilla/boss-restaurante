-- Provas das brechas fechadas. Cada prova diz o que devia acontecer; uma falha pára o ficheiro (ON_ERROR_STOP).
\set QUIET on
set client_min_messages = warning;
create or replace function pg_temp.como(p_papel text) returns void language sql as $$
  select set_config('teste.papel', p_papel, false),
         set_config('teste.uid', case p_papel when 'gerente' then '00000000-0000-0000-0000-00000000000a' else '00000000-0000-0000-0000-00000000000e' end, false);
$$;
create or replace function pg_temp.falha(p_sql text, p_frase text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'FALHOU: devia recusar (%): %', p_frase, p_sql;
exception when others then
  if sqlerrm like 'FALHOU%' then raise; end if;
  if position(p_frase in sqlerrm) = 0 then raise exception 'FALHOU: recusou com outra mensagem: % (esperava «%»)', sqlerrm, p_frase; end if;
end $$;
create or replace function pg_temp.ok(p boolean, p_o text) returns void language plpgsql as $$
begin if not coalesce(p, false) then raise exception 'FALHOU: %', p_o; end if; raise notice 'ok: %', p_o; end $$;
set client_min_messages = notice;

-- Pedido 1: mesa 4 com uma Cuca enviada (a cozinha não tocou no ecrã) e uma Coca-Cola por enviar.
insert into restaurante.pedidos (id, company_id, numero, mesa_nome) values ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-0000000000c1', 1, '4');
insert into restaurante.pedido_linhas (id, company_id, pedido_id, nome, preco_unitario, taxa_iva, quantidade, estado, enviado_em, criado_em) values
  ('00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000101', 'Cuca', 500, 0, 2, 'enviado', now(), now() - interval '10 minutes'),
  ('00000000-0000-0000-0000-000000001002', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000101', 'Coca-Cola', 600, 0, 1, 'por_enviar', null, now() - interval '5 minutes');

-- 1. O empregado já não anula sozinho o que foi enviado.
select pg_temp.como('empregado');
select pg_temp.falha($$select restaurante.anular_linha('00000000-0000-0000-0000-000000001001', 'cliente desistiu', null)$$, 'Peça ao gerente');
select pg_temp.ok((select estado from restaurante.pedido_linhas where id = '00000000-0000-0000-0000-000000001001') = 'enviado', '1. empregado não anula artigo enviado');

-- 2. Pede a anulação: fica pendente, o artigo continua na conta, sai um aviso para o gerente.
select restaurante.anulacao_pedir('00000000-0000-0000-0000-000000001001', 'Cliente desistiu da segunda', 1);
select pg_temp.ok((select count(*) = 1 from restaurante.anulacoes_pedidas where decidido_em is null), '2. pedido de anulação registado');
select pg_temp.ok(restaurante._total('00000000-0000-0000-0000-000000000101') = 1600, '2. o artigo continua na conta (1 600 Kz)');
select pg_temp.ok((select count(*) = 1 from restaurante.avisos where tipo = 'anulacao'), '2. aviso de anulação na fila');
select pg_temp.ok((select (restaurante._aviso_mensagem(a) ->> 'titulo') = 'Anulação por aprovar: mesa 4' from restaurante.avisos a where tipo = 'anulacao'), '2. texto do aviso');
select pg_temp.falha($$select restaurante.anulacao_pedir('00000000-0000-0000-0000-000000001001', 'outra vez', 1)$$, 'Já pediu');

-- 3. O empregado não decide o seu próprio pedido.
select pg_temp.falha($$select restaurante.anulacao_decidir((select id from restaurante.anulacoes_pedidas limit 1), true)$$, 'Sem permissão');

-- 4. O gerente aprova: anula 1 de 2, com quem pediu e quem aprovou.
select pg_temp.como('gerente');
select pg_temp.ok((restaurante.pedido('00000000-0000-0000-0000-000000000101') -> 'anulacoes' -> 0 ->> 'por') = 'Nsimba Empregado', '4. a mesa mostra o pedido de anulação e quem pediu');
select pg_temp.ok(jsonb_array_length(restaurante.anulacoes_pendentes()) = 1, '4. a lista do gerente tem 1 pendente');
select restaurante.anulacao_decidir((select id from restaurante.anulacoes_pedidas limit 1), true, null);
select pg_temp.ok(restaurante._total('00000000-0000-0000-0000-000000000101') = 1100, '4. aprovado: a conta desce para 1 100 Kz');
select pg_temp.ok((select anulado_por = '00000000-0000-0000-0000-00000000000e' and anulacao_aprovada_por = '00000000-0000-0000-0000-00000000000a'
                     from restaurante.pedido_linhas where estado = 'anulado'), '4. anulação fica com quem pediu e quem aprovou');
select pg_temp.ok((select count(*) = 0 from restaurante.linhas_retiradas), '4. anular não conta como retirado');
select pg_temp.ok((select restaurante._aviso_mensagem(a) is null from restaurante.avisos a where tipo = 'anulacao'), '4. o aviso deixa de servir depois de decidido');
select pg_temp.falha($$select restaurante.anulacao_decidir((select id from restaurante.anulacoes_pedidas limit 1), false)$$, 'já foi aprovado');

-- 5. Recusar: nada muda na conta.
select pg_temp.como('empregado');
select restaurante.anulacao_pedir('00000000-0000-0000-0000-000000001001', 'Quero tirar a outra', null);
select pg_temp.como('gerente');
select restaurante.anulacao_decidir((select id from restaurante.anulacoes_pedidas where decidido_em is null), false, 'Foi servida');
select pg_temp.ok(restaurante._total('00000000-0000-0000-0000-000000000101') = 1100, '5. recusado: a conta fica igual');

-- 6. Antes de imprimir a conta, o empregado tira um artigo por enviar à vontade (fica registado, mas não é suspeito).
select pg_temp.como('empregado');
insert into restaurante.pedido_linhas (id, company_id, pedido_id, nome, preco_unitario, quantidade, estado, criado_em) values
  ('00000000-0000-0000-0000-000000001003', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000101', 'Água', 300, 3, 'por_enviar', now() - interval '4 minutes');
select restaurante.alterar_linha('00000000-0000-0000-0000-000000001003', 2);
select restaurante.alterar_linha('00000000-0000-0000-0000-000000001003', 0);
select pg_temp.ok((select count(*) = 2 and bool_and(not depois_da_consulta) from restaurante.linhas_retiradas), '6. reduzir e tirar ficam registados, sem consulta');

-- 7. A conta é impressa com a Coca-Cola por enviar. Depois disso o empregado não a tira, não a reduz, não a anula.
select restaurante.consulta_registar('00000000-0000-0000-0000-000000000101');
select pg_temp.ok((select total = 1100 from restaurante.consultas), '7. consulta registada com o total que o cliente viu');
select pg_temp.falha($$select restaurante.alterar_linha('00000000-0000-0000-0000-000000001002', 0)$$, 'já foi impressa');
select pg_temp.falha($$select restaurante.anular_linha('00000000-0000-0000-0000-000000001002', 'engano', null)$$, 'já foi impressa');
-- Aumentar, ou mexer num artigo lançado depois da consulta, continua livre.
select restaurante.alterar_linha('00000000-0000-0000-0000-000000001002', 2);
select pg_temp.ok((select quantidade = 2 from restaurante.pedido_linhas where id = '00000000-0000-0000-0000-000000001002'), '7. aumentar depois da consulta continua livre');

-- 8. O gerente pode tirar, e fica registado como suspeito (depois da consulta), no fecho do dia.
select pg_temp.como('gerente');
select restaurante.alterar_linha('00000000-0000-0000-0000-000000001002', 0);
select pg_temp.ok((select count(*) = 1 from restaurante.linhas_retiradas where depois_da_consulta and por = '00000000-0000-0000-0000-00000000000a'), '8. gerente tira depois da consulta: registado como suspeito');
select pg_temp.ok((restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) ->> 'retiradas')::int = 1, '8. o fecho mostra 1 retirado (só os suspeitos)');
select pg_temp.ok((restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) -> 'retiradas_lista' -> 0 ->> 'valor')::numeric = 1200, '8. com o valor que o cliente via (2 × 600)');

-- 9. Cancelar a mesa: o empregado não cancela uma mesa cuja conta foi impressa; o gerente sim, e fica registado.
insert into restaurante.pedidos (id, company_id, numero, mesa_nome) values ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-0000000000c1', 2, '7');
insert into restaurante.pedido_linhas (company_id, pedido_id, nome, preco_unitario, quantidade, estado, criado_em) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000102', 'Whisky', 2500, 2, 'por_enviar', now() - interval '3 minutes');
select pg_temp.como('empregado');
select restaurante.consulta_registar('00000000-0000-0000-0000-000000000102');
select pg_temp.falha($$select restaurante.cancelar_pedido('00000000-0000-0000-0000-000000000102')$$, 'Só o gerente');
select pg_temp.como('gerente');
select restaurante.cancelar_pedido('00000000-0000-0000-0000-000000000102');
select pg_temp.ok((select como = 'mesa_cancelada' and depois_da_consulta and valor = 5000 from restaurante.linhas_retiradas where pedido_id = '00000000-0000-0000-0000-000000000102'), '9. mesa cancelada pelo gerente fica registada com o valor');

-- 10. Sem consulta impressa, o empregado cancela a mesa como antes (e fica registado).
insert into restaurante.pedidos (id, company_id, numero, mesa_nome) values ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-0000000000c1', 3, '8');
insert into restaurante.pedido_linhas (company_id, pedido_id, nome, preco_unitario, quantidade, estado) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000103', 'Fanta', 500, 1, 'por_enviar');
select pg_temp.como('empregado');
select restaurante.cancelar_pedido('00000000-0000-0000-0000-000000000103');
select pg_temp.ok((select estado = 'anulado' from restaurante.pedidos where id = '00000000-0000-0000-0000-000000000103'), '10. mesa sem consulta: o empregado cancela');
select pg_temp.ok((select count(*) = 1 from restaurante.linhas_retiradas where pedido_id = '00000000-0000-0000-0000-000000000103' and como = 'mesa_cancelada'), '10. e a linha apagada fica registada');

-- 11. O gerente anula directamente o que já foi servido; um pedido pendente dessa linha fica resolvido.
insert into restaurante.pedido_linhas (id, company_id, pedido_id, nome, preco_unitario, quantidade, estado, enviado_em, servido_em) values
  ('00000000-0000-0000-0000-000000001004', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000101', 'Bitoque', 4000, 1, 'servido', now(), now());
select restaurante.anulacao_pedir('00000000-0000-0000-0000-000000001004', 'Prato frio', null);
select pg_temp.como('gerente');
select restaurante.anular_linha('00000000-0000-0000-0000-000000001004', 'Prato frio, oferta da casa', null);
select pg_temp.ok((select aceite from restaurante.anulacoes_pedidas where linha_id = '00000000-0000-0000-0000-000000001004'), '11. pedido pendente resolvido pela anulação do gerente');
select pg_temp.ok((restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) ->> 'anulacoes_por_decidir')::int = 0, '11. nada por decidir no fecho');

-- 12. Conta paga enquanto o pedido esperava: aprovar já não anula nada e diz para fazer nota de crédito.
insert into restaurante.pedido_linhas (id, company_id, pedido_id, nome, preco_unitario, quantidade, estado, enviado_em) values
  ('00000000-0000-0000-0000-000000001005', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000101', 'Sumo', 700, 1, 'enviado', now());
select pg_temp.como('empregado');
select restaurante.anulacao_pedir('00000000-0000-0000-0000-000000001005', 'Engano de mesa', null);
update restaurante.pedido_linhas set facturada = quantidade, estado = 'servido' where id = '00000000-0000-0000-0000-000000001005';
select pg_temp.como('gerente');
select pg_temp.ok((restaurante.anulacao_decidir((select id from restaurante.anulacoes_pedidas where linha_id = '00000000-0000-0000-0000-000000001005'), true) ->> 'mensagem') like '%nota de crédito%', '12. conta já paga: aprovar não anula e diz para fazer nota de crédito');
select pg_temp.ok((select decidido_em is not null and not aceite from restaurante.anulacoes_pedidas where linha_id = '00000000-0000-0000-0000-000000001005'), '12. e o pedido fica fechado como sem efeito');

-- 13. A demonstração apaga pedidos inteiros: as linhas vão com eles sem erro e sem registo.
delete from restaurante.pedidos where id = '00000000-0000-0000-0000-000000000103';
select pg_temp.ok(true, '13. apagar um pedido inteiro não falha');

\echo 'Todas as provas passaram.'
