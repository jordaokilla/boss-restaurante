// Provas das regras da entrada com PIN que correm no navegador (lib/pinRegras.ts), sem rede.
// Uso: node --test base-de-testes/pin_regras.test.mjs   (Node 22.18 ou mais recente lê o TypeScript directamente)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ERRO_GENERICO, bilheteExpirado, esperaAteRenovar, fraseDoBloqueio, fraseDoErro, iniciais, lerRespostaPin, pinFraco,
} from "../lib/pinRegras.ts";

test("iniciais: nome e apelido, nome só, parênteses e vazio", () => {
  assert.equal(iniciais("Ana Kiala"), "AK");
  assert.equal(iniciais("Carla Duas Casas"), "CC");
  assert.equal(iniciais("Delfina"), "DE");
  assert.equal(iniciais("Tomás Gerente (Talatona)"), "TG");
  assert.equal(iniciais("élio  ásio"), "ÉÁ");
  assert.equal(iniciais(""), "?");
  assert.equal(iniciais(null), "?");
});

test("PIN fracos: os mesmos que a base recusa (restaurante._pin_trivial)", () => {
  for (const p of ["0000", "1111", "1234", "9876", "1212", "1122", "1221", "1990", "2024", "2512", "1225", "2580", "1357", "123", "12a4", ""]) {
    assert.equal(pinFraco(p), true, p);
  }
  for (const p of ["4831", "7395", "5082", "3947", "8604"]) assert.equal(pinFraco(p), false, p);
});

test("resposta da função: nomes", () => {
  const r = lerRespostaPin({ terminal: { id: "t1", nome: "Balcão", casa: "Muxima Ilha", bloqueio_minutos: 3, bloquear_apos_pedido: true }, pessoas: [{ id: "p1", nome: "Ana Kiala" }, { id: "p2", nome: null }, { nome: "sem id" }] });
  assert.equal(r.tipo, "nomes");
  assert.equal(r.terminal.bloqueio_minutos, 3);
  assert.equal(r.terminal.bloquear_apos_pedido, true);
  assert.deepEqual(r.pessoas, [{ id: "p1", nome: "Ana Kiala" }, { id: "p2", nome: "Sem nome" }]);
});

test("resposta da função: sessão, erros, bloqueio e fim", () => {
  const s = lerRespostaPin({ sessao: { access_token: "a.b.c", expires_at: 1000, expires_in: 3600 } });
  assert.deepEqual(s, { tipo: "sessao", bilhete: { access_token: "a.b.c", expires_at: 1000, expires_in: 3600 } });
  assert.deepEqual(lerRespostaPin({ erro: ERRO_GENERICO }), { tipo: "erro", erro: ERRO_GENERICO, generico: true });
  assert.equal(lerRespostaPin({ erro: "Já está a entrar noutro terminal." }).generico, false);
  assert.deepEqual(lerRespostaPin({ erro: "Demasiadas tentativas.", bloqueado_ate: "2026-12-21T10:00:00Z" }), { tipo: "bloqueado", erro: "Demasiadas tentativas.", ate: "2026-12-21T10:00:00Z" });
  assert.equal(lerRespostaPin({ erro: "x", bloqueado_ate: null }).tipo, "bloqueado");
  assert.equal(lerRespostaPin({ terminal_invalido: true }).tipo, "terminal_invalido");
  assert.equal(lerRespostaPin({ sessao_terminada: true }).tipo, "terminada");
  assert.equal(lerRespostaPin({ aguarde: true }).tipo, "aguarde");
  assert.equal(lerRespostaPin({ bloqueio_minutos: 2, bloquear_apos_pedido: false }).tipo, "estado");
  assert.equal(lerRespostaPin({ error: "Origem não autorizada" }).tipo, "erro");
  assert.equal(lerRespostaPin(null).tipo, "erro");
});

test("renovar: 8 minutos antes do fim, nunca antes de 1 minuto", () => {
  const agora = 1_000_000_000_000;
  const fim = agora / 1000 + 3600;
  assert.equal(esperaAteRenovar({ access_token: "x", expires_at: fim, expires_in: 3600 }, agora), (3600 - 480) * 1000);
  assert.equal(esperaAteRenovar({ access_token: "x", expires_at: agora / 1000 + 60, expires_in: 60 }, agora), 60_000);
  assert.equal(esperaAteRenovar({ access_token: "x", expires_at: null, expires_in: null }, agora), 50 * 60_000);
  assert.equal(bilheteExpirado({ access_token: "x", expires_at: agora / 1000 + 10, expires_in: 10 }, agora), true);
  assert.equal(bilheteExpirado({ access_token: "x", expires_at: agora / 1000 + 600, expires_in: 600 }, agora), false);
});

test("frases do PIN errado e do bloqueio", () => {
  assert.equal(fraseDoErro(1), "PIN errado. Faltam 4 tentativas antes de a entrada ficar bloqueada.");
  assert.equal(fraseDoErro(4), "PIN errado. Falta 1 tentativa antes de a entrada ficar bloqueada.");
  assert.equal(fraseDoErro(9), "PIN errado.");
  const agora = Date.parse("2026-12-21T09:00:00Z");
  assert.match(fraseDoBloqueio("2026-12-21T09:05:00Z", agora), /até às 10h05 .*gerente/);
  assert.match(fraseDoBloqueio(null, agora), /gerente/);
});
