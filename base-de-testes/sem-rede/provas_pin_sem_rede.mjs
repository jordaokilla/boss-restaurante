// Prova no navegador da entrada com PIN sem internet (lib/pinSemRede.ts, lib/sessao.tsx, Terminal.tsx), com a base
// simulada (dados.mjs) e a função `restaurante-pin` simulada. Não toca em nenhuma base.
// Uso: npm run build && npx next start -p 3100; depois: node base-de-testes/sem-rede/provas_pin_sem_rede.mjs <pasta-capturas>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fixtures } from "./dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-pin-sem-rede";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
function jwt(sub, exp) { const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"); return `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub, role: "authenticated", exp, aud: "authenticated" })}.x`; }

const F = fixtures("empregado");
const ANA = F.eu.user_id, CARLA = "66666666-0000-4000-8000-000000000009";
const TERMINAL = { segredo: "c".repeat(64), id: "88888888-0000-4000-8000-000000000001", nome: "Balcão", casa: "Sabor de Angola" };
const INFO = { id: TERMINAL.id, nome: "Balcão", casa: "Sabor de Angola", bloqueio_minutos: 0, bloquear_apos_pedido: false };

async function contexto(browser, { escuro = false, largura = 390 } = {}) {
  const estado = { semRede: false, chamadas: [], entradas: [] };
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  await ctx.addInitScript(([t]) => {
    if (!localStorage.getItem("boss-restaurante-terminal")) localStorage.setItem("boss-restaurante-terminal", t);
    window.print = () => {};
  }, [JSON.stringify(TERMINAL)]);
  await ctx.route(`${SB}/**`, async (route) => {
    if (estado.semRede) return route.abort("internetdisconnected");
    const url = new URL(route.request().url());
    const json = (d, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    let args = {}; try { args = JSON.parse(route.request().postData() || "{}"); } catch {}
    if (url.pathname === "/auth/v1/health") return json({ name: "GoTrue" });
    if (url.pathname.startsWith("/auth/v1/")) return json({}, 401);
    if (url.pathname === "/functions/v1/restaurante-pin") {
      estado.chamadas.push({ fn: `pin:${args.accao}`, args });
      if (args.accao === "nomes") return json({ terminal: INFO, pessoas: [{ id: ANA, nome: F.eu.nome }, { id: CARLA, nome: "Carla Domingos" }] });
      if (args.accao === "estado") return json({ bloqueio_minutos: 0, bloquear_apos_pedido: false });
      if (args.accao === "entrar") {
        estado.entradas.push(args);
        if (args.pin === "4831") return json({ sessao: { access_token: jwt(args.pessoa, Math.floor(Date.now() / 1000) + 3600), expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600 } });
        return json({ erro: "Não foi possível entrar. Confirme o PIN e tente de novo." });
      }
      return json({});
    }
    const m = url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/);
    if (!m) return json([]);
    const fn = m[1];
    estado.chamadas.push({ fn, args, auth: route.request().headers()["authorization"] ?? "" });
    switch (fn) {
      case "pin_sessao_actual": return json(true);
      case "pin_terminar_sessao": return json(null);
      case "eu": return json(F.eu);
      case "sala": return json(F.sala);
      case "menu": return json(F.menu);
      case "reservas": return json({ dia: new Date().toISOString().slice(0, 10), reservas: [] });
      case "fila": return json([]);
      default: return json(null);
    }
  });
  const offline = async (sim) => { estado.semRede = sim; };
  return { ctx, estado, offline };
}
const foto = (page, nome) => page.screenshot({ path: `${PASTA}/${nome}.png` });
const texto = (page) => page.evaluate(() => document.body.innerText);
const sessao = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("boss-restaurante-pin") ?? "null"));
async function pin(page, codigo) { for (const d of codigo) await page.getByRole("button", { name: d, exact: true }).click(); }

const browser = await chromium.launch();
try {
  const E = await contexto(browser);
  const p = await E.ctx.newPage();
  p.on("pageerror", (e) => console.log("  [erro na página]", e.message));

  // ── 1. Sem internet num aparelho que nunca leu a equipa: diz o que fazer.
  await E.offline(true);
  await p.goto(`${BASE}/entrar`);
  await p.getByText(/ainda não guardou a equipa/).waitFor({ timeout: 20000 });
  ok(true, "sem equipa guardada: explica que é preciso ligar uma vez com internet");

  // ── 2. Com internet: a equipa aparece e a Ana entra com o PIN (fica a chave no aparelho, nunca o PIN).
  await E.offline(false);
  await p.getByRole("button", { name: "Tentar de novo" }).click();
  await p.getByRole("button", { name: /João Manuel/ }).waitFor();
  await p.getByRole("button", { name: /João Manuel/ }).click();
  await pin(p, "4831");
  await p.getByRole("button", { name: /dar a vez/ }).first().waitFor({ timeout: 20000 });
  const chaves = await p.evaluate(() => localStorage.getItem("boss-restaurante-pin-local") ?? "");
  ok(chaves.includes(`"${"66666666-0000-4000-8000-000000000001"}"`) && !chaves.includes("4831"), "entrada com internet guarda a chave do PIN (sem o PIN em claro)", chaves.slice(0, 120));
  ok(!!(await p.evaluate(() => localStorage.getItem("boss-restaurante-equipa"))), "a equipa fica guardada no aparelho");
  await p.goto(`${BASE}/sala`);
  await p.getByRole("heading", { name: "Sala" }).waitFor();
  await espera(800);

  // ── 3. Trocar com internet, a internet cai, a aplicação abre do zero: a equipa aparece da cópia.
  await p.getByRole("button", { name: /dar a vez/ }).first().click();
  await p.getByText("Quem vai entrar?").waitFor();
  await E.offline(true);
  await p.goto(`${BASE}/entrar`);
  await p.getByText("Quem vai entrar?").waitFor();
  await p.getByText(/Sem internet\./).waitFor({ timeout: 20000 });
  let t = await texto(p);
  ok(/João Manuel/.test(t) && /Carla Domingos/.test(t), "sem internet: a equipa aparece da cópia", t.slice(0, 300));
  ok(/Precisa de internet/.test(t), "quem nunca entrou neste aparelho aparece com «Precisa de internet»");
  await foto(p, "p01-equipa-sem-internet-tel");

  // ── 4. Carla (sem chave): não entra e diz porquê.
  await p.getByRole("button", { name: /Carla Domingos/ }).click();
  t = await texto(p);
  ok(/o seu PIN ainda não ficou guardado neste aparelho/.test(t), "Carla sem chave: a mensagem diz para entrar uma vez com internet");
  await p.getByRole("button", { name: /voltar à equipa/ }).click();

  // ── 5. Ana: PIN errado conta tentativas; PIN certo entra sem internet.
  const entradasAntes = E.estado.entradas.length;
  await p.getByRole("button", { name: /João Manuel/ }).click();
  await pin(p, "1111");
  await p.getByText(/Faltam 4 tentativas/).waitFor();
  ok(true, "PIN errado sem internet: «Faltam 4 tentativas»");
  await foto(p, "p02-pin-errado-sem-internet-tel");
  await pin(p, "4831");
  await p.getByRole("button", { name: /dar a vez/ }).first().waitFor({ timeout: 20000 });
  await p.goto(`${BASE}/sala`);
  await p.getByRole("heading", { name: "Sala" }).waitFor({ timeout: 15000 });
  t = await texto(p);
  ok(/Sem internet/.test(t), "entrou sem internet: a sala abre da cópia, com a faixa", t.slice(0, 300));
  let s = await sessao(p);
  ok(s?.local === true && s?.bilhete?.access_token === "sem-rede", "a sessão é local (nada vai ao servidor com ela)", JSON.stringify(s)?.slice(0, 150));
  ok(E.estado.entradas.length === entradasAntes, "sem internet não houve pedidos de entrada ao servidor");
  await foto(p, "p03-sala-depois-de-entrar-sem-internet-tel");

  // ── 6. Recarregar sem internet mantém a sessão local.
  await p.reload();
  await p.getByRole("heading", { name: "Sala" }).waitFor({ timeout: 15000 });
  ok((await sessao(p))?.local === true, "recarregar sem internet: continua dentro");

  // ── 7. A internet volta, sem o PIN na memória (a página recarregou): volta à equipa a pedir o PIN.
  await E.offline(false);
  await p.getByText(/A internet voltou\. Entre de novo com o PIN/).waitFor({ timeout: 60000 });
  ok(true, "internet de volta depois de recarregar: pede o PIN outra vez para confirmar no servidor");
  await foto(p, "p04-internet-voltou-tel");

  // ── 8. Entrar sem internet e a internet volta SEM recarregar: confirma-se sozinha no servidor.
  await E.offline(true);
  await p.goto(`${BASE}/entrar`);
  await p.getByText(/Sem internet\./).waitFor({ timeout: 20000 });
  await p.getByRole("button", { name: /João Manuel/ }).click();
  await pin(p, "4831");
  await p.getByRole("button", { name: /dar a vez/ }).first().waitFor({ timeout: 20000 });
  ok((await sessao(p))?.local === true, "entrou de novo sem internet");
  const n = E.estado.entradas.length;
  await E.offline(false);
  for (let i = 0; i < 80 && (await sessao(p))?.local !== false; i++) await espera(500);
  s = await sessao(p);
  ok(s?.local === false && s?.bilhete?.access_token?.split(".").length === 3, "internet de volta: a sessão confirmou-se no servidor com o PIN da memória", JSON.stringify(s)?.slice(0, 150));
  ok(E.estado.entradas.length === n + 1 && E.estado.entradas.at(-1).pin === "4831", "a confirmação foi uma entrada normal na função do PIN");
  const comBilhete = E.estado.chamadas.filter((c) => c.fn === "eu").at(-1);
  ok(/^Bearer ey/.test(comBilhete?.auth ?? ""), "depois de confirmar, os pedidos levam o bilhete verdadeiro", comBilhete?.auth);

  // ── 9. Capturas noutros tamanhos.
  for (const [nome, opcoes] of [["p05-equipa-sem-internet-pc", { largura: 1280 }], ["p06-equipa-sem-internet-tel-escuro", { escuro: true }]]) {
    const X = await contexto(browser, opcoes);
    const q = await X.ctx.newPage();
    await q.goto(`${BASE}/entrar`);
    await q.getByRole("button", { name: /João Manuel/ }).waitFor();
    await q.evaluate(async () => {});
    // copia a chave e a equipa do primeiro aparelho
    const ls = await p.evaluate(() => ({ e: localStorage.getItem("boss-restaurante-equipa"), k: localStorage.getItem("boss-restaurante-pin-local"), f: localStorage.getItem("boss-restaurante-eu") }));
    await q.evaluate((ls) => { localStorage.setItem("boss-restaurante-equipa", ls.e); localStorage.setItem("boss-restaurante-pin-local", ls.k); if (ls.f) localStorage.setItem("boss-restaurante-eu", ls.f); }, ls);
    await X.offline(true);
    await q.reload();
    await q.getByText(/Sem internet\./).waitFor({ timeout: 20000 });
    await foto(q, nome);
    await X.ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`\n${passou} certas, ${falhou} erradas`);
process.exit(falhou ? 1 : 0);
