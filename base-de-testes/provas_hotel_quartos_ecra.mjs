// Provas no navegador de Gestão › Definições › «Conta do quarto» (restaurante.hotel_dos_quartos e _escolher), com a base simulada.
// Uso: npx next build && npx next start -p 3100; depois: node base-de-testes/provas_hotel_quartos_ecra.mjs <pasta-capturas>
// Não toca em nenhuma base: o navegador recebe as respostas deste ficheiro.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fixtures } from "./sem-rede/dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-hotel-quartos";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (sub) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.x`;

const H1 = "aaaaaaaa-0000-4000-8000-000000000001", H2 = "aaaaaaaa-0000-4000-8000-000000000002";
const HOTEIS = [{ id: H1, nome: "Hotel Kianda", casa: "Hotel da Ilha", quartos: 24 }, { id: H2, nome: "Hotel Kianda", casa: "Hotel do Lubango", quartos: 1 }];
const est = (como, ligado, escolhido, hoteis) => ({ ligado, como, escolhido, hoteis });
const POR_ESCOLHER = est(null, null, null, HOTEIS);

async function abrir(browser, { estado, gere = true, falhaLer = false, falhaEscolher = null, escuro = false, largura = 390 }) {
  const F = fixtures("gerente");
  F.eu.nome = "Maria Domingos";
  F.eu.gere_empresa = gere;
  const pedidos = [];
  let actual = estado;
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: "gerente@rest.teste", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const sessao = { access_token: jwt(user.id), refresh_token: "r", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: 4102444800, user };
  await ctx.addInitScript((s) => localStorage.setItem("boss-restaurante", s), JSON.stringify(sessao));
  await ctx.route(`${SB}/**`, async (route) => {
    const url = new URL(route.request().url());
    const json = (d, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname === "/auth/v1/health") return json({ name: "GoTrue" });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/auth/v1/")) return json(sessao);
    switch (url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1]) {
      case "eu": return json(F.eu);
      case "hotel_dos_quartos":
        // Base antiga (sem a função) ou recusa: o PostgREST responde com erro.
        if (falhaLer) return json({ code: "PGRST202", message: "Could not find the function" }, 404);
        return json(actual);
      case "hotel_dos_quartos_escolher": {
        const corpo = JSON.parse(route.request().postData() || "{}");
        pedidos.push(corpo);
        if (falhaEscolher) return json({ code: "42501", message: falhaEscolher }, 403);
        const h = corpo.p_hotel;
        actual = h ? est("escolhido", h, h, HOTEIS) : est(null, null, null, HOTEIS);
        return json(actual);
      }
      default: return json([]);
    }
  });
  const pagina = await ctx.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => erros.push(e.message));
  await pagina.goto(`${BASE}/gestao?t=definicoes`);
  await pagina.getByText("Largura do talão").waitFor();
  await pagina.waitForTimeout(400);
  return { ctx, pagina, erros, pedidos };
}
const limpo = (s) => s.replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
const cartao = (p) => p.locator(".card", { has: p.getByText("Conta do quarto", { exact: true }) });
async function texto(p) { const c = cartao(p); return (await c.count()) ? limpo(await c.innerText()) : null; }
const foto = (p, nome) => p.screenshot({ path: `${PASTA}/${nome}.png`, fullPage: true });

const browser = await chromium.launch();
try {
  // 1. Dois hotéis, nenhum na mesma casa, nada escolhido: aviso e escolha.
  {
    const E = await abrir(browser, { estado: POR_ESCOLHER });
    const t = await texto(E.pagina);
    ok(t && t.includes("mais de um hotel"), "por escolher: pede a escolha", t);
    ok(t && t.includes("não aparece no fecho"), "por escolher: avisa que o botão não aparece", t);
    ok(t && t.includes("Hotel da Ilha") && t.includes("Hotel do Lubango"), "mostra o estabelecimento de cada hotel (nomes iguais)", t);
    ok(t && t.includes("24 quartos") && t.includes("1 quarto"), "quartos no singular e no plural", t);
    ok(!t?.includes("Tirar a escolha"), "sem escolha, não há «Tirar a escolha»");
    await foto(E.pagina, "1-por-escolher-m");
    await E.pagina.getByText("Hotel do Lubango").click();
    await E.pagina.getByText("Tirar a escolha").waitFor();
    ok(E.pedidos.length === 1 && E.pedidos[0].p_hotel === H2, "escolher envia o hotel certo", JSON.stringify(E.pedidos));
    const t2 = await texto(E.pagina);
    ok(t2.includes("vão para Hotel Kianda (Hotel do Lubango)") && !t2.includes("não aparece no fecho"), "depois de escolher: diz para onde vão, sem aviso", t2);
    ok(await E.pagina.locator('input[name="hotel-dos-quartos"]').nth(1).isChecked(), "o escolhido fica marcado");
    await foto(E.pagina, "2-escolhido-m");
    await E.pagina.getByText("Tirar a escolha").click();
    await E.pagina.getByText("não aparece no fecho").waitFor();
    ok(E.pedidos.length === 2 && E.pedidos[1].p_hotel === null, "tirar a escolha envia nulo", JSON.stringify(E.pedidos));
    ok(E.erros.length === 0, "sem erros na página", E.erros.join(" | "));
    await E.ctx.close();
  }
  // 2. Hotel da mesma casa: só informa.
  {
    const E = await abrir(browser, { estado: est("mesma_casa", H1, null, HOTEIS) });
    const t = await texto(E.pagina);
    ok(t && t.includes("o hotel deste estabelecimento") && !(await E.pagina.locator('input[name="hotel-dos-quartos"]').count()), "mesma casa: só informa, sem escolha", t);
    await foto(E.pagina, "3-mesma-casa-m");
    await E.ctx.close();
  }
  // 3. Hotel da mesma casa ainda sem quartos (não vem na lista): diz «o hotel deste estabelecimento».
  {
    const E = await abrir(browser, { estado: est("mesma_casa", "bbbbbbbb-0000-4000-8000-000000000009", null, []) });
    const t = await texto(E.pagina);
    ok(t && t.includes("para o hotel deste estabelecimento, que ainda não tem quartos activos.") && t.split("deste estabelecimento").length === 2, "mesma casa sem quartos: informa sem repetir", t);
    ok(t && t.includes("Enquanto não tiver quartos"), "mesma casa sem quartos: avisa que o botão não aparece", t);
    await E.ctx.close();
  }
  // 3b. Hotel da mesma casa com uma escolha antiga por baixo: pode tirar-se.
  {
    const E = await abrir(browser, { estado: est("mesma_casa", H1, H2, HOTEIS) });
    await E.pagina.getByText("Tirar a escolha antiga").click();
    await E.pagina.waitForTimeout(300);
    ok(E.pedidos.length === 1 && E.pedidos[0].p_hotel === null, "mesma casa: «Tirar a escolha antiga» envia nulo", JSON.stringify(E.pedidos));
    await E.ctx.close();
  }
  // 3c. Hotel escolhido que já não tem quartos (não vem na lista): não diz «deste estabelecimento».
  {
    const X = "cccccccc-0000-4000-8000-000000000003";
    const E = await abrir(browser, { estado: est("escolhido", X, X, HOTEIS) });
    const t = await texto(E.pagina);
    ok(t && t.includes("O hotel escolhido já não tem quartos activos.") && !t.includes("deste estabelecimento"), "escolhido sem quartos: diz a verdade", t);
    ok(t && t.includes("Escolha outro hotel ou tire a escolha") && t.includes("Tirar a escolha"), "escolhido sem quartos: oferece outro ou tirar", t);
    await foto(E.pagina, "4b-escolhido-sem-quartos-m");
    await E.ctx.close();
  }
  // 3d. Nome do hotel igual ao do estabelecimento: não repete entre parênteses.
  {
    const E = await abrir(browser, { estado: est("unico", H1, null, [{ id: H1, nome: "Hotel da Ilha", casa: "Hotel da Ilha", quartos: 3 }]) });
    const t = await texto(E.pagina);
    ok(t && t.includes("vão para Hotel da Ilha, o único") && !t.includes("(Hotel da Ilha)"), "nome igual à casa: sem repetir", t);
    await E.ctx.close();
  }
  // 4. Único hotel com quartos.
  {
    const E = await abrir(browser, { estado: est("unico", H1, null, [HOTEIS[0]]) });
    const t = await texto(E.pagina);
    ok(t && t.includes("o único hotel da empresa") && !(await E.pagina.locator('input[name="hotel-dos-quartos"]').count()), "único hotel: só informa", t);
    await foto(E.pagina, "4-unico-m");
    await E.ctx.close();
  }
  // 5. Empresa só com restaurante: nada aparece.
  {
    const E = await abrir(browser, { estado: est(null, null, null, []) });
    ok((await texto(E.pagina)) === null, "só restaurante: a secção não aparece");
    await E.ctx.close();
  }
  // 6. Base antiga ou recusa ao ler: nada aparece, sem erro.
  {
    const E = await abrir(browser, { estado: POR_ESCOLHER, falhaLer: true });
    ok((await texto(E.pagina)) === null && E.erros.length === 0, "erro ao ler: a secção não aparece, sem erros", E.erros.join(" | "));
    await E.ctx.close();
  }
  // 7. Gerente de casa (não gere a empresa): vê, não escolhe.
  {
    const E = await abrir(browser, { estado: POR_ESCOLHER, gere: false });
    const t = await texto(E.pagina);
    ok(t && t.includes("Só o proprietário ou um administrador") && t.includes("Falta quem gere a empresa escolher") && t.includes("Enquanto ninguém escolher") && !t.includes("Escolha para qual"), "gerente de casa: explica quem escolhe, sem lhe pedir a escolha", t);
    ok(await E.pagina.locator('input[name="hotel-dos-quartos"]').first().isDisabled(), "gerente de casa: escolha desligada");
    await E.pagina.getByText("Hotel da Ilha").click({ force: true });
    await E.pagina.waitForTimeout(300);
    ok(E.pedidos.length === 0, "gerente de casa: clicar não envia nada", JSON.stringify(E.pedidos));
    await foto(E.pagina, "5-gerente-casa-m");
    await E.ctx.close();
  }
  // 7b. Base nova, quem gere só a casa: sem a lista dos hotéis, só «por_escolher».
  {
    const E = await abrir(browser, { estado: { ...est(null, null, null, []), por_escolher: true }, gere: false });
    const t = await texto(E.pagina);
    ok(t && t.includes("Falta quem gere a empresa escolher") && t.includes("Enquanto ninguém escolher") && t.includes("Só o proprietário")
      && !(await E.pagina.locator('input[name="hotel-dos-quartos"]').count()), "gerente de casa, base nova: sabe que falta escolher, sem ver os hotéis", t);
    await foto(E.pagina, "5b-gerente-casa-por-escolher-m");
    await E.ctx.close();
  }
  // 7c. Base nova, BOSS Hotel desligado: nada aparece.
  {
    const E = await abrir(browser, { estado: { ...est(null, null, null, []), por_escolher: false, hotel_desligado: true } });
    ok((await texto(E.pagina)) === null, "Hotel desligado: a secção não aparece");
    await E.ctx.close();
  }
  // 8. A base recusa a escolha: mostra a mensagem e não marca nada.
  {
    const E = await abrir(browser, { estado: POR_ESCOLHER, falhaEscolher: "Só o proprietário ou um administrador da empresa escolhe o hotel." });
    await E.pagina.getByText("Hotel da Ilha").click();
    await cartao(E.pagina).getByRole("alert").waitFor();
    const t = await texto(E.pagina);
    ok(t.includes("escolhe o hotel") && !(await E.pagina.locator('input[name="hotel-dos-quartos"]').first().isChecked()), "recusa da base: mostra a mensagem, nada marcado", t);
    await foto(E.pagina, "6-recusa-m");
    await E.ctx.close();
  }
  // Capturas: computador e escuro.
  for (const [nome, op] of [["7-por-escolher-d", { largura: 1280 }], ["8-por-escolher-escuro-m", { escuro: true }], ["9-escolhido-escuro-d", { largura: 1280, escuro: true, estado: est("escolhido", H1, H1, HOTEIS) }]]) {
    const E = await abrir(browser, { estado: POR_ESCOLHER, ...op });
    await cartao(E.pagina).scrollIntoViewIfNeeded();
    await foto(E.pagina, nome);
    const larg = await E.pagina.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(larg <= 0, `${nome}: sem scroll horizontal`, String(larg));
    await E.ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
