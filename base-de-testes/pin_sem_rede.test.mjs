// Provas da entrada com PIN sem internet (lib/pinSemRede.ts): equipa guardada, chave do PIN, bloqueio, validade.
// Uso: node --test base-de-testes/pin_sem_rede.test.mjs   (Node 22.18 ou mais recente lê o TypeScript directamente)
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const dados = new Map();
globalThis.localStorage = {
  getItem: (k) => (dados.has(k) ? dados.get(k) : null),
  setItem: (k, v) => dados.set(k, String(v)),
  removeItem: (k) => dados.delete(k),
};
const P = await import("../lib/pinSemRede.ts");

const T = { id: "t1", segredo: "a".repeat(64) };
const INFO = { id: "t1", nome: "Balcão", casa: "Muxima Ilha", bloqueio_minutos: 2, bloquear_apos_pedido: false };
const EQUIPA = [{ id: "ana", nome: "Ana Kiala" }, { id: "carla", nome: "Carla" }];
const DIA = 24 * 3600_000;

beforeEach(() => dados.clear());

test("equipa: guarda-se e lê-se só para o mesmo terminal e dentro de 3 dias", () => {
  const agora = Date.now();
  P.guardarEquipa(T, INFO, EQUIPA, agora);
  assert.equal(P.equipaGuardada(T, agora)?.pessoas.length, 2);
  assert.equal(P.equipaGuardada({ ...T, id: "t2" }, agora), null);
  assert.equal(P.equipaGuardada(T, agora + 3 * DIA + 1), null);
});

test("chave do PIN: certo entra, errado não, e o PIN não fica guardado", async () => {
  await P.lembrarPin(T, "ana", "4831");
  assert.equal(P.temChaveSemRede(T, "ana"), true);
  assert.equal(P.temChaveSemRede(T, "carla"), false);
  assert.ok(![...dados.values()].some((v) => v.includes("4831")), "o PIN em claro não pode estar no armazenamento");
  assert.deepEqual(await P.conferirPinLocal(T, "ana", "4831"), { tipo: "ok" });
  assert.deepEqual(await P.conferirPinLocal(T, "ana", "4832"), { tipo: "errado", erros: 1 });
  assert.deepEqual(await P.conferirPinLocal(T, "carla", "4831"), { tipo: "sem_chave" });
});

test("chave presa ao segredo do terminal: outro segredo com o mesmo id não entra", async () => {
  await P.lembrarPin(T, "ana", "4831");
  const r = await P.conferirPinLocal({ id: "t1", segredo: "b".repeat(64) }, "ana", "4831");
  assert.equal(r.tipo, "errado");
});

test("5 erros bloqueiam 5 minutos; certo depois do bloqueio volta a entrar e zera os erros", async () => {
  const t0 = Date.now();
  await P.lembrarPin(T, "ana", "4831", t0);
  for (let i = 1; i <= 4; i++) assert.deepEqual(await P.conferirPinLocal(T, "ana", "0000", t0), { tipo: "errado", erros: i });
  const b = await P.conferirPinLocal(T, "ana", "0000", t0);
  assert.equal(b.tipo, "bloqueado");
  assert.equal(b.ate, t0 + 5 * 60_000);
  assert.equal((await P.conferirPinLocal(T, "ana", "4831", t0 + 60_000)).tipo, "bloqueado", "nem o PIN certo entra durante o bloqueio");
  assert.deepEqual(await P.conferirPinLocal(T, "ana", "4831", t0 + 5 * 60_000 + 1), { tipo: "ok" });
  assert.deepEqual(await P.conferirPinLocal(T, "ana", "0000", t0 + 6 * 60_000), { tipo: "errado", erros: 1 });
});

test("bloqueios seguidos ficam mais longos (5, 15, 60 minutos)", async () => {
  let t = Date.now();
  await P.lembrarPin(T, "ana", "4831", t);
  const duracoes = [];
  for (let serie = 0; serie < 3; serie++) {
    let r;
    for (let i = 0; i < 5; i++) r = await P.conferirPinLocal(T, "ana", "0000", t);
    duracoes.push((r.ate - t) / 60_000);
    t = r.ate + 1;
  }
  assert.deepEqual(duracoes, [5, 15, 60]);
});

test("validade: a chave deixa de servir ao fim de 3 dias", async () => {
  const t0 = Date.now();
  await P.lembrarPin(T, "ana", "4831", t0);
  assert.equal(P.temChaveSemRede(T, "ana", t0 + 3 * DIA + 1), false);
  assert.deepEqual(await P.conferirPinLocal(T, "ana", "4831", t0 + 3 * DIA + 1), { tipo: "sem_chave" });
});

test("equipa nova sem a pessoa (saiu, PIN apagado) apaga a chave dela", async () => {
  await P.lembrarPin(T, "ana", "4831");
  await P.lembrarPin(T, "carla", "7395");
  P.guardarEquipa(T, INFO, [{ id: "carla", nome: "Carla" }]);
  assert.equal(P.temChaveSemRede(T, "ana"), false);
  assert.equal(P.temChaveSemRede(T, "carla"), true);
});

test("terminal desligado: esquecerSemRede apaga equipa e chaves", async () => {
  P.guardarEquipa(T, INFO, EQUIPA);
  await P.lembrarPin(T, "ana", "4831");
  P.esquecerSemRede();
  assert.equal(P.equipaGuardada(T), null);
  assert.equal(P.temChaveSemRede(T, "ana"), false);
});

test("PIN na memória: só da pessoa certa, e esquece-se", () => {
  P.guardarPinNaMemoria("ana", "4831");
  assert.equal(P.pinNaMemoria("ana"), "4831");
  assert.equal(P.pinNaMemoria("carla"), null);
  P.esquecerPinNaMemoria();
  assert.equal(P.pinNaMemoria("ana"), null);
});
