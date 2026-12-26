// Provas no navegador do resultado do fecho da caixa («Certo», «Falta», «Sobra»), com a base simulada: quem não gere nunca
// vê o resultado do último fecho, porque a base não lho envia (restaurante._caixa, com p_com_esperado a falso).
// Uso: npx next build && npx next start -p 3100; depois: node base-de-testes/provas_caixa_ecra.mjs <pasta-capturas>
// Não toca em nenhuma base: o navegador recebe as respostas deste ficheiro.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fixtures } from "./sem-rede/dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-restaurante-caixa";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (sub) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.x`;

/** Uma caixa fechada como `restaurante._caixa(c, p_com_esperado)` a devolve: sem `comEsperado`, o resultado não segue. */
function caixaFechada({ contado, esperado, nota = null }, comEsperado) {
  return {
    id: "88888888-0000-4000-8000-000000000001", fundo: 20000,
    aberta_em: "2026-12-24T08:00:00Z", aberta_por: "Maria Domingos", fechada_em: "2026-12-24T22:10:00Z", fechada_por: "João Manuel",
    fundo_esperado: null, diferenca_abertura: null, nota_abertura: null,
    saidas: [], saidas_total: 0, entradas_total: 0, contado, nota, deixado: null, levado: contado,
    ...(comEsperado ? { numerario: esperado - 20000, esperado, diferenca: contado - esperado, resumo: {}, recusadas: [] } : {}),
  };
}
const FALTA = { contado: 61500, esperado: 62000, nota: "Faltou troco numa mesa" };
const CERTA = { contado: 62000, esperado: 62000 };
const SOBRA = { contado: 62300, esperado: 62000 };

async function abrir(browser, papel, { fecho = FALTA, aberta = false, escuro = false, largura = 390 } = {}) {
  const gere = papel === "gerente";
  const F = fixtures(papel);
  if (gere) F.eu.nome = "Maria Domingos";
  const emCurso = { ...caixaFechada(FALTA, false), id: "88888888-0000-4000-8000-000000000002", fechada_em: null, fechada_por: null, contado: null, nota: null, levado: null };
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: `${papel}@rest.teste`, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const sessao = { access_token: jwt(user.id), refresh_token: "r", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: 4102444800, user };
  await ctx.addInitScript((s) => localStorage.setItem("boss-restaurante", s), JSON.stringify(sessao));
  await ctx.route(`${SB}/**`, async (route) => {
    const url = new URL(route.request().url());
    const json = (d) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname === "/auth/v1/health") return json({ name: "GoTrue" });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/auth/v1/")) return json(sessao);
    switch (url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1]) {
      case "eu": return json(F.eu);
      // restaurante.caixa: `ultima` leva o resultado só quando quem pede é gerente.
      case "caixa": return json({ gere, aberta: aberta ? emCurso : null, ultima: fecho && caixaFechada(fecho, gere) });
      // restaurante.caixa_fechar: quem acabou de contar recebe sempre o resultado.
      case "caixa_fechar": return json(caixaFechada(fecho, true));
      // restaurante.caixa_fechos: só para gerentes, sempre com o resultado.
      case "caixa_fechos": return json([caixaFechada(FALTA, true), { ...caixaFechada(CERTA, true), id: "88888888-0000-4000-8000-000000000003" }]);
      case "fecho_do_dia": return json({ dia: "2026-12-24", contas: 6, facturas: 6, total: 84000, divididas: 0, separadas: 0, por_forma: { numerario: 42000, multicaixa: 42000 }, anulacoes: 0 });
      default: return json([]);
    }
  });
  const pagina = await ctx.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => erros.push(e.message));
  return { ctx, pagina, erros };
}

const limpo = (s) => s.replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
const RESULTADO = /Certo|Falta|Sobra/;
/** O texto do cartão «Último fecho», ou nulo se não estiver no ecrã. */
async function ultimoFecho(pagina) {
  await pagina.goto(`${BASE}/caixa`);
  await pagina.getByRole("heading", { name: "A caixa está fechada" }).waitFor();
  const cartao = pagina.locator("section", { has: pagina.getByRole("heading", { name: "Último fecho" }) });
  return (await cartao.count()) ? limpo(await cartao.innerText()) : null;
}

const browser = await chromium.launch();
try {
  // ── O empregado de mesa: quando foi fechada e por quem, e mais nada.
  for (const [nome, fecho] of [["faltou dinheiro", FALTA], ["sobrou dinheiro", SOBRA], ["a contagem estava certa", CERTA]]) {
    const E = await abrir(browser, "empregado", { fecho });
    const t = await ultimoFecho(E.pagina);
    ok(t === "Último fecho 24/12 às 23h10, por João Manuel.", `empregado, quando ${nome}: o último fecho só diz quando e por quem`, t);
    if (fecho === FALTA) await E.pagina.screenshot({ path: `${PASTA}/01-empregado-390.png` });
    ok(E.erros.length === 0, "  sem erros na página", E.erros.join("; "));
    await E.ctx.close();
  }

  // ── Quem gere continua a ver o resultado e a nota.
  for (const [fecho, esperado] of [[FALTA, "Falta 500 Kz"], [SOBRA, "Sobra 300 Kz"], [CERTA, "Certo"]]) {
    const G = await abrir(browser, "gerente", { fecho });
    const t = await ultimoFecho(G.pagina);
    ok(t === `Último fecho ${esperado} 24/12 às 23h10, por João Manuel.${fecho.nota ? ` «${fecho.nota}»` : ""}`, `gerente: o último fecho diz «${esperado}»`, t);
    if (fecho === FALTA) await G.pagina.screenshot({ path: `${PASTA}/02-gerente-390.png` });
    ok(G.erros.length === 0, "  sem erros na página", G.erros.join("; "));
    await G.ctx.close();
  }

  // ── Casa que ainda não fechou nenhuma caixa: sem cartão.
  const N = await abrir(browser, "empregado", { fecho: null });
  ok((await ultimoFecho(N.pagina)) === null, "sem fechos anteriores, o cartão não aparece");
  await N.ctx.close();

  // ── Logo depois de fechar, quem contou vê o resultado, mesmo sem gerir (a base envia-o em caixa_fechar).
  const F = await abrir(browser, "empregado", { aberta: true });
  await F.pagina.goto(`${BASE}/caixa`);
  await F.pagina.getByLabel("Dinheiro contado (Kz)").fill("61 500");
  await F.pagina.getByRole("button", { name: "Fechar a caixa" }).click();
  await F.pagina.getByRole("button", { name: "Sim, fechar a caixa" }).click();
  await F.pagina.getByText("Caixa fechada", { exact: true }).waitFor();
  let t = limpo(await F.pagina.locator("main").innerText());
  ok(/Falta 500 Kz/.test(t) && /Esperado na gaveta 62 000 Kz/.test(t), "empregado que acaba de fechar: vê «Falta 500 Kz» e o esperado", t);
  await F.pagina.screenshot({ path: `${PASTA}/03-empregado-acabou-de-fechar-390.png` });
  await F.pagina.getByRole("button", { name: "Concluído" }).click();
  await F.ctx.close();

  // ── Gestão › Fecho do dia: o histórico, só para quem gere, com o resultado de cada fecho.
  const H = await abrir(browser, "gerente");
  await H.pagina.goto(`${BASE}/gestao?t=fecho`);
  const historico = H.pagina.locator("section", { has: H.pagina.getByRole("heading", { name: "Fechos de caixa" }) });
  await historico.getByRole("button").first().waitFor();
  const linhas = (await historico.getByRole("button").allInnerTexts()).map(limpo);
  ok(linhas.length === 2 && /Falta 500 Kz$/.test(linhas[0]) && /Certo$/.test(linhas[1]), "gerente, em Gestão: cada fecho com o seu resultado", JSON.stringify(linhas));
  await H.ctx.close();

  // ── Capturas no computador e no tema escuro, para ver.
  for (const [papel, n] of [["empregado", "04"], ["gerente", "05"]]) {
    for (const [nome, opcoes] of [["390-escuro", { escuro: true }], ["computador", { largura: 1280 }]]) {
      const V = await abrir(browser, papel, opcoes);
      t = await ultimoFecho(V.pagina);
      ok(RESULTADO.test(t) === (papel === "gerente"), `${papel}, ${nome}: ${papel === "gerente" ? "com" : "sem"} resultado`, t);
      await V.pagina.screenshot({ path: `${PASTA}/${n}-${papel}-${nome}.png` });
      await V.ctx.close();
    }
  }
} finally {
  await browser.close();
}
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
