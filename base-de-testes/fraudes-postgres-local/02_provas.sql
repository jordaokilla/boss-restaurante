-- Provas das brechas fechadas. Cada prova diz o que devia acontecer; uma falha pára o ficheiro (ON_ERROR_STOP).
\set QUIET on
set client_min_messages = warning;
create or replace function pg_temp.como(p_papel text) returns void language sql as $$
  select set_config('teste.papel', case when p_papel = 'caixa' then 'empregado' else p_papel end, false),
         set_config('teste.uid', case p_papel when 'gerente' then '00000000-0000-0000-0000-00000000000a' when 'caixa' then '00000000-0000-0000-0000-00000000000c' else '00000000-0000-0000-0000-00000000000e' end, false);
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
select pg_temp.falha($$select restaurante.anulacao_decidir((select id from restaurante.anulacoes_pedidas limit 1), true)$$, 'Só o gerente ou o caixa');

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

-- 14. O dono sabe quando o gerente anula depois de enviado (prova 11: o Gil anulou o Bitoque servido).
select pg_temp.ok((select count(*) = 1 from public.notifications where user_id = '00000000-0000-0000-0000-00000000000d'
    and type = 'restaurante_anulacao' and reference_id = '00000000-0000-0000-0000-000000000101' and message like 'Gil anulou 1× Bitoque (4 000 Kz)%'), '14. o dono recebe a notificação da anulação do gerente');
select pg_temp.ok((select count(*) = 0 from public.notifications where user_id <> '00000000-0000-0000-0000-00000000000d'), '14. só o dono a recebe');

-- 15. Cada anulação dá a sua notificação; cancelar uma mesa com vários artigos dá uma só (prova 9).
insert into restaurante.pedido_linhas (id, company_id, pedido_id, nome, preco_unitario, quantidade, estado, enviado_em) values
  ('00000000-0000-0000-0000-000000001006', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000101', 'Água', 300, 1, 'enviado', now());
select pg_temp.como('gerente');
select restaurante.anular_linha('00000000-0000-0000-0000-000000001006', 'Engano', null);
select pg_temp.ok((select count(*) = 4 from public.notifications where reference_id = '00000000-0000-0000-0000-000000000101'), '15. Cuca, Coca-Cola tirada, Bitoque e Água: quatro notificações');
select pg_temp.ok((select count(*) = 1 from public.notifications where reference_id = '00000000-0000-0000-0000-000000000102'
    and message = 'Gil cancelou a conta depois de impressa.'), '15. a mesa cancelada depois de impressa dá uma só');

-- 16. Quando é o próprio dono a anular, não há notificação; o empregado a anular o que não saiu também não.
insert into restaurante.pedidos (id, company_id, numero, mesa_nome) values ('00000000-0000-0000-0000-000000000104', '00000000-0000-0000-0000-0000000000c1', 4, '9');
insert into restaurante.pedido_linhas (id, company_id, pedido_id, nome, preco_unitario, quantidade, estado, enviado_em) values
  ('00000000-0000-0000-0000-000000001007', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000104', 'Vinho', 9000, 1, 'enviado', now()),
  ('00000000-0000-0000-0000-000000001008', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000104', 'Pão', 200, 1, 'por_enviar', null);
select set_config('teste.papel', 'gerente', false), set_config('teste.uid', '00000000-0000-0000-0000-00000000000d', false);
select restaurante.anular_linha('00000000-0000-0000-0000-000000001007', 'Rolha estragada', null);
select pg_temp.como('empregado');
select restaurante.anular_linha('00000000-0000-0000-0000-000000001008', 'Cliente não quis', null);
select pg_temp.ok((select count(*) = 0 from public.notifications where reference_id = '00000000-0000-0000-0000-000000000104'), '16. o dono a anular, ou o empregado antes de enviar: sem notificação');

-- 17. Cobrança sem internet que não bate com a conta: o aviso fica para o gerente no fecho.
select pg_temp.como('empregado');
select restaurante.pagar_contingencia(gen_random_uuid(), gen_random_uuid(), 7, now(), current_date, null,
  '00000000-0000-0000-0000-000000000104', '[]', '[]', 1200, 'h');
select restaurante.pagar_contingencia(gen_random_uuid(), gen_random_uuid(), 8, now(), current_date, null,
  '00000000-0000-0000-0000-000000000104', '[]', '[]', 1000, 'h');
select restaurante.pagar_contingencia(gen_random_uuid(), gen_random_uuid(), 99, now(), current_date, null,
  '00000000-0000-0000-0000-000000000104', '[]', '[]', 1300, 'h');
select pg_temp.ok((select count(*) = 1 from restaurante.avisos_sem_rede where factura_numero = 'FR CONT/7' and total = 1200
    and por = '00000000-0000-0000-0000-00000000000e'), '17. o aviso da cobrança fica guardado (sem os certos nem as repetidas)');
insert into restaurante.envios (company_id, user_id, pedido_id, feita_em, estado, mensagem) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-000000000104', now(), 'aviso', 'Não entrou: Gin (já não está no menu).'),
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-000000000104', now(), 'feito', null);
select pg_temp.ok((select jsonb_array_length(restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) -> 'sem_rede_avisos') = 2),
  '17. o fecho mostra a cobrança e o envio com aviso');
select pg_temp.ok((select restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) -> 'sem_rede_avisos' -> 0 ->> 'onde' = 'Mesa 9'), '17. com a mesa');

-- 18. Total do TPA no fecho: opcional, só o gerente, e muda-se ou apaga-se.
select pg_temp.ok((restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) -> 'tpa') = 'null'::jsonb, '18. sem total do TPA, o fecho continua igual');
select pg_temp.como('empregado');
select pg_temp.falha($$select restaurante.tpa_guardar(null, 240000)$$, 'Sem permissão');
select pg_temp.como('gerente');
select pg_temp.falha($$select restaurante.tpa_guardar(null, -5)$$, 'total do TPA');
select restaurante.tpa_guardar(null, 240000);
select pg_temp.ok((restaurante.tpa_guardar(null, 245000.50) -> 'tpa' ->> 'total')::numeric = 245000.50, '18. guardado e corrigido');
select pg_temp.ok((select count(*) = 1 from restaurante.tpa_totais), '18. um só por dia');
select pg_temp.ok((restaurante.tpa_guardar(current_date, null) -> 'tpa') = 'null'::jsonb, '18. sem valor apaga');

-- 19. O caixa (chefe de sala) aprova o pedido de um empregado; o dono é avisado.
insert into restaurante.pedidos (id, company_id, numero, mesa_nome) values ('00000000-0000-0000-0000-000000000105', '00000000-0000-0000-0000-0000000000c1', 5, '11');
insert into restaurante.pedido_linhas (id, company_id, pedido_id, nome, preco_unitario, quantidade, estado, enviado_em) values
  ('00000000-0000-0000-0000-000000001009', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000105', 'Picanha', 8000, 1, 'enviado', now()),
  ('00000000-0000-0000-0000-000000001010', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000105', 'Vinho', 6000, 1, 'enviado', now());
select pg_temp.como('empregado');
select restaurante.anulacao_pedir('00000000-0000-0000-0000-000000001009', 'Cliente mudou de ideias', null);
select pg_temp.falha($$select restaurante.anulacao_decidir((select id from restaurante.anulacoes_pedidas where linha_id = '00000000-0000-0000-0000-000000001009'), true)$$, 'Só o gerente ou o caixa');
select pg_temp.ok((select '00000000-0000-0000-0000-00000000000c'::uuid = any (d) from (select array(select jsonb_array_elements_text(x -> 'destinatarios'))::uuid[] d
    from jsonb_array_elements(restaurante.avisos_reclamar(50)) x where (x ->> 'titulo') like '%anulacao%' or (x ->> 'titulo') like 'Anulação%') y limit 1), '19. o aviso do pedido do empregado chega ao caixa');
select pg_temp.como('caixa');
select pg_temp.ok(jsonb_array_length(restaurante.anulacoes_pendentes()) >= 1, '19. o caixa vê os pedidos pendentes');
select pg_temp.ok((restaurante.anulacao_decidir((select id from restaurante.anulacoes_pedidas where linha_id = '00000000-0000-0000-0000-000000001009'), true) ->> 'aceite')::boolean, '19. o caixa aprova o pedido do empregado');
select pg_temp.ok((select estado = 'anulado' and anulacao_aprovada_por = '00000000-0000-0000-0000-00000000000c' from restaurante.pedido_linhas where id = '00000000-0000-0000-0000-000000001009'), '19. anulado, com o caixa como quem aprovou');
select pg_temp.ok((select count(*) = 1 from public.notifications where reference_id = '00000000-0000-0000-0000-000000000105' and message like 'Rosa anulou%'), '19. o dono é avisado');

-- 20. O pedido do próprio caixa segue para o gerente.
select restaurante.anulacao_pedir('00000000-0000-0000-0000-000000001010', 'Garrafa partida', null);
select pg_temp.ok((select (x ->> 'so_gerente')::boolean from jsonb_array_elements(restaurante.anulacoes_pendentes()) x where x ->> 'linha' = '00000000-0000-0000-0000-000000001010'), '20. marcado como só para o gerente');
select pg_temp.falha($$select restaurante.anulacao_decidir((select id from restaurante.anulacoes_pedidas where linha_id = '00000000-0000-0000-0000-000000001010'), true)$$, 'segue para o gerente');
select pg_temp.como('gerente');
select pg_temp.ok((restaurante.anulacao_decidir((select id from restaurante.anulacoes_pedidas where linha_id = '00000000-0000-0000-0000-000000001010'), false) ->> 'aceite')::boolean = false, '20. o gerente decide o pedido do caixa');

-- 21. O caixa continua sem tirar artigos de uma conta impressa (só o gerente).
insert into restaurante.pedido_linhas (id, company_id, pedido_id, nome, preco_unitario, quantidade, estado, criado_em) values
  ('00000000-0000-0000-0000-000000001011', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000105', 'Água', 300, 1, 'por_enviar', now() - interval '1 minute');
select pg_temp.como('caixa');
select restaurante.consulta_registar('00000000-0000-0000-0000-000000000105');
select pg_temp.falha($$select restaurante.alterar_linha('00000000-0000-0000-0000-000000001011', 0)$$, 'peça ao gerente');

-- 22. Pedidos do quiosque «pagar ao balcão» que nunca foram pagos aparecem no fecho; os pagos e os ainda válidos não.
select pg_temp.como('gerente');
select pg_temp.ok(restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) -> 'quiosque_sem_pagar' = '[]'::jsonb, '22. sem quiosque, a lista vem vazia');
insert into restaurante.quiosque_pedidos (company_id, codigo, pagamento, linhas, total, expira_em, estado, pedido_id, motivo, impresso_em) values
  ('00000000-0000-0000-0000-0000000000c1', 'A01', 'balcao', '[{"nome":"Hambúrguer","quantidade":2}]', 5000, now() - interval '5 minutes', 'expirado', null, null, now()),
  ('00000000-0000-0000-0000-0000000000c1', 'A02', 'balcao', '[]', 1500, now() - interval '5 minutes', 'desistido', null, null, null),
  ('00000000-0000-0000-0000-0000000000c1', 'A03', 'balcao', '[]', 2000, now() + interval '10 minutes', 'por_pagar_balcao', null, null, null),
  ('00000000-0000-0000-0000-0000000000c1', 'A04', 'balcao', '[]', 2500, now() - interval '5 minutes', 'pago', '00000000-0000-0000-0000-000000000105', null, null),
  ('00000000-0000-0000-0000-0000000000c1', 'A05', 'qr', '[]', 3000, now() - interval '5 minutes', 'expirado', null, null, null),
  ('00000000-0000-0000-0000-0000000000c1', 'A06', 'balcao', '[]', 900, now() - interval '5 minutes', 'desistido', null, 'pago_por_qr', null);
select pg_temp.ok(jsonb_array_length(restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) -> 'quiosque_sem_pagar') = 2, '22. só os 2 não pagos ao balcão');
select pg_temp.ok((select (x ->> 'impresso')::boolean and x ->> 'como' = 'caducou' and (x -> 'linhas' -> 0 ->> 'quantidade')::numeric = 2
                     from jsonb_array_elements(restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) -> 'quiosque_sem_pagar') x
                    where x ->> 'codigo' = 'A01'), '22. com talão impresso, caducado e os artigos');
select pg_temp.ok((restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) ->> 'retiradas') is not null
                  and restaurante._fecho('00000000-0000-0000-0000-0000000000c1', null, current_date) ? 'sem_rede_avisos', '22. as chaves anteriores continuam');

\echo 'Todas as provas passaram.'
