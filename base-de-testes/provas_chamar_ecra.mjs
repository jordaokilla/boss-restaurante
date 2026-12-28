// Provas no navegador de «Chamar empregado»: o bar (e a cozinha) chamam a sala a partir de um pedido pronto ou com um
// botão geral, a caixa também, e a sala vê o aviso, ouve-o (vibração/sino) e responde «Vou já». Base simulada: não toca
// em nenhuma base.
// Uso: npx next build && npx next start -p 3100; depois: node base-de-testes/provas_chamar_ecra.mjs <pasta-capturas>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fixtures, ESTACOES } from "./sem-rede/dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-restaurante-chamar";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (sub) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.x`;
const [COZ, BAR] = ESTACOES.map((e) => e.id);
const BALCAO_35 = "55555555-0000-4000-8000-000000000035";
const MESA_4 = "55555555-0000-4000-8000-000000000004";
const ha = (min) => new Date(Date.now() - min * 60000).toISOString();

/** Uma chamada como a base a devolve. */
function chamada(o) {
  return {
    id: o.id, origem: o.origem ?? "bar", origem_nome: o.origem_nome ?? "Bar", estacao_id: o.estacao_id ?? BAR, motivo: o.motivo ?? null,
    pedido: o.pedido ?? null, para_mim: !!o.para_mim, para_todos: !!o.para_todos, para_nome: o.para_nome ?? null, por: o.por ?? "Bia",
    minha: !!o.minha, chamado_em: o.chamado_em ?? ha(0), tocado_em: o.tocado_em ?? o.chamado_em ?? ha(0), vou: o.vou ?? null,
  };
}
const P35 = { id: BALCAO_35, tipo: "balcao", mesa_nome: null, numero: 35, estado: "aberto" };
const P4 = { id: MESA_4, tipo: "mesa", mesa_nome: "4", numero: 12, estado: "aberto" };

async function abrir(browser, { papel, caixa = false, caminho, escuro = false, largura = 390, estado }) {
  const F = fixtures(papel === "bar" || papel === "cozinha" ? papel : "empregado");
  F.eu.papel = papel;
  if (papel === "bar") F.eu.nome = "Bia do Bar";
  if (caixa) F.eu.nome = "Marta Caixa";
  const chamadas = [];
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 1, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  // Conta as vibrações do sino da equipa ([400,120,…]) — é o sinal de que o aviso tocou.
  await ctx.addInitScript(() => {
    window.__vibra = [];
    navigator.vibrate = (p) => { window.__vibra.push(JSON.stringify(p)); return true; };
  });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: "x@rest.teste", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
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
      case "caixa": return json({ pode_caixa: caixa, gere: false, abertas: [], aberta: null, ultima: null, quem_pode: ["Marta Caixa"], obrigatoria: false });
      case "sala": return json(F.sala);
      case "menu": return json(F.menu);
      case "fila": return json(estado.fila ?? []);
      case "reservas": return json({ dia: "2026-12-28", reservas: [] });
      case "contas_de_hoje": return json({ dia: "2026-12-28", contas: [] });
      case "caixa_impressoes": return json({ recebe: false, fila: [] });
      case "chamadas_equipa": return json({ agora: new Date().toISOString(), sala: papel === "empregado" || papel === "gerente", pode_chamar: papel !== "empregado" || caixa, chamadas: estado.chamadas ?? [], minhas: estado.minhas ?? [] });
      case "chamar_empregado": {
        const c = chamada({ id: `c${(estado.minhas ?? []).length + 10}`, origem: caixa ? "caixa" : papel, origem_nome: caixa ? "Caixa" : papel === "bar" ? "Bar" : "Cozinha", estacao_id: corpo.p_estacao, motivo: corpo.p_motivo, pedido: corpo.p_pedido === BALCAO_35 ? P35 : null, para_nome: corpo.p_pedido ? "Maria" : null, para_todos: !corpo.p_pedido, minha: true, por: F.eu.nome.split(" ")[0] });
        estado.minhas = [...(estado.minhas ?? []), c];
        return json({ ...c, repetida: false });
      }
      case "chamada_vou": {
        const c = estado.chamadas.find((x) => x.id === corpo.p_id);
        c.vou = { nome: "João", eu: true, em: new Date().toISOString() };
        return json(c);
      }
      case "chamada_cancelar": estado.minhas = (estado.minhas ?? []).filter((x) => x.id !== corpo.p_id); return json(null);
      default: return json([]);
    }
  });
  const pagina = await ctx.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => erros.push(e.message));
  await pagina.goto(`${BASE}${caminho}`);
  return { ctx, pagina, erros, chamadas };
}

const semScroll = async (pagina) => pagina.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const sinos = (pagina) => pagina.evaluate(() => window.__vibra.filter((v) => v === "[400,120,400,120,400]").length);
const acordar = (pagina) => pagina.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

const browser = await chromium.launch();
try {
  // 1. O bar: um balcão com bebidas prontas e outro a preparar.
  for (const [sufixo, op] of [["tel", {}], ["tel-escuro", { escuro: true }], ["pc", { largura: 1280 }]]) {
    const estado = {
      fila: [
        { lote: "lote1", pedido_id: BALCAO_35, numero: 35, tipo: "balcao", mesa_nome: null, estado: "pronto", pago: false, desde: ha(9), pronto_em: ha(2), linhas: [{ id: "x1", nome: "Cuca", quantidade: 3, nota: null, estado: "pronto" }, { id: "x2", nome: "Sumo de múcua", quantidade: 1, nota: null, estado: "pronto" }] },
        { lote: "lote2", pedido_id: MESA_4, numero: 12, tipo: "mesa", mesa_nome: "4", estado: "a_preparar", desde: ha(4), pronto_em: null, linhas: [{ id: "x3", nome: "Caipirinha", quantidade: 2, nota: "pouco açúcar", estado: "a_preparar" }] },
      ],
      minhas: [],
    };
    const { ctx, pagina, erros, chamadas } = await abrir(browser, { papel: "bar", caminho: `/estacao?id=${BAR}`, estado, ...op });
    await pagina.getByText("Prontos por servir").first().waitFor();
    const botaoPedido = pagina.locator("article").filter({ hasText: "Balcão 35" }).getByRole("button", { name: "Chamar empregado" });
    await botaoPedido.waitFor();
    await pagina.screenshot({ path: `${PASTA}/01-bar-${sufixo}.png`, fullPage: true });
    ok(await pagina.getByRole("button", { name: "Chamar empregado" }).count() === 2, `${sufixo}: botão geral e botão no pedido pronto (não no que está a preparar)`);
    ok((await semScroll(pagina)) <= 0, `${sufixo}: sem scroll horizontal`);
    await botaoPedido.click();
    await pagina.getByText("À espera de Maria").waitFor();
    const c = chamadas.find((x) => x.fn === "chamar_empregado");
    ok(c?.corpo.p_pedido === BALCAO_35 && c.corpo.p_motivo === "Bebidas prontas" && c.corpo.p_estacao === BAR, `${sufixo}: chama para o balcão 35, «Bebidas prontas», do Bar`, JSON.stringify(c));
    await pagina.screenshot({ path: `${PASTA}/02-bar-chamado-${sufixo}.png`, fullPage: true });
    // Botão geral: folha com motivos; um toque chama logo.
    await pagina.getByRole("button", { name: "Chamar empregado" }).first().click();
    await pagina.getByText("Chamar o empregado de sala").waitFor();
    await pagina.screenshot({ path: `${PASTA}/03-bar-folha-${sufixo}.png` });
    await pagina.getByRole("button", { name: "Venha ao bar" }).click();
    await pagina.getByText("À espera da sala").waitFor({ timeout: 3000 }).catch(() => {});
    ok(await pagina.locator("[aria-label='Chamadas feitas daqui']").count() === 1, `${sufixo}: a chamada geral aparece por cima dos pedidos`);
    // Alguém responde: o bar vê quem vem.
    estado.minhas[0].vou = { nome: "Maria", eu: false, em: new Date().toISOString() };
    await acordar(pagina);
    await pagina.getByText("Maria vai já").waitFor();
    ok(true, `${sufixo}: depois do «Vou já» o bar vê «Maria vai já»`);
    await pagina.screenshot({ path: `${PASTA}/04-bar-maria-vai-${sufixo}.png`, fullPage: true });
    ok(erros.length === 0, `${sufixo}: sem erros na página`, erros.join("; "));
    await ctx.close();
  }

  // 2. A sala: a Maria (empregada) está na sala e o bar chama.
  for (const [sufixo, op] of [["tel", {}], ["tel-escuro", { escuro: true }], ["pc", { largura: 1280 }]]) {
    const estado = {
      chamadas: [chamada({ id: "s1", origem: "cozinha", origem_nome: "Cozinha", estacao_id: COZ, motivo: "Pratos prontos", pedido: P4, para_nome: "Ana", chamado_em: ha(0.2), por: "Kiala" })],
    };
    const { ctx, pagina, erros, chamadas } = await abrir(browser, { papel: "empregado", caminho: "/sala", estado, ...op });
    await pagina.getByRole("heading", { name: "Sala", exact: true }).waitFor();
    await pagina.waitForTimeout(600);
    ok(await pagina.getByText("Cozinha chama").count() === 0, `${sufixo}: a chamada para a Ana não aparece à Maria no primeiro minuto`);
    // Chega uma chamada do bar para a Maria e passa um minuto sobre a da Ana.
    estado.chamadas = [
      chamada({ id: "s1", origem: "cozinha", origem_nome: "Cozinha", estacao_id: COZ, motivo: "Pratos prontos", pedido: P4, para_nome: "Ana", chamado_em: ha(1.5), por: "Kiala" }),
      chamada({ id: "s2", motivo: "Bebidas prontas", pedido: P35, para_mim: true, para_nome: "João", chamado_em: ha(0) }),
      chamada({ id: "s3", origem: "caixa", origem_nome: "Caixa", estacao_id: null, motivo: "Venha à caixa", para_todos: true, chamado_em: ha(3), por: "Marta", vou: { nome: "Pedro", eu: false, em: ha(0.5) } }),
    ];
    await acordar(pagina);
    await pagina.getByText("Bar chama · Balcão 35").waitFor();
    await pagina.waitForTimeout(300);
    ok((await sinos(pagina)) === 1, `${sufixo}: tocou o sino da equipa uma vez`, String(await sinos(pagina)));
    ok(await pagina.getByText(/Bebidas prontas · Para si/).count() === 1, `${sufixo}: diz que é para si`);
    ok(await pagina.getByText(/Para Ana · ninguém respondeu/).count() === 1, `${sufixo}: a da Ana passa a toda a sala ao fim de um minuto`);
    ok(await pagina.getByText(/Pedro vai já/).count() === 1, `${sufixo}: a da caixa mostra quem já vai`);
    ok((await semScroll(pagina)) <= 0, `${sufixo}: sem scroll horizontal`);
    await pagina.screenshot({ path: `${PASTA}/05-sala-${sufixo}.png` });
    // Ler outra vez sem nada novo não volta a tocar.
    await acordar(pagina);
    await pagina.waitForTimeout(600);
    ok((await sinos(pagina)) === 1, `${sufixo}: sem mudança, não volta a tocar`);
    const linha = pagina.locator("li").filter({ hasText: "Bar chama" });
    await linha.getByRole("button", { name: "Vou já" }).click();
    await pagina.getByText("Vai você").waitFor();
    ok(chamadas.some((x) => x.fn === "chamada_vou" && x.corpo.p_id === "s2"), `${sufixo}: «Vou já» avisa o bar`);
    ok(erros.length === 0, `${sufixo}: sem erros na página`, erros.join("; "));
    await ctx.close();
  }

  // 3. A caixa: chama alguém da sala nas Vendas de hoje.
  for (const [sufixo, op] of [["tel", {}], ["pc", { largura: 1280 }], ["pc-escuro", { largura: 1280, escuro: true }]]) {
    const estado = { chamadas: [], minhas: [] };
    const { ctx, pagina, erros, chamadas } = await abrir(browser, { papel: "empregado", caixa: true, caminho: "/vendas", estado, ...op });
    const faixa = pagina.locator("section[aria-label='Chamar o empregado de sala']");
    await faixa.waitFor();
    await faixa.getByRole("button", { name: "Chamar empregado" }).click();
    await pagina.getByRole("button", { name: "Venha à caixa" }).click();
    await faixa.getByText("À espera da sala").waitFor().catch(() => {});
    const c = chamadas.find((x) => x.fn === "chamar_empregado");
    ok(c?.corpo.p_pedido === null && c.corpo.p_motivo === "Venha à caixa" && c.corpo.p_estacao === null, `${sufixo}: a caixa chama sem mesa`, JSON.stringify(c));
    ok((await semScroll(pagina)) <= 0, `${sufixo}: sem scroll horizontal`);
    await pagina.screenshot({ path: `${PASTA}/06-caixa-${sufixo}.png` });
    await faixa.getByRole("button", { name: "Já não é preciso" }).click();
    await pagina.waitForTimeout(400);
    ok(chamadas.some((x) => x.fn === "chamada_cancelar"), `${sufixo}: «Já não é preciso» cancela`);
    ok(erros.length === 0, `${sufixo}: sem erros na página`, erros.join("; "));
    await ctx.close();
  }

  // 4. Empregado sem caixa: não vê a faixa de chamar nas vendas (nem tem esse ecrã) e não vê o botão nas estações.
  {
    const estado = { fila: [{ lote: "l", pedido_id: BALCAO_35, numero: 35, tipo: "balcao", mesa_nome: null, estado: "pronto", pago: false, desde: ha(3), pronto_em: ha(1), linhas: [{ id: "y", nome: "Cuca", quantidade: 1, nota: null, estado: "pronto" }] }], chamadas: [] };
    const { ctx, pagina } = await abrir(browser, { papel: "empregado", caminho: `/estacao?id=${BAR}`, estado });
    await pagina.getByText("Prontos por servir").first().waitFor();
    await pagina.waitForTimeout(500);
    ok(await pagina.getByRole("button", { name: "Chamar empregado" }).count() === 0, "empregado de sala a ver o bar: sem botão de chamar");
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`\n${passou} de ${passou + falhou} provas passaram`);
process.exit(falhou ? 1 : 0);
