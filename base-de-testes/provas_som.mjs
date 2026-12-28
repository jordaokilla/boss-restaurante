// Provas no navegador do som dos avisos, com a base simulada: a faixa «Ligar o som», e que chamar, pedir a conta,
// pedido do cliente e prontos tocam (contando as notas que o navegador toca), também fora do ecrã da sala.
// Uso: npx next build && npx next start -p 3100; depois: node base-de-testes/provas_som.mjs <pasta-capturas>
// Não toca em nenhuma base: o navegador recebe as respostas deste ficheiro.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fixtures, PEDIDO_3 } from "./sem-rede/dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-restaurante-som";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (sub) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.x`;

async function abrir(browser, papel, { escuro = false, largura = 390 } = {}) {
  const F = fixtures(papel);
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 1, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: `${papel}@rest.teste`, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const sessao = { access_token: jwt(user.id), refresh_token: "r", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: 4102444800, user };
  await ctx.addInitScript((s) => localStorage.setItem("boss-restaurante", s), JSON.stringify(sessao));
  // Conta as notas tocadas: cada oscilador iniciado fica em window.__notas com a frequência.
  await ctx.addInitScript(() => {
    window.__notas = [];
    const criar = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const o = criar.call(this);
      const start = o.start.bind(o);
      o.start = (...a) => { window.__notas.push(o.frequency.value); return start(...a); };
      return o;
    };
  });
  const estado = { sala: F.sala };
  await ctx.route(`${SB}/**`, async (route) => {
    const url = new URL(route.request().url());
    const json = (d) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname === "/auth/v1/health") return json({ name: "GoTrue" });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/auth/v1/")) return json(sessao);
    switch (url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1]) {
      case "eu": return json(F.eu);
      case "sala": return json(estado.sala);
      case "caixa": return json({ gere: false, aberta: null, ultima: null });
      case "fila": return json([]);
      case "reservas": return json({ reservas: [] });
      default: return json([]);
    }
  });
  const pagina = await ctx.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => { erros.push(e.message); console.log("ERRO", e.message, e.stack?.slice(0, 600)); });
  pagina.on("console", (m) => m.type() === "error" && console.log("CONSOLA", m.text().slice(0, 400)));
  /** Muda o pedido da mesa 3 e faz a aplicação reler (como ao voltar ao ecrã). */
  const mudarMesa3 = async (m) => {
    const mesas = estado.sala.areas[0].mesas;
    const i = mesas.findIndex((x) => x.pedido?.id === PEDIDO_3);
    estado.sala = structuredClone(estado.sala);
    Object.assign(estado.sala.areas[0].mesas[i].pedido, m);
    await pagina.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await pagina.waitForTimeout(900);
  };
  const notas = () => pagina.evaluate(() => window.__notas.length);
  return { ctx, pagina, erros, mudarMesa3, notas };
}

const FAIXA = "O som dos avisos está desligado";
const browser = await chromium.launch();
try {
  const E = await abrir(browser, "empregado");
  await E.pagina.goto(`${BASE}/sala`);
  await E.pagina.getByText("Esplanada").first().waitFor();
  ok(await E.pagina.getByText(FAIXA).isVisible(), "ao abrir, a faixa «Ligar o som» aparece");
  await E.pagina.screenshot({ path: `${PASTA}/01-sala-som-desligado-390.png` });
  await E.pagina.getByRole("button", { name: "Ligar o som" }).click();
  await E.pagina.waitForTimeout(400);
  ok(!(await E.pagina.getByText(FAIXA).isVisible()), "depois de «Ligar o som», a faixa sai");
  ok((await E.notas()) > 0, "«Ligar o som» toca um aviso de prova");
  await E.pagina.waitForTimeout(2200);

  for (const [nome, m] of [
    ["o cliente chama o empregado", { chamada_em: new Date().toISOString() }],
    ["o cliente pede a conta", { estado: "conta_pedida", conta_pedida_em: new Date().toISOString() }],
    ["o cliente pede pelo QR", { por_confirmar: 2 }],
    ["há um artigo pronto", { prontos: 1 }],
  ]) {
    const antes = await E.notas();
    await E.mudarMesa3(m);
    ok((await E.notas()) - antes >= 4, `na sala: toca quando ${nome}`, `${(await E.notas()) - antes} notas`);
    await E.pagina.waitForTimeout(2200);
  }
  const antes = await E.notas();
  await E.mudarMesa3({});
  ok((await E.notas()) === antes, "sem nada novo, não toca");
  await E.pagina.screenshot({ path: `${PASTA}/02-sala-som-ligado-390.png` });

  // Fora da sala (nas reservas), a vigia continua a ouvir as mesas.
  await E.pagina.getByRole("link", { name: "Reservas" }).click();
  await E.pagina.waitForURL(/reservas/);
  await E.pagina.waitForTimeout(1200);
  const r0 = await E.notas();
  await E.mudarMesa3({ chamada_em: new Date(Date.now() + 1000).toISOString() });
  ok((await E.notas()) - r0 >= 4, "nas reservas: toca quando o cliente chama", `${(await E.notas()) - r0} notas`);
  ok(E.erros.length === 0, "sem erros na página", E.erros.join("; "));
  await E.ctx.close();

  // A cozinha também vê a faixa.
  const C = await abrir(browser, "cozinha");
  await C.pagina.goto(`${BASE}/estacao?id=c0c0c0c0-0000-4000-8000-000000000001`);
  await C.pagina.getByText(FAIXA).waitFor();
  ok(true, "na cozinha, a faixa «Ligar o som» aparece");
  await C.pagina.screenshot({ path: `${PASTA}/03-cozinha-som-desligado-390.png` });
  await C.ctx.close();

  for (const [nome, opcoes] of [["390-escuro", { escuro: true }], ["computador", { largura: 1280 }]]) {
    const V = await abrir(browser, "empregado", opcoes);
    await V.pagina.goto(`${BASE}/sala`);
    await V.pagina.getByText(FAIXA).waitFor();
    await V.pagina.screenshot({ path: `${PASTA}/04-sala-som-desligado-${nome}.png` });
    await V.ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
