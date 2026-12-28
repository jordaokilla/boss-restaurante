// Provas no navegador do resumo impresso do fecho da caixa (pedido do Jordão, 28/12/2026), com a base simulada.
// Ao fechar, o ecrã mostra «Imprimir o resumo» e, no computador, manda imprimir logo o talão (restaurante.caixa_relatorio);
// em Gestão › Fecho do dia, quem gere reimprime cada fecho. O talão leva abertura, fecho, total, pedidos, formas de
// pagamento, gaveta, anulações e contas por pagar, na largura da casa (80 ou 58 mm).
// Uso: npx next build && npx next start -p 3100; depois: node base-de-testes/provas_fecho_resumo.mjs <pasta-capturas>
// Não toca em nenhuma base: o navegador recebe as respostas deste ficheiro.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { fixtures } from "./sem-rede/dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-restaurante-fecho-resumo";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (sub) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.x`;
const limpo = (s) => s.replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();

const CAIXA = {
  id: "88888888-0000-4000-8000-000000000001", fundo: 20000,
  aberta_em: "2026-12-28T07:05:00Z", aberta_por: "Marta Caixa", fechada_em: "2026-12-28T22:41:00Z", fechada_por: "Marta Caixa",
  fundo_esperado: null, diferenca_abertura: null, nota_abertura: null,
  saidas: [{ id: "s1", tipo: "saida", valor: 3500, motivo: "Gelo e carvão", quando: "2026-12-28T10:12:00Z", por: "Marta Caixa", anulada_em: null }],
  saidas_total: 3500, entradas_total: 0, contado: 148400, nota: null, deixado: null, levado: 148400,
  numerario: 132099.98, esperado: 148599.98, diferenca: -199.98, resumo: {}, recusadas: [],
};
const relatorio = (largura) => ({
  casa: "O Tronco Talatona", empresa: "TA FISH, LDA", largura_talao: largura, caixa: CAIXA,
  facturas: 14, pedidos: 13, total: 189099.98, por_forma: { numerario: 132099.98, multicaixa: 57000 },
  artigos: [{ nome: "Bife à casa", quantidade: 6, total: 66000 }, { nome: "Cuca 33 cl", quantidade: 24, total: 24000 }],
  conta_quarto: { contas: 0, total: 0 },
  anulacoes: [{ id: "a", onde: "Mesa 5", artigo: "Calulu de peixe", quantidade: 1, valor: 8000, motivo: "Cliente desistiu", por: "João Empregado", quando: "2026-12-28T19:00:00Z" }],
  abertas: [{ pedido: "p", onde: "Mesa 1", total: 18500, aberto_em: "2026-12-28T21:00:00Z", aberto_por: "Gil Gerente" }], abertas_total: 18500, numerario_fora_caixa: 0,
});

async function abrir(browser, papel, { escuro = false, largura = 390, talao = 80 } = {}) {
  const gere = papel === "gerente";
  const F = fixtures(papel);
  if (F.eu.restaurante) F.eu.restaurante.largura_talao = talao;
  const emCurso = { ...CAIXA, id: "88888888-0000-4000-8000-000000000002", fechada_em: null, fechada_por: null, contado: null, levado: null, numerario: undefined, esperado: undefined, diferenca: undefined };
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: `${papel}@rest.teste`, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const sessao = { access_token: jwt(user.id), refresh_token: "r", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: 4102444800, user };
  await ctx.addInitScript((s) => localStorage.setItem("boss-restaurante", s), JSON.stringify(sessao));
  // Guarda o HTML de cada moldura de impressão (o talão que iria para a impressora).
  await ctx.addInitScript(() => {
    window.__impressos = [];
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.tagName === "IFRAME" && n.srcdoc) window.__impressos.push(n.srcdoc); })))
      .observe(document, { childList: true, subtree: true });
  });
  const pedidos = [];
  await ctx.route(`${SB}/**`, async (route) => {
    const url = new URL(route.request().url());
    const json = (d) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname === "/auth/v1/health") return json({ name: "GoTrue" });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/auth/v1/")) return json(sessao);
    const rpc = url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1];
    if (rpc) pedidos.push({ rpc, corpo: route.request().postData() });
    switch (rpc) {
      case "eu": return json(F.eu);
      case "caixa": return json({ gere, pode_caixa: true, aberta: emCurso, ultima: null });
      case "caixa_fechar": return json(CAIXA);
      case "caixa_relatorio": return json(relatorio(talao));
      case "caixa_fechos": return json([CAIXA]);
      case "fecho_do_dia": return json({ dia: "2026-12-28", contas: 13, facturas: 14, total: 189099.98, divididas: 0, separadas: 0, por_forma: { numerario: 132099.98, multicaixa: 57000 }, anulacoes: 1 });
      default: return json([]);
    }
  });
  const pagina = await ctx.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => erros.push(e.message));
  return { ctx, pagina, erros, pedidos };
}

async function fechar(pagina) {
  await pagina.goto(`${BASE}/caixa`);
  await pagina.getByLabel("Dinheiro contado (Kz)").fill("148 400");
  await pagina.getByRole("button", { name: "Fechar a caixa" }).click();
  await pagina.getByRole("button", { name: "Sim, fechar a caixa" }).click();
  await pagina.getByText("Caixa fechada", { exact: true }).waitFor();
}
const impressos = (p) => p.evaluate(() => window.__impressos);

const browser = await chromium.launch();
try {
  // ── No computador: ao fechar, o resumo vai logo para a impressora, e o botão fica para imprimir outra vez.
  const C = await abrir(browser, "empregado", { largura: 1280 });
  await fechar(C.pagina);
  await C.pagina.waitForFunction(() => window.__impressos.length > 0, null, { timeout: 8000 }).catch(() => undefined);
  let papel = await impressos(C.pagina);
  ok(papel.length === 1, "computador: ao fechar a caixa, o resumo sai logo na impressora", String(papel.length));
  const t = limpo((papel[0] ?? "").replace(/<[^>]+>/g, " "));
  for (const [nome, re] of [
    ["título", /FECHO DE CAIXA/], ["abertura", /Abertura 28\/12 às 08h05/], ["quem abriu", /Aberta por Marta Caixa/],
    ["fecho", /Fecho 28\/12 às 23h41/], ["total vendido", /Total vendido 189 099,98 Kz/], ["número de pedidos", /Pedidos pagos 13/],
    ["formas de pagamento", /Numerário 132 099,98 Kz Multicaixa 57 000 Kz/], ["fundo", /Fundo inicial 20 000 Kz/],
    ["esperado e contado", /Esperado na gaveta 148 599,98 Kz Contado 148 400 Kz/], ["diferença", /Diferença Falta 199,98 Kz/],
    ["anulações", /Artigos anulados 1 · 8 000 Kz/], ["contas por pagar", /Contas por pagar ao fechar 1 · 18 500 Kz/],
    ["assinaturas", /Caixa Gerente/], ["não é factura", /não serve de factura/],
  ]) ok(re.test(t), `  o talão traz: ${nome}`, t.slice(0, 600));
  ok(/size: 80mm/.test(papel[0] ?? ""), "  na largura da casa (80 mm)");
  ok(C.pedidos.some((p) => p.rpc === "caixa_relatorio" && p.corpo?.includes(CAIXA.id)), "  pede o relatório da caixa que acabou de fechar");
  await C.pagina.screenshot({ path: `${PASTA}/01-fechada-computador.png` });
  await C.pagina.getByRole("button", { name: "Imprimir o resumo" }).click();
  await C.pagina.waitForFunction(() => window.__impressos.length > 1, null, { timeout: 8000 }).catch(() => undefined);
  ok((await impressos(C.pagina)).length === 2, "  «Imprimir o resumo» imprime outra vez");
  ok(C.erros.length === 0, "  sem erros na página", C.erros.join("; "));
  writeFileSync(`${PASTA}/talao-80.html`, papel[0] ?? "");
  await C.ctx.close();

  // ── Casa com talão de 58 mm.
  const P = await abrir(browser, "empregado", { largura: 1280, talao: 58 });
  await fechar(P.pagina);
  await P.pagina.waitForFunction(() => window.__impressos.length > 0, null, { timeout: 8000 }).catch(() => undefined);
  papel = await impressos(P.pagina);
  ok(/size: 58mm/.test(papel[0] ?? ""), "casa com 58 mm: o resumo sai em 58 mm");
  writeFileSync(`${PASTA}/talao-58.html`, papel[0] ?? "");
  await P.ctx.close();

  // ── No telemóvel: não imprime sozinho (a partilha só abre com um toque); o botão está lá.
  const M = await abrir(browser, "empregado");
  await M.ctx.addInitScript(() => Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (Linux; Android 14) Mobile" }));
  await fechar(M.pagina);
  await M.pagina.waitForTimeout(800);
  const botao = M.pagina.getByRole("button", { name: "Imprimir o resumo" });
  ok(await botao.isVisible(), "telemóvel: depois de fechar aparece «Imprimir o resumo»");
  await M.pagina.screenshot({ path: `${PASTA}/02-fechada-390.png` });
  ok(M.erros.length === 0, "  sem erros na página", M.erros.join("; "));
  await M.ctx.close();

  const E = await abrir(browser, "empregado", { escuro: true });
  await fechar(E.pagina);
  await E.pagina.waitForTimeout(500);
  await E.pagina.screenshot({ path: `${PASTA}/03-fechada-390-escuro.png` });
  await E.ctx.close();

  // ── Gestão › Fecho do dia: quem gere reimprime um fecho antigo.
  const G = await abrir(browser, "gerente", { largura: 1280 });
  await G.pagina.goto(`${BASE}/gestao?t=fecho`);
  const historico = G.pagina.locator("section", { has: G.pagina.getByRole("heading", { name: "Fechos de caixa" }) });
  await historico.getByRole("button").first().click();
  await historico.getByRole("button", { name: "Imprimir o resumo" }).click();
  await G.pagina.waitForFunction(() => window.__impressos.length > 0, null, { timeout: 8000 }).catch(() => undefined);
  ok((await impressos(G.pagina)).some((h) => /FECHO DE CAIXA/.test(h)), "gerente, em Gestão: reimprime o resumo de um fecho");
  await G.pagina.screenshot({ path: `${PASTA}/04-gestao-computador.png` });
  ok(G.erros.length === 0, "  sem erros na página", G.erros.join("; "));
  await G.ctx.close();
} finally {
  await browser.close();
}
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
