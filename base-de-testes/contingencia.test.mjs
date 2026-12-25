// Provas das contas da factura emitida sem internet (lib/contingenciaContas.ts): têm de dar o mesmo que a base.
// Uso: node --test base-de-testes/contingencia.test.mjs   (Node 22.18 ou mais recente lê o TypeScript directamente)
// Com o Postgres local das provas SQL a correr (base-de-testes/sem-rede/contingencia/repor.sh), confere também o IVA e
// o hash com as funções da base.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const C = await import("../lib/contingenciaContas.ts");

const PRECOS = {
  couvert: { preco: 5263.16, taxa: 14, isencao: null },
  agua: { preco: 500, taxa: 0, isencao: "M11" },
  bife: { preco: 7017.54, taxa: 14, isencao: null },
};

test("IVA por excesso ao cêntimo e preço final como o menu", () => {
  assert.equal(C.ivaDe(5263.16, 14), 736.85);
  assert.equal(C.precoFinal(5263.16, 14), 6000.01);
  assert.equal(C.ivaDe(10526.32, 14), 1473.69);
  assert.equal(C.ivaDe(500, 0), 0);
});

test("linhas agrupadas como a conta do restaurante e totais", () => {
  const l = C.linhasDaFactura([
    { produto: "couvert", nome: "Couvert", quantidade: 1 },
    { produto: "agua", nome: "Água", quantidade: 1 },
    { produto: "couvert", nome: "Couvert", quantidade: 1 },
  ], PRECOS);
  assert.equal(l.length, 2);
  assert.deepEqual(l[0], { produto: "couvert", nome: "Couvert", quantidade: 2, preco: 5263.16, taxa: 14, isencao: null, subtotal: 10526.32, iva: 1473.69 });
  assert.deepEqual(l[1], { produto: "agua", nome: "Água", quantidade: 1, preco: 500, taxa: 0, isencao: "M11", subtotal: 500, iva: 0 });
  assert.deepEqual(C.totaisDe(l), { subtotal: 11026.32, iva: 1473.69, total: 12500.01 });
});

test("regime sem IVA: linhas a 0 % com o mesmo total", () => {
  const l = C.linhasDaFactura([{ produto: "bife", nome: "Bife", quantidade: 3 }], PRECOS, "M00");
  assert.equal(l[0].taxa, 0);
  assert.equal(l[0].isencao, "M00");
  assert.equal(l[0].iva, 0);
  const com = C.linhasDaFactura([{ produto: "bife", nome: "Bife", quantidade: 3 }], PRECOS);
  assert.equal(C.totaisDe(l).total, C.totaisDe(com).total);
});

test("preço em falta recusa a factura", () => {
  assert.throws(() => C.linhasDaFactura([{ produto: "x", nome: "Vinho", quantidade: 1 }], PRECOS), /Vinho/);
});

test("texto do hash como generate_invoice_hash", () => {
  assert.equal(C.textoDoHash("2026-12-25", "FR TRONCO-CT1-26/1", 12500.01, null), "2026-12-25;FR TRONCO-CT1-26/1;12500.01;0");
  assert.equal(C.textoDoHash("2026-12-25", "FR TRONCO-CT1-26/2", 500, "abc"), "2026-12-25;FR TRONCO-CT1-26/2;500.00;abc");
});

test("NIF: mesma regra do cliente novo", () => {
  assert.equal(C.problemaDoNif("", ""), null);
  assert.match(C.problemaDoNif("999999999", "X"), /consumidor final/);
  assert.match(C.problemaDoNif("123", "Ana"), /não parece válido/);
  assert.match(C.problemaDoNif("5417000001", ""), /nome/);
  assert.equal(C.problemaDoNif("541 700 0001", "Kianda"), null);
  assert.equal(C.soNif("541-700.0001"), "5417000001");
});

test("dia de Luanda", () => {
  assert.equal(C.hojeLuanda(new Date("2026-12-25T23:30:00Z")), "2026-12-26");
  assert.equal(C.hojeLuanda(new Date("2026-12-25T22:59:00Z")), "2026-12-25");
});

let psql = null;
try {
  execFileSync("psql", ["-h", "/tmp", "-p", "5499", "-U", "postgres", "-Atc", "select 1"], { stdio: "pipe" });
  psql = (sql) => execFileSync("psql", ["-h", "/tmp", "-p", "5499", "-U", "postgres", "-Atc", sql]).toString().trim();
} catch { /* sem a base local: estas provas ficam de fora */ }

test("igual à base: IVA e hash (Postgres local)", { skip: !psql && "sem o Postgres local" }, () => {
  for (const [base, taxa] of [[10526.32, 14], [7017.54, 14], [123.45, 7], [99999.99, 5], [0.01, 14]]) {
    assert.equal(Number(psql(`select restaurante._iva(${base}, ${taxa})`)), C.ivaDe(base, taxa), `${base} a ${taxa}%`);
  }
  const texto = C.textoDoHash("2026-12-25", "FR TRONCO-CT1-26/1", 12500.01, null);
  const js = createHash("sha256").update(texto).digest("hex");
  // A mesma conta do gatilho public.generate_invoice_hash (total numeric(15,2) em texto).
  assert.equal(psql(`select encode(extensions.digest(('2026-12-25'::date::text || ';FR TRONCO-CT1-26/1;' || 12500.01::numeric(15,2)::text || ';0')::bytea, 'sha256'), 'hex')`), js);
  assert.equal(psql(`select 500::numeric(15,2)::text`), (500).toFixed(2));
});
