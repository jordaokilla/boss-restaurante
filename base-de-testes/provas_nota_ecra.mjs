// Provas no navegador do botão «Nota» no pedido do cliente por confirmar: o empregado junta o que combinou com o cliente
// («mal passada») antes de confirmar e enviar à cozinha. Base simulada: não toca em nenhuma base.
// Uso: npx next build && npx next start -p 3100; depois: node base-de-testes/provas_nota_ecra.mjs <pasta-capturas>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fixtures, artigo, ESTACOES, PEDIDO_3 } from "./sem-rede/dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-restaurante-nota";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (sub) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.x`;
const [COZ, BAR] = ESTACOES.map((e) => e.id);

async function abrir(browser, { escuro = false, largura = 390 } = {}) {
  const F = fixtures("empregado");
  const p = F.pedidos[PEDIDO_3];
  const desde = p.aberto_em;
  p.por_confirmar = 3;
  p.linhas.push(
    { id: "c1", product_id: artigo("Bife à casa").product_id, nome: "Bife à casa", quantidade: 2, nota: "Sem cebola", preco: 11000, estado: "por_confirmar", origem: "cliente", estacao_id: COZ, facturada: 0, criado_em: desde, anulado_motivo: null },
    { id: "c2", product_id: artigo("Calulu de peixe").product_id, nome: "Calulu de peixe", quantidade: 1, nota: null, preco: 8000, estado: "por_confirmar", origem: "cliente", estacao_id: COZ, facturada: 0, criado_em: desde, anulado_motivo: null },
    { id: "c3", product_id: artigo("Sumo de múcua").product_id, nome: "Sumo de múcua", quantidade: 2, nota: null, preco: 2000, estado: "por_confirmar", origem: "cliente", estacao_id: BAR, facturada: 0, criado_em: desde, anulado_motivo: null },
  );
  const chamadas = [];
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 1, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: "empregado@rest.teste", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const sessao = { access_token: jwt(user.id), refresh_token: "r", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: 4102444800, user };
  await ctx.addInitScript((s) => localStorage.setItem("boss-restaurante", s), JSON.stringify(sessao));
  await ctx.route(`${SB}/**`, async (route) => {
    const url = new URL(route.request().url());
    const json = (d) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname === "/auth/v1/health") return json({ name: "GoTrue" });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/auth/v1/")) return json(sessao);
    const fn = url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1];
    const corpo = route.request().postDataJSON?.() ?? null;
    if (fn) chamadas.push({ fn, corpo });
    switch (fn) {
      case "eu": return json(F.eu);
      case "sala": return json(F.sala);
      case "menu": return json(F.menu);
      case "pedido": return json(p);
      case "nota_linha": {
        const l = p.linhas.find((x) => x.id === corpo.p_linha);
        if (corpo.p_nota === "erro") return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: "Este artigo já foi enviado: a nota já não se pode mudar. Avise a cozinha ou o bar de viva voz." }), headers: { "access-control-allow-origin": "*" } });
        l.nota = corpo.p_nota.trim() || null;
        return json(null);
      }
      default: return json([]);
    }
  });
  const pagina = await ctx.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => erros.push(e.message));
  await pagina.goto(`${BASE}/mesa?p=${PEDIDO_3}`);
  await pagina.getByText("Pedido do cliente por confirmar").waitFor();
  return { ctx, pagina, erros, chamadas, p };
}

const browser = await chromium.launch();
try {
  for (const [sufixo, op] of [["tel", {}], ["tel-escuro", { escuro: true }], ["pc", { largura: 1280 }]]) {
    const { ctx, pagina, erros, chamadas, p } = await abrir(browser, op);
    const caixa = pagina.locator("section[aria-label='Pedido do cliente por confirmar']");
    await caixa.screenshot({ path: `${PASTA}/01-pedido-do-cliente-${sufixo}.png` });
    if (sufixo !== "tel") { await pagina.screenshot({ path: `${PASTA}/00-mesa-${sufixo}.png` }); }
    const botoes = caixa.getByRole("button", { name: /nota/i });
    ok(await botoes.count() === 3, `${sufixo}: um botão «Nota» por artigo`);
    const caixaBox = await caixa.boundingBox();
    const sobra = await pagina.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(sobra <= 0, `${sufixo}: sem scroll horizontal`, String(sobra));
    await caixa.getByRole("button", { name: "Mudar a nota de Bife à casa" }).click();
    const campo = pagina.getByLabel("Nota para a cozinha");
    await campo.waitFor();
    ok(await campo.inputValue() === "Sem cebola", `${sufixo}: a nota do cliente aparece no campo`);
    await pagina.screenshot({ path: `${PASTA}/02-nota-aberta-${sufixo}.png` });
    await campo.fill("Sem cebola, mal passada");
    await pagina.getByRole("button", { name: "Guardar nota" }).click();
    await caixa.getByText("Sem cebola, mal passada").waitFor();
    const c = chamadas.find((x) => x.fn === "nota_linha");
    ok(c?.corpo.p_linha === "c1" && c?.corpo.p_nota === "Sem cebola, mal passada", `${sufixo}: guarda só a nota na base`, JSON.stringify(c));
    ok(p.linhas.find((l) => l.id === "c1").quantidade === 2, `${sufixo}: a quantidade não muda`);
    await caixa.screenshot({ path: `${PASTA}/03-nota-guardada-${sufixo}.png` });
    // Bebida: o rótulo é do bar. E um erro da base aparece no ecrã.
    await caixa.getByRole("button", { name: "Juntar uma nota a Sumo de múcua" }).click();
    const bar = pagina.getByLabel("Nota para o bar");
    await bar.waitFor();
    ok(await bar.inputValue() === "", `${sufixo}: bebida sem nota abre o campo vazio, rótulo do bar`);
    await bar.fill("erro");
    await pagina.getByRole("button", { name: "Guardar nota" }).click();
    await pagina.getByRole("alert").filter({ hasText: "já foi enviado" }).waitFor();
    await pagina.screenshot({ path: `${PASTA}/04-erro-${sufixo}.png` });
    ok(await pagina.getByRole("button", { name: "Guardar nota" }).isEnabled(), `${sufixo}: depois do erro pode tentar outra vez`);
    ok(true, `${sufixo}: o erro da base aparece na folha`);
    ok(erros.length === 0, `${sufixo}: sem erros na página`, erros.join(" | "));
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
