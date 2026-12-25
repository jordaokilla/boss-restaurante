// Prova no navegador de «Cobrar» sem internet (lib/contingencia.ts), com a base simulada (dados.mjs).
// Uso: npm run build && npx next start -p 3100; depois: node base-de-testes/sem-rede/provas_cobrar_sem_rede.mjs <pasta-capturas>
// Não toca em nenhuma base: o navegador recebe as respostas daqui.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fixtures, artigo, PEDIDO_3 } from "./dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-cobrar-sem-rede";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const sem = (t) => t.replace(/[\u00a0\u202f]/g, " ");

const ANO = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda", year: "numeric" }).format(new Date()));
const SERIE = "88888888-0000-4000-8000-000000000001";
const CODIGO = `SABOR-CT1-${String(ANO % 100).padStart(2, "0")}`;
// Preço sem IVA de cada produto do menu (a 14 %, o preço final do menu; a água isenta, M11).
const SEM_IVA = { Mufete: 8333.33, "Calulu de peixe": 7017.54, "Bife à casa": 9649.12, "Funge com moamba": 6578.94, "Doce de ginguba": 2631.58, Cuca: 1052.63, "Água 1,5 L": 1200, "Sumo de múcua": 1754.39 };
const produtos = Object.fromEntries(Object.entries(SEM_IVA).map(([n, preco]) => [artigo(n).product_id, { preco, taxa: n === "Água 1,5 L" ? 0 : 14, isencao: n === "Água 1,5 L" ? "M11" : null }]));
const itens = Object.fromEntries(Object.keys(SEM_IVA).map((n) => [artigo(n).id, artigo(n).product_id]));
const PREPARAR = {
  ligada: true, motivo: null, limite_dias: 60, aviso_horas: 48,
  series: [{ id: SERIE, ano: ANO, series_code: CODIGO, agt_series_code: "AGT-SABOR-CT1", ultimo_numero: 0, ultimo_hash: null }],
  cliente: { id: "99999999-0000-4000-8000-0000000000cf", name: "Consumidor final", nif: "999999999" },
  company: { name: "Sabor de Angola, Lda", nif: "5000000001", address: "Rua da Missão, Luanda" },
  settings: { city: "Luanda", phone: "923000000" }, establishment: null, regime_sem_iva: null, produtos, itens,
  clientes: [{ nome: "Kianda Comércio, Lda", nif: "5417000001" }, { nome: "Ana Kiala", nif: "004512345LA041" }],
};

function jwt(sub) { const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"); return `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.x`; }

async function contexto(browser, { escuro = false, largura = 390 } = {}) {
  const F = fixtures("empregado");
  const estado = { semRede: false, chamadas: [], desconhecidas: new Set(), pedidos: 100 };
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: "empregado@rest.teste", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const sessao = { access_token: jwt(user.id), refresh_token: "r", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: 4102444800, user };
  await ctx.addInitScript(([s]) => {
    if (!localStorage.getItem("boss-restaurante")) localStorage.setItem("boss-restaurante", s);
    const d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "srcdoc");
    Object.defineProperty(HTMLIFrameElement.prototype, "srcdoc", { set(v) { (window.__taloes ??= []).push(v); d.set.call(this, v); }, get() { return d.get.call(this); } });
    window.print = () => {};
  }, [JSON.stringify(sessao)]);
  await ctx.route(`${SB}/**`, async (route) => {
    if (estado.semRede) return route.abort("internetdisconnected");
    const url = new URL(route.request().url());
    const json = (d, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname === "/auth/v1/health") return json({ name: "GoTrue" });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/auth/v1/")) return json(sessao);
    let args = {}; try { args = JSON.parse(route.request().postData() || "{}"); } catch {}
    if (url.pathname === "/functions/v1/contingencia-serie") {
      estado.chamadas.push({ fn: "contingencia-serie", args });
      return json({ ok: true, ligada: true, preparar: PREPARAR, error: null });
    }
    if (url.pathname.startsWith("/functions/v1/")) { estado.chamadas.push({ fn: url.pathname, args }); return json({ ok: true }); }
    const m = url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/);
    if (!m) return json([]);
    const fn = m[1];
    estado.chamadas.push({ fn, args });
    switch (fn) {
      case "eu": return json(F.eu);
      case "sala": return json(F.sala);
      case "menu": return json(F.menu);
      case "reservas": return json({ dia: new Date().toISOString().slice(0, 10), reservas: [] });
      case "pedido": return F.pedidos[args.p_pedido] ? json(F.pedidos[args.p_pedido]) : json({ message: "Pedido não encontrado." }, 400);
      case "fila": return json([]);
      case "pedido_sem_rede": {
        const pedido = args.p_pedido ?? `99999999-0000-4000-8000-${String(estado.pedidos++).padStart(12, "0")}`;
        return json({ envio: args.p_envio, accao: "pedido", estado: "feito", mensagem: null, feita_em: args.p_feita_em, recebido_em: new Date().toISOString(), pedido_id: pedido, numero: 44, mesa_nome: null, linhas: args.p_linhas.length, repetido: false });
      }
      case "pagar_contingencia": return json({ estado: "feito", mensagem: null, factura_id: "f", invoice_id: `i-${args.p_numero}`, numero: `FR ${CODIGO}/${args.p_numero}`, total: args.p_total, pedido_id: args.p_pedido, caixa_id: "cx", repetida: false });
      case "contingencia_periodo": return json(null);
      default: estado.desconhecidas.add(fn); return json(null);
    }
  });
  const offline = async (sim) => { estado.semRede = sim; await ctx.setOffline(sim); };
  return { ctx, estado, offline, F };
}

async function swPronto(page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  for (let i = 0; i < 60; i++) {
    const n = await page.evaluate(async () => { let t = 0; for (const k of await caches.keys()) t += (await (await caches.open(k)).keys()).length; return t; });
    if (n >= 12) return n;
    await espera(250);
  }
  return 0;
}
const foto = (page, nome) => page.screenshot({ path: `${PASTA}/${nome}.png`, fullPage: false });
const texto = async (page) => sem(await page.evaluate(() => document.body.innerText));
const taloes = (page) => page.evaluate(() => window.__taloes ?? []);

async function prepararComInternet(E, p) {
  await p.goto(`${BASE}/sala`);
  await p.getByRole("heading", { name: "Sala" }).waitFor();
  await swPronto(p);
  await p.getByRole("button", { name: /^3\b/ }).click();
  await p.getByText("Fechar conta").first().waitFor();
  await p.goto(`${BASE}/sala`);
  await p.getByRole("heading", { name: "Sala" }).waitFor();
  for (let i = 0; i < 40 && !E.estado.chamadas.some((c) => c.fn === "contingencia-serie"); i++) await espera(250);
  await espera(800);
}

const browser = await chromium.launch();
try {
  const E = await contexto(browser);
  const p = await E.ctx.newPage();
  p.on("pageerror", (e) => console.log("  [erro na página]", e.message));

  // ── Com internet: o aparelho recebe a série, os preços e os clientes.
  await prepararComInternet(E, p);
  const prep = E.estado.chamadas.find((c) => c.fn === "contingencia-serie");
  ok(prep?.args.aplicacao === "restaurante" && /^[0-9a-f-]{36}$/.test(prep.args.aparelho ?? ""), "com internet, o aparelho pede a sua série ao BOSS", JSON.stringify(prep?.args));

  // ── Sem internet: mesa 5, envia e cobra.
  await E.offline(true);
  await p.goto(`${BASE}/sala`);
  await p.getByRole("heading", { name: "Sala" }).waitFor({ timeout: 15000 });
  let t = await texto(p);
  ok(/Para cobrar, a factura sai deste aparelho/.test(t), "a faixa diz que se cobra sem internet", t.slice(0, 300));
  await p.getByRole("button", { name: /^5\b/ }).click();
  await p.waitForURL(/\/mesa\?l=/);
  await p.getByRole("tab", { name: "Pratos" }).waitFor();
  await p.getByRole("button", { name: /^Mufete/ }).click();
  await p.getByRole("button", { name: /^Mufete/ }).click();
  await p.getByRole("tab", { name: "Bebidas" }).click();
  await p.getByRole("button", { name: /^Cuca/ }).click();
  ok(!(await p.getByRole("button", { name: /^Cobrar/ }).isVisible()), "com artigos por enviar, primeiro envia-se para a cozinha");
  await p.getByRole("button", { name: "Enviar para a cozinha" }).click();
  await p.getByText(/Talão impresso/).waitFor();
  await foto(p, "01-mesa-pronta-para-cobrar");
  await p.getByRole("button", { name: /^Cobrar/ }).click();
  await p.getByRole("button", { name: /^Emitir factura/ }).waitFor();
  t = await texto(p);
  ok(/2 × Mufete/.test(t) && /1 × Cuca/.test(t) && /20 200 Kz/.test(t), "a folha mostra as linhas da factura e o total 20 200 Kz", t.slice(-700));
  ok(await p.getByRole("button", { name: /^Emitir factura/ }).isDisabled(), "sem forma de pagamento, não emite");
  await p.getByText("Numerário", { exact: true }).click();
  await foto(p, "02-cobrar-sem-internet");
  await p.getByRole("button", { name: /^Emitir factura/ }).click();
  await p.getByRole("heading", { name: "Conta paga" }).waitFor();
  let tl = await taloes(p);
  const f1 = tl.at(-1) ?? "";
  ok(/Factura-Recibo/.test(f1) && /FR AGT-SABOR-CT1\/1\b/.test(f1) && /Emitido em contingência, pendente de autorização/.test(f1) && /20[ .]?200,00/.test(sem(f1)) && /<img[^>]+data:image\/png/.test(f1), "o talão da factura sai: n.º 1 da série do aparelho, menção de contingência, total e QR", sem(f1).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 600));
  t = await texto(p);
  ok(new RegExp(`FR ${CODIGO}/1`).test(t) && /Numerário/.test(t) && /A mesa já está livre/.test(t), "ecrã «Conta paga» com o número, a forma e a mesa livre", t.slice(0, 400));
  await foto(p, "03-conta-paga");
  const tp = await E.ctx.newPage();
  await tp.setViewportSize({ width: 340, height: 700 });
  await tp.setContent(f1);
  await espera(300);
  await tp.screenshot({ path: `${PASTA}/04-talao-factura.png`, fullPage: true });
  await tp.close();

  await p.getByRole("button", { name: "Voltar à sala" }).click();
  await p.getByRole("heading", { name: "Sala" }).waitFor({ timeout: 15000 });
  t = await texto(p);
  ok(!/Neste aparelho/.test(t), "na sala, a mesa 5 já está livre", t.slice(0, 500));

  // ── Mesa 3, que estava aberta no BOSS: dividida por duas pessoas, com NIF de um cliente guardado.
  await p.getByRole("button", { name: /^3\b/ }).click();
  await p.waitForURL(/\/mesa\?p=/);
  await p.getByText("Já no BOSS").waitFor();
  await p.getByRole("button", { name: /^Cobrar/ }).click();
  await p.getByRole("button", { name: "Dividir a conta" }).click();
  await p.getByRole("radio", { name: "Numerário" }).first().check({ force: true });
  await p.getByRole("radio", { name: "Multicaixa" }).nth(1).check({ force: true });
  await p.getByRole("button", { name: "Factura com NIF" }).click();
  await p.getByLabel("Cliente guardado").fill("kianda");
  await p.getByRole("button", { name: /Kianda Comércio/ }).click();
  ok((await p.getByLabel("NIF do cliente").inputValue()) === "5417000001", "o cliente guardado preenche o NIF e o nome");
  await foto(p, "05-cobrar-dividida-com-nif");
  await p.getByRole("button", { name: /^Emitir factura · 21 400 Kz/ }).click();
  await p.getByRole("heading", { name: "Conta paga" }).waitFor();
  tl = await taloes(p);
  const f2 = sem(tl.at(-1) ?? "");
  ok(/FR AGT-SABOR-CT1\/2\b/.test(f2) && /5417000001/.test(f2) && /Kianda Comércio/.test(f2), "2.ª factura: n.º 2, com o NIF e o nome do cliente", f2.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 500));
  t = await texto(p);
  ok(/Pessoa 1 · Numerário/.test(t) && /Pessoa 2 · Multicaixa/.test(t) && /10 700 Kz/.test(t), "a conta paga mostra o que cada pessoa pagou", t.slice(0, 600));

  // Novo cliente com NIF mal escrito: não deixa emitir.
  await p.getByRole("button", { name: "Voltar à sala" }).click();
  await p.getByRole("heading", { name: "Sala" }).waitFor({ timeout: 15000 });
  t = await texto(p);
  ok(!/Neste aparelho/.test(t) && !/41 ·/.test(t), "na sala, a mesa 3 também ficou livre", t.slice(0, 500));
  await p.getByRole("button", { name: "Venda ao balcão" }).click();
  await p.waitForURL(/\/mesa\?l=/);
  await p.getByRole("tab", { name: "Bebidas" }).click();
  await p.getByRole("button", { name: /^Água 1,5 L/ }).click();
  await p.getByRole("button", { name: "Enviar para a cozinha" }).click();
  await p.getByText(/Talão impresso/).waitFor();
  await p.getByRole("button", { name: /^Cobrar/ }).click();
  await p.getByText("Transferência", { exact: true }).click();
  await p.getByRole("button", { name: "Factura com NIF" }).click();
  await p.getByLabel("NIF do cliente").fill("123");
  await p.getByLabel("Nome (pessoa ou empresa)").fill("Bento");
  t = await texto(p);
  ok(/não parece válido/.test(t) && (await p.getByRole("button", { name: /^Emitir factura/ }).isDisabled()), "NIF novo com formato errado: avisa e não emite");
  await p.getByLabel("NIF do cliente").fill("004512399LA041");
  await p.getByRole("button", { name: /^Emitir factura · 1 200 Kz/ }).click();
  await p.getByRole("heading", { name: "Conta paga" }).waitFor();
  t = await texto(p);
  ok(!/A mesa já está livre/.test(t) && new RegExp(`FR ${CODIGO}/3`).test(t), "venda ao balcão paga: n.º 3, sem falar de mesa");
  ok(!E.estado.chamadas.some((c) => c.fn === "pagar_contingencia"), "sem internet, nada chega à base (fica na fila)");

  // ── A ligação volta: envios e facturas chegam por ordem, com o hash encadeado.
  await E.offline(false);
  await p.evaluate(() => window.dispatchEvent(new Event("online")));
  for (let i = 0; i < 60 && E.estado.chamadas.filter((c) => c.fn === "pagar_contingencia").length < 3; i++) await espera(250);
  const ordem = E.estado.chamadas.filter((c) => c.fn === "pedido_sem_rede" || c.fn === "pagar_contingencia").map((c) => c.fn === "pedido_sem_rede" ? "pedido" : `pagar${c.args.p_numero}`);
  ok(ordem.join(",") === "pedido,pagar1,pagar2,pedido,pagar3", "a fila envia pela ordem em que foi feito (artigos antes da factura da conta)", ordem.join(","));
  const pagos = E.estado.chamadas.filter((c) => c.fn === "pagar_contingencia").map((c) => c.args);
  let anterior = "0", hashOk = true;
  for (const a of pagos) {
    const h = createHash("sha256").update(`${a.p_data};FR ${CODIGO}/${a.p_numero};${Number(a.p_total).toFixed(2)};${anterior}`).digest("hex");
    if (h !== a.p_hash) hashOk = false;
    anterior = a.p_hash;
  }
  ok(hashOk, "cada factura leva o hash encadeado como a base o calcula");
  ok(pagos[0]?.p_total === 20200 && pagos[0].p_pagamentos.length === 1 && pagos[0].p_pagamentos[0].forma === "numerario" && !pagos[0].p_cliente_nif, "1.ª: 20 200,00 em numerário, consumidor final", JSON.stringify(pagos[0]));
  ok(pagos[1]?.p_pedido === PEDIDO_3 && pagos[1].p_total === 21400 && pagos[1].p_pagamentos.map((x) => `${x.forma}:${x.valor}`).join() === "numerario:10700,multicaixa:10700" && pagos[1].p_cliente_nif === "5417000001", "2.ª: pedido da mesa 3, dividida, com o NIF do cliente", JSON.stringify(pagos[1]));
  ok(pagos[2]?.p_cliente_nif === "004512399LA041" && pagos[2].p_cliente_nome === "Bento" && pagos[2].p_linhas[0].isencao === "M11", "3.ª: cliente novo e a água isenta (M11)", JSON.stringify(pagos[2]));
  ok(E.estado.chamadas.some((c) => c.fn === "contingencia_periodo"), "o período sem internet é comunicado ao BOSS");
  await p.goto(`${BASE}/sala`);
  await p.getByRole("heading", { name: "Sala" }).waitFor();
  await espera(1000);
  t = await texto(p);
  ok(!/Balcão neste aparelho/.test(t), "depois de chegar, as contas pagas saem do aparelho", t.slice(0, 400));

  // ── Computador, modo escuro: a folha de cobrar.
  const C = await contexto(browser, { escuro: true, largura: 1280 });
  const pc = await C.ctx.newPage();
  await prepararComInternet(C, pc);
  await C.offline(true);
  await pc.goto(`${BASE}/sala`);
  await pc.getByRole("heading", { name: "Sala" }).waitFor({ timeout: 15000 });
  await pc.getByRole("button", { name: /^3\b/ }).click();
  await pc.getByText("Já no BOSS").waitFor();
  await foto(pc, "06-mesa-computador-escuro");
  await pc.getByRole("button", { name: /^Cobrar/ }).click();
  await pc.getByText("Multicaixa", { exact: true }).click();
  await foto(pc, "07-cobrar-computador-escuro");
  await pc.getByRole("button", { name: /^Emitir factura/ }).click();
  await pc.getByRole("heading", { name: "Conta paga" }).waitFor();
  await foto(pc, "08-conta-paga-computador-escuro");

  // ── Telemóvel, escuro.
  const D = await contexto(browser, { escuro: true });
  const pd = await D.ctx.newPage();
  await prepararComInternet(D, pd);
  await D.offline(true);
  await pd.goto(`${BASE}/sala`);
  await pd.getByRole("heading", { name: "Sala" }).waitFor({ timeout: 15000 });
  await pd.getByRole("button", { name: /^3\b/ }).click();
  await pd.getByText("Já no BOSS").waitFor();
  await pd.getByRole("button", { name: /^Cobrar/ }).click();
  await pd.getByRole("button", { name: "Factura com NIF" }).click();
  await pd.getByLabel("Cliente guardado").fill("ana");
  await foto(pd, "09-cobrar-telemovel-escuro");

  for (const X of [E, C, D]) if (X.estado.desconhecidas.size) console.log("  (funções sem resposta simulada:", [...X.estado.desconhecidas].join(", "), ")");
} finally {
  await browser.close();
}
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
