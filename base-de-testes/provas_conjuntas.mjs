// Prova conjunta das duas mudanças que saem juntas: a faixa de avisos com «Abrir» e o toque repetido (PR 30) e
// «Chamar o empregado» da cozinha, do bar e da caixa (PR 29). Percorre a sala, abrir mesa, a mesa, a conta, a cozinha,
// o bar, a caixa e as vendas como empregado, caixa e gerente, por clique e pelo endereço directo, com a base nova
// (chamadas da equipa) e com a base ainda sem a migração. Base simulada: não toca em nenhuma base.
// Uso: npx next build && npx next start -p 3100; depois: node base-de-testes/provas_conjuntas.mjs <pasta-capturas>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fixtures, ESTACOES, PEDIDO_3 } from "./sem-rede/dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:3100", SB = process.env.SB ?? "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-restaurante-conjuntas";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (sub) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.${Buffer.alloc(32, 7).toString("base64url")}`;
const [COZ, BAR] = ESTACOES.map((e) => e.id);
const NOVO = "55555555-0000-4000-8000-000000000001"; // o pedido que nasce ao abrir a mesa 1
const MESA_1 = "44444444-0000-4000-8000-000000000001";
const ha = (min) => new Date(Date.now() - min * 60000).toISOString();

const PAPEIS = {
  empregado: { papel: "empregado", caixa: false, nome: "João Manuel" },
  caixa: { papel: "empregado", caixa: true, nome: "Marta Caixa" },
  gerente: { papel: "gerente", caixa: false, nome: "Gil Gerente" },
};

async function abrir(browser, quem, { migracao = true } = {}) {
  const P = PAPEIS[quem];
  const F = fixtures("empregado");
  Object.assign(F.eu, { papel: P.papel, nome: P.nome, caixa: P.caixa });
  // A mesa 3 pede a conta depois de o aparelho já ter visto a sala (o que já estava pedido ao abrir não toca: PR 30).
  const salaDepois = structuredClone(F.sala);
  Object.assign(salaDepois.areas[0].mesas.find((m) => m.pedido?.id === PEDIDO_3).pedido, { estado: "conta_pedida", conta_pedida_em: ha(0.1) });
  const estado = { contaPedida: false };
  F.pedidos[NOVO] = { ...structuredClone(F.pedidos[PEDIDO_3]), id: NOVO, numero: 42, mesa_nome: "1", mesa_id: MESA_1, total: 0, estado: "aberto", linhas: [] };
  // O bar chama a sala (PR 29), para toda a sala.
  const chamadaBar = {
    id: "e1", origem: "bar", origem_nome: "Bar", estacao_id: BAR, motivo: "Bebidas prontas", pedido: null, para_mim: false, para_todos: true,
    para_nome: null, por: "Bia", minha: false, chamado_em: ha(0.1), tocado_em: ha(0.1), vou: null,
  };
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: "pt-AO", timezoneId: "Africa/Luanda" });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: `${quem}@rest.teste`, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const sessao = { access_token: jwt(user.id), refresh_token: "r", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: 4102444800, user };
  await ctx.addInitScript((s) => localStorage.setItem("boss-restaurante", s), JSON.stringify(sessao));
  const chamadas = [];
  await ctx.route(`${SB}/**`, async (route) => {
    const url = new URL(route.request().url());
    let args = {}; try { args = JSON.parse(route.request().postData() || "{}"); } catch {}
    const json = (d, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname === "/auth/v1/health") return json({ name: "GoTrue" });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/auth/v1/")) return json(sessao);
    const fn = url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1];
    if (fn) chamadas.push(fn);
    const semFuncao = () => json({ code: "PGRST202", message: `Could not find the function restaurante.${fn}`, details: null, hint: null }, 404);
    switch (fn) {
      case "eu": return json(F.eu);
      case "sala": return json(estado.contaPedida ? salaDepois : F.sala);
      case "menu": return json(F.menu);
      case "fila": return json([]);
      case "reservas": return json({ dia: "2026-12-28", reservas: [] });
      case "caixa": return json({ pode_caixa: P.caixa, gere: P.papel === "gerente", abertas: [], aberta: null, ultima: null, quem_pode: ["Marta Caixa"], obrigatoria: false });
      case "contas_de_hoje": return json({ dia: "2026-12-28", contas: [] });
      case "caixa_impressoes": return json({ recebe: false, fila: [] });
      case "abrir_mesa": return json(NOVO);
      case "pedido": return json(F.pedidos[args.p_pedido] ?? null);
      case "conta": { const pd = F.pedidos[args.p_pedido]; return json(pd ? { pedido: pd, linhas: pd.linhas.map((l) => ({ nome: l.nome, quantidade: l.quantidade, total: l.preco * l.quantidade })), subtotal: pd.total, iva: 0, total: pd.total, por_pagar: [], facturas: [], parte: null, cliente: null, versao: "v1" } : null); }
      case "chamadas_equipa":
        if (!migracao) return semFuncao();
        return json({ agora: new Date().toISOString(), sala: P.papel !== "cozinha", pode_chamar: P.papel === "gerente" || P.caixa, chamadas: [chamadaBar], minhas: [] });
      case "chamar_empregado": case "chamada_vou": case "chamada_cancelar":
        if (!migracao) return semFuncao();
        return json(null);
      default: return json([]);
    }
  });
  const pagina = await ctx.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => erros.push(e.message));
  return { ctx, pagina, erros, chamadas, estado };
}

/** O que cada ecrã mostra quando abriu bem. */
const ECRAS = [
  { nome: "sala", url: "/sala", pronto: (p) => p.getByRole("heading", { name: "Sala", exact: true }) },
  { nome: "mesa", url: `/mesa?p=${PEDIDO_3}`, pronto: (p) => p.getByRole("heading", { name: /Mesa 3/ }) },
  { nome: "conta", url: `/conta?p=${PEDIDO_3}`, pronto: (p) => p.getByRole("heading", { name: /Conta · / }) },
  { nome: "cozinha", url: `/estacao?id=${COZ}`, pronto: (p) => p.getByRole("heading", { name: "Cozinha", exact: true }) },
  { nome: "bar", url: `/estacao?id=${BAR}`, pronto: (p) => p.getByRole("heading", { name: "Bar", exact: true }) },
  { nome: "caixa", url: "/caixa", pronto: (p) => p.getByRole("heading", { name: "Caixa", exact: true }) },
  { nome: "vendas", url: "/vendas", pronto: (p) => p.getByRole("heading", { name: "Vendas de hoje" }) },
];
const podeVer = (quem, ecra) => ecra !== "vendas" || quem !== "empregado";

/** Verifica o ecrã aberto: abriu, sem erros, e uma só faixa de avisos com o que deve ter. */
async function conferir(E, quem, ecra, como, migracao) {
  const rotulo = `${quem} · ${ecra} · ${como}${migracao ? "" : " · base sem a migração"}`;
  const def = ECRAS.find((e) => e.nome === ecra);
  if (!podeVer(quem, ecra)) {
    await E.pagina.waitForTimeout(1500);
    ok(E.erros.length === 0 && !(await E.pagina.getByText("This page couldn't load").count()), `${rotulo}: sem acesso, mas a página não parte`, E.erros.join("; "));
    return;
  }
  try {
    await def.pronto(E.pagina).first().waitFor({ timeout: 15000 });
  } catch {
    ok(false, `${rotulo}: o ecrã abre`, `${E.pagina.url()} ${E.erros.join("; ")}`);
    await E.pagina.screenshot({ path: `${PASTA}/falha-${quem}-${ecra}-${como}.png`, fullPage: true });
    return;
  }
  await E.pagina.waitForTimeout(1200);
  E.estado.contaPedida = true;
  await E.pagina.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await E.pagina.waitForTimeout(900);
  // Só conta o que se vê: com Cache Components, o Next.js guarda os últimos ecrãs escondidos (display: none) no documento.
  const vistos = (l) => l.filter({ visible: true }).count();
  const faixas = await vistos(E.pagina.locator("[aria-label='Avisos da sala']"));
  const bar = await vistos(E.pagina.getByText("Bar chama"));
  const conta = await vistos(E.pagina.getByText("Pediu a conta"));
  const erroBase = await E.pagina.getByText(/Could not find|PGRST/).count();
  let certo = faixas <= 1 && erroBase === 0;
  let detalhe = `salas=${E.chamadas.filter((f) => f === "sala").length} faixas=${faixas} bar=${bar} conta=${conta} erroBase=${erroBase}`;
  if (migracao) certo &&= bar === 1;
  else certo &&= bar === 0;
  // A conta da mesa 3 sai da faixa quando se está na mesa ou na conta dela.
  // Pelo endereço directo, a conta pedida da mesa 3 aparece em todos os ecrãs menos na mesa e na conta dela; por clique,
  // depois de abrir a conta da mesa 3, já não volta.
  const salaRoles = quem !== "cozinha";
  if (salaRoles && (como === "endereço directo" ? !["mesa", "conta"].includes(ecra) : ecra === "sala")) certo &&= conta >= 1;
  if (["mesa", "conta"].includes(ecra) || (como === "clique" && ecra !== "sala")) certo &&= conta === 0;
  if (ecra === "caixa" || ecra === "vendas") {
    const pede = await vistos(E.pagina.getByText("Precisa de alguém da sala aqui na caixa?"));
    const deve = migracao && (quem === "caixa" || quem === "gerente");
    certo &&= (pede === 1) === deve;
    detalhe += ` faixaDaCaixa=${pede}`;
  }
  ok(certo && E.erros.length === 0, `${rotulo}: abre, uma só faixa de avisos, ${migracao ? "com" : "sem"} a chamada do bar`, `${detalhe} ${E.erros.join("; ")}`);
}

const browser = await chromium.launch();
try {
  for (const migracao of [true, false]) {
    for (const quem of Object.keys(PAPEIS)) {
      // Pelo endereço directo (como ao tocar numa notificação ou recarregar).
      for (const ecra of ECRAS) {
        const E = await abrir(browser, quem, { migracao });
        await E.pagina.goto(`${BASE}${ecra.url}`);
        await conferir(E, quem, ecra.nome, "endereço directo", migracao);
        if (migracao && quem === "caixa" && ecra.nome === "caixa") await E.pagina.screenshot({ path: `${PASTA}/caixa-caixa-390.png`, fullPage: true });
        if (migracao && quem === "empregado" && ecra.nome === "sala") await E.pagina.screenshot({ path: `${PASTA}/empregado-sala-faixa-unica-390.png`, fullPage: true });
        await E.ctx.close();
      }
      // Por clique, numa só visita: sala → abrir a mesa 1 → sala → mesa 3 → conta → cozinha → bar → caixa → vendas.
      const E = await abrir(browser, quem, { migracao });
      await E.pagina.goto(`${BASE}/sala`);
      await conferir(E, quem, "sala", "clique", migracao);
      const mesa1 = E.pagina.locator("button").filter({ hasText: /^\s*1\D/ }).first();
      await mesa1.click();
      await E.pagina.waitForURL(/\/mesa\?p=/, { timeout: 10000 }).catch(() => {});
      ok(E.pagina.url().includes(`/mesa?p=${NOVO}`) && E.chamadas.includes("abrir_mesa"), `${quem}${migracao ? "" : " · sem migração"}: abrir a mesa 1 leva à mesa nova`, E.pagina.url());
      await E.pagina.getByRole("heading", { name: /Mesa 1/ }).first().waitFor({ timeout: 10000 }).catch(() => {});
      ok(E.erros.length === 0 && (await E.pagina.getByRole("heading", { name: /Mesa 1/ }).count()) > 0, `${quem}${migracao ? "" : " · sem migração"}: a mesa aberta mostra-se sem erros`, E.erros.join("; "));
      await E.pagina.getByRole("link", { name: "Voltar à sala" }).first().click();
      await E.pagina.getByRole("heading", { name: "Sala", exact: true }).waitFor();
      await E.pagina.locator("button").filter({ hasText: /^\s*3\D/ }).first().click();
      await conferir(E, quem, "mesa", "clique", migracao);
      await E.pagina.getByRole("button", { name: /Fechar conta/ }).click();
      await conferir(E, quem, "conta", "clique", migracao);
      for (const [ecra, aba] of [["cozinha", "Cozinha"], ["bar", "Bar"], ["caixa", "Caixa"], ["vendas", "Vendas de hoje"]]) {
        const link = E.pagina.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: aba, exact: true });
        if (!podeVer(quem, ecra)) { ok((await link.count()) === 0, `${quem} · ${ecra} · clique: não há aba para quem não pode ver`); continue; }
        await link.click();
        await conferir(E, quem, ecra, "clique", migracao);
      }
      await E.ctx.close();
    }
  }
} finally {
  await browser.close();
}
console.log(`\n${passou} de ${passou + falhou} provas passaram`);
process.exit(falhou ? 1 : 0);
