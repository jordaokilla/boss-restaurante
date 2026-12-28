\set ON_ERROR_STOP 1
select set_config('teste.sala', 'a0000000-0000-0000-0000-00000000000e,a0000000-0000-0000-0000-00000000000f', false);
do $$ declare j jsonb; k jsonb; n int; begin
  -- 1. O bar chama para o balcão 35: vai para a Maria, que o abriu.
  perform set_config('teste.papel','bar',false); perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000b',false);
  j := restaurante.chamar_empregado('10000000-0000-0000-0000-000000000035', 'Bebidas prontas', 'e0000000-0000-0000-0000-00000000000b');
  assert j->>'origem' = 'bar' and j->>'origem_nome' = 'Bar' and j->>'para_nome' = 'Maria' and not (j->>'repetida')::boolean and j->'pedido'->>'numero' = '35', '1: ' || j::text;
  assert (select count(*) from restaurante.sinais) >= 1, '1. sinal';
  raise notice '1 ok';
  -- 2. Tocar outra vez logo a seguir não cria outra chamada nem volta a tocar.
  k := restaurante.chamar_empregado('10000000-0000-0000-0000-000000000035', null, 'e0000000-0000-0000-0000-00000000000b');
  assert k->>'id' = j->>'id' and (k->>'cedo')::boolean and (select count(*) from restaurante.chamadas_equipa) = 1, '2: ' || k::text;
  raise notice '2 ok';
  -- 3. Passados 20 s volta a tocar (tocado_em muda), na mesma chamada, e o motivo fica.
  update restaurante.chamadas_equipa set tocado_em = now() - interval '25 seconds';
  k := restaurante.chamar_empregado('10000000-0000-0000-0000-000000000035', null, 'e0000000-0000-0000-0000-00000000000b');
  assert k->>'id' = j->>'id' and k->>'cedo' is null and (k->>'tocado_em')::timestamptz > now() - interval '2 seconds' and k->>'motivo' = 'Bebidas prontas', '3: ' || k::text;
  raise notice '3 ok';
  -- 4. A mesa 4 foi aberta por alguém que já não está na sala: a chamada vai para toda a sala.
  perform set_config('teste.papel','cozinha',false); perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000c',false);
  j := restaurante.chamar_empregado('10000000-0000-0000-0000-000000000004', 'Pratos prontos', null);
  assert (j->>'para_todos')::boolean and j->>'origem_nome' = 'Cozinha', '4: ' || j::text;
  raise notice '4 ok';
  -- 5. A cozinha não chama em nome do bar.
  begin
    perform restaurante.chamar_empregado(null, null, 'e0000000-0000-0000-0000-00000000000b');
    -- cai para a primeira estação da cozinha: nunca «Bar»
    assert (select origem from restaurante.chamadas_equipa where pedido_id is null order by chamado_em desc limit 1) = 'cozinha', '5. origem';
  end;
  raise notice '5 ok';
  -- 6. A caixa (empregada com o papel Caixa) faz uma chamada geral; um empregado sem caixa não pode chamar.
  perform set_config('teste.papel','empregado',false); perform set_config('teste.uid','a0000000-0000-0000-0000-0000000000ca',false);
  perform set_config('teste.caixa','sim',false);
  j := restaurante.chamar_empregado(null, 'Venha à caixa', null);
  assert j->>'origem' = 'caixa' and j->>'origem_nome' = 'Caixa' and (j->>'para_todos')::boolean, '6a: ' || j::text;
  perform set_config('teste.caixa','',false); perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000f',false);
  begin
    perform restaurante.chamar_empregado(null, null, null);
    assert false, '6b. empregado sem caixa chamou';
  exception when insufficient_privilege then null; end;
  raise notice '6 ok';
  -- 7. A sala vê as chamadas; a Maria vê a do balcão 35 como sua; o Nsimba vê-a como da Maria.
  perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000e',false);
  j := restaurante.chamadas_equipa(null);
  assert (j->>'sala')::boolean and not (j->>'pode_chamar')::boolean and jsonb_array_length(j->'chamadas') = 4, '7a: ' || j::text;
  assert (select count(*) from jsonb_array_elements(j->'chamadas') c where (c->>'para_mim')::boolean) = 1, '7b';
  perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000f',false);
  j := restaurante.chamadas_equipa(null);
  assert (select count(*) from jsonb_array_elements(j->'chamadas') c where (c->>'para_mim')::boolean) = 0, '7c';
  raise notice '7 ok';
  -- 8. «Vou já» da Maria: o bar vê «Maria» e a chamada sai da sala dois minutos depois.
  perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000e',false);
  select id into k from (select to_jsonb(c.id) id from restaurante.chamadas_equipa c where c.origem = 'bar') x;
  j := restaurante.chamada_vou((k#>>'{}')::uuid);
  assert j->'vou'->>'nome' = 'Maria' and (j->'vou'->>'eu')::boolean, '8a: ' || j::text;
  -- outra pessoa a tocar «Vou já» depois não muda quem vai
  perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000f',false);
  j := restaurante.chamada_vou((k#>>'{}')::uuid);
  assert j->'vou'->>'nome' = 'Maria' and not (j->'vou'->>'eu')::boolean, '8b: ' || j::text;
  perform set_config('teste.papel','bar',false); perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000b',false);
  j := restaurante.chamadas_equipa('e0000000-0000-0000-0000-00000000000b');
  assert not (j->>'sala')::boolean and (j->>'pode_chamar')::boolean and jsonb_array_length(j->'chamadas') = 0
     and jsonb_array_length(j->'minhas') = 1 and j->'minhas'->0->'vou'->>'nome' = 'Maria', '8c: ' || j::text;
  update restaurante.chamadas_equipa set vou_em = now() - interval '3 minutes' where origem = 'bar';
  perform set_config('teste.papel','empregado',false); perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000f',false);
  j := restaurante.chamadas_equipa(null);
  assert not exists (select 1 from jsonb_array_elements(j->'chamadas') c where c->>'origem' = 'bar'), '8d: ' || j::text;
  raise notice '8 ok';
  -- 9. Depois de alguém ir, o bar pode chamar outra vez para o mesmo balcão (chamada nova).
  perform set_config('teste.papel','bar',false); perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000b',false);
  j := restaurante.chamar_empregado('10000000-0000-0000-0000-000000000035', 'Mais bebidas', 'e0000000-0000-0000-0000-00000000000b');
  assert not (j->>'repetida')::boolean and (select count(*) from restaurante.chamadas_equipa where origem = 'bar') = 2, '9: ' || j::text;
  raise notice '9 ok';
  -- 10. O bar cancela; a cozinha não cancela a do bar; quem chamou não se vê na lista da sala.
  perform set_config('teste.papel','cozinha',false); perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000c',false);
  begin
    perform restaurante.chamada_cancelar((j->>'id')::uuid);
    assert false, '10a. cozinha cancelou a do bar';
  exception when insufficient_privilege then null; end;
  perform set_config('teste.papel','bar',false); perform set_config('teste.uid','a0000000-0000-0000-0000-00000000000b',false);
  perform restaurante.chamada_cancelar((j->>'id')::uuid);
  assert (select cancelada_em from restaurante.chamadas_equipa where id = (j->>'id')::uuid) is not null, '10b';
  j := restaurante.chamadas_equipa('e0000000-0000-0000-0000-00000000000b');
  -- fica só a anterior, já atendida pela Maria (as atendidas ficam 5 minutos para o bar ver quem vem)
  assert jsonb_array_length(j->'minhas') = 1 and j->'minhas'->0->'vou'->>'nome' = 'Maria', '10c: ' || j::text;
  raise notice '10 ok';
  -- 11. Limite: 30 toques em 5 minutos por pessoa.
  update restaurante.limites set n = 30 where chave like 'chamar_equipa:a0000000-0000-0000-0000-00000000000b';
  begin
    perform restaurante.chamar_empregado(null, null, 'e0000000-0000-0000-0000-00000000000b');
    assert false, '11. sem limite';
  exception when raise_exception then
    assert sqlerrm like 'Já chamou muitas vezes%', '11: ' || sqlerrm;
  end;
  raise notice '11 ok';
  -- 12. Ninguém lê a tabela directamente.
  assert not has_table_privilege('authenticated', 'restaurante.chamadas_equipa', 'select'), '12';
  raise notice '12 ok';
end $$;
