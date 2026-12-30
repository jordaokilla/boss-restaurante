// Capturas dos ecrãs das anulações pedidas ao gerente e do «Para conferir» do fecho, com a base simulada.
// Uso: npm run build && npx next start -p 3100; depois: node base-de-testes/fraudes/capturas.mjs <pasta-capturas>
// Não toca em nenhuma base: o navegador recebe as respostas daqui e de ../sem-rede/dados.mjs.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fixtures, artigo, PEDIDO_3 } from "../sem-rede/dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/capturas-fraudes";
mkdirSync(PASTA, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
function jwt(sub) { const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"); return `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.x`; }

function dados(papel) {
  const F = fixtures(papel);
  const ha = (m) => new Date(Date.now() - m * 60000).toISOString();
  const p = F.pedidos[PEDIDO_3];
  p.linhas.push(
    { id: "l3", product_id: artigo("Cuca").product_id, nome: "Cuca", quantidade: 2, nota: null, preco: 1200, estado: "enviado", origem: "equipa", estacao_id: F.eu.estacoes[1].id, facturada: 0, criado_em: ha(12), anulado_motivo: null },
    { id: "l4", product_id: artigo("Mufete").product_id, nome: "Mufete", quantidade: 1, nota: null, preco: 9500, estado: "enviado", origem: "equipa", estacao_id: F.eu.estacoes[0].id, facturada: 0, criado_em: ha(6), anulado_motivo: null },
  );
  p.total += 2 * 1200 + 9500;
  p.por_entregar = 2;
  p.anulacoes_pedidas = 1;
  p.anulacoes = [{ id: "a1", pedido: PEDIDO_3, linha: "l3", nome: "Cuca", quantidade: 1, motivo: "O cliente só queria uma", em: ha(3), onde: "Mesa 3", valor: 1200, estado: "enviado", por: "João Manuel" }];
  const p3 = F.sala.areas[0].mesas[2].pedido;
  p3.anulacoes_pedidas = 1; p3.total = p.total;
  const fecho = {
    dia: new Date().toISOString().slice(0, 10), contas: 23, facturas: 24, total: 486300, divididas: 2, separadas: 1,
    por_forma: { numerario: 214300, multicaixa: 248000, transferencia: 24000 }, anulacoes: 3, anulacoes_valor: 15100, anulacoes_por_decidir: 1,
    anulacoes_lista: [
      { id: "n1", pedido: "x", onde: "Mesa 6", artigo: "Mufete", quantidade: 1, valor: 9500, motivo: "Prato frio, oferta da casa", por: "Marta Gerente", aprovado_por: null, antes: "servido", quando: ha(80) },
      { id: "n2", pedido: "x", onde: "Mesa 3", artigo: "Cuca", quantidade: 1, valor: 1200, motivo: "O cliente só queria uma", por: "João Manuel", aprovado_por: "Marta Gerente", antes: "enviado", quando: ha(40) },
      { id: "n3", pedido: "x", onde: "Balcão n.º 12", artigo: "Gasosa", quantidade: 2, valor: 4400, motivo: "Engano no pedido", por: "Ana Sala", aprovado_por: null, antes: "por_enviar", quando: ha(150) },
    ],
    retiradas: 2, retiradas_valor: 7400,
    retiradas_lista: [
      { id: "r1", pedido: "x", onde: "Mesa 8", artigo: "Whisky", quantidade: 2, valor: 5000, como: "mesa_cancelada", depois_da_consulta: true, por: "Ana Sala", quando: ha(55) },
      { id: "r2", pedido: "x", onde: "Mesa 2", artigo: "Cuca", quantidade: 2, valor: 2400, como: "tirado", depois_da_consulta: true, por: "Marta Gerente", quando: ha(25) },
    ],
    sem_rede_avisos: [
      { tipo: "cobranca", quando: ha(130), chegou_em: ha(95), pedido: "x", onde: "Mesa 5", factura: "FR CONT/12", total: 18400, mensagem: "A conta no BOSS dava 21 600 Kz e a factura emitida sem internet tem 18 400 Kz (preços mudados ou artigos que não chegaram).", por: "João Manuel" },
      { tipo: "envio", quando: ha(135), chegou_em: ha(95), pedido: "x", onde: "Mesa 5", factura: null, total: null, mensagem: "Não entrou: Gin tónico (já não está no menu). Se foi servido, lance-o à mão.", por: "João Manuel" },
    ],
    quiosque_sem_pagar: [
      { id: "q1", codigo: "A17", hora: ha(70), total: 7500, modo: "comer", dia: "2026-12-30", como: "caducou", impresso: true, linhas: [{ nome: "Hambúrguer da casa", quantidade: 2 }, { nome: "Sumo natural", quantidade: 1 }] },
      { id: "q2", codigo: "A21", hora: ha(30), total: 2500, modo: "levar", dia: "2026-12-30", como: "desistiu", impresso: false, linhas: [{ nome: "Bifana", quantidade: 1 }] },
    ],
  };
  return { F, fecho };
}

async function contexto(browser, papel, { escuro = false, largura = 390, caixa = false } = {}) {
  const { F, fecho } = dados(papel);
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: `${papel}@rest.teste`, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const sessao = { access_token: jwt(user.id), refresh_token: "r", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: 4102444800, user };
  await ctx.addInitScript(([s]) => { if (!localStorage.getItem("boss-restaurante")) localStorage.setItem("boss-restaurante", s); window.print = () => {}; }, [JSON.stringify(sessao)]);
  await ctx.route(`${SB}/**`, async (route) => {
    const url = new URL(route.request().url());
    const json = (d, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/auth/v1/")) return json(sessao);
    const m = url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/);
    if (!m) return json([]);
    switch (m[1]) {
      case "eu": return json(F.eu);
      case "sala": return json(F.sala);
      case "menu": return json(F.menu);
      case "reservas": return json({ dia: fecho.dia, reservas: [] });
      case "pedido": return json(F.pedidos[PEDIDO_3]);
      case "fecho_do_dia": return json(fecho);
      case "tpa_guardar": return json({ ...fecho, tpa: { total: 236000, por: "Carlos Cozinha", em: new Date().toISOString() } });
      case "caixa": return json({ gere: false, aberta: null, ultima: null, pode_caixa: caixa });
      case "caixa_fechos_do_dia": case "caixa_fechos": return json([]);
      default: return json(null);
    }
  });
  return ctx;
}

const browser = await chromium.launch();
async function foto(papel, op, caminho, nome, accao) {
  const ctx = await contexto(browser, papel, op);
  const pg = await ctx.newPage();
  await pg.goto(BASE + caminho); await espera(2500);
  if (accao) { await accao(pg); await espera(800); }
  await pg.screenshot({ path: `${PASTA}/${nome}.png`, fullPage: !op.largura || op.largura < 600 });
  console.log("✓", nome);
  await ctx.close();
}
await foto("empregado", {}, `/mesa?p=${PEDIDO_3}`, "01-empregado-mesa-a-espera");
await foto("empregado", {}, `/mesa?p=${PEDIDO_3}`, "02-empregado-pedir-anulacao", async (pg) => {
  await pg.getByRole("button", { name: /Mufete/ }).last().click(); await espera(500);
  await pg.getByLabel("Motivo da anulação").fill("Cliente desistiu do prato");
});
await foto("gerente", { escuro: true }, `/mesa?p=${PEDIDO_3}`, "03-gerente-mesa-aprovar-escuro");
await foto("gerente", {}, `/mesa?p=${PEDIDO_3}`, "04-gerente-linha-pedida", async (pg) => { await pg.getByRole("button", { name: /Cuca.*Enviado|2 × Cuca/ }).last().click(); });
await foto("gerente", {}, "/sala", "05-gerente-sala");
await foto("gerente", { largura: 1280 }, "/gestao?t=fecho", "06-gerente-fecho-computador");
await foto("gerente", {}, "/gestao?t=fecho", "08-gerente-fecho-sem-internet", async (pg) => { await pg.getByText(/Sem internet, com aviso/).scrollIntoViewIfNeeded(); });
await foto("gerente", {}, "/gestao?t=fecho", "13-gerente-fecho-quiosque-sem-pagar", async (pg) => { await pg.getByText(/Quiosque, sem pagar/).scrollIntoViewIfNeeded(); });
await foto("gerente", { escuro: true }, "/gestao?t=fecho", "14-gerente-fecho-quiosque-escuro", async (pg) => { await pg.getByText(/Quiosque, sem pagar/).scrollIntoViewIfNeeded(); });
await foto("gerente", { largura: 1280, escuro: true }, "/gestao?t=fecho", "07-gerente-fecho-computador-escuro");
await foto("gerente", {}, "/gestao?t=fecho", "09-gerente-fecho-tpa-vazio", async (pg) => { await pg.getByLabel(/Total do TPA/).scrollIntoViewIfNeeded(); });
await foto("gerente", {}, "/gestao?t=fecho", "10-gerente-fecho-tpa-diferenca", async (pg) => {
  await pg.getByLabel(/Total do TPA/).fill("236 000"); await pg.getByRole("button", { name: "Guardar" }).click(); await espera(500);
  await pg.getByText(/Total do TPA:/).scrollIntoViewIfNeeded();
});
await foto("gerente", { escuro: true }, "/gestao?t=fecho", "11-gerente-fecho-tpa-escuro", async (pg) => {
  await pg.getByLabel(/Total do TPA/).fill("236 000"); await pg.getByRole("button", { name: "Guardar" }).click(); await espera(500);
  await pg.getByText(/Total do TPA:/).scrollIntoViewIfNeeded();
});
await foto("empregado", { caixa: true }, `/mesa?p=${PEDIDO_3}`, "12-caixa-mesa-aprovar");
await browser.close();
