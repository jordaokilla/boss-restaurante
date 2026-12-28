// Prova no navegador: num tablet com entrada por PIN, tocar na notificação «A mesa 3 pediu a conta» abre a aplicação
// nessa conta; a pessoa entra com o PIN e vai logo para ela. Depois de «Trocar», a pessoa seguinte começa na sala.
// Base e função `restaurante-pin` simuladas (como provas_pin_sem_rede.mjs). Não toca em nenhuma base.
// Uso: npm run build && npx next start -p 3100; depois: node base-de-testes/provas_aviso_pin.mjs
import { createRequire } from "node:module";
import { fixtures, PEDIDO_3 } from "./sem-rede/dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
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
      case "conta": { const pd = F.pedidos[args.p_pedido]; return json(pd ? { pedido: pd, linhas: pd.linhas.map((l) => ({ nome: l.nome, quantidade: l.quantidade, total: l.preco * l.quantidade })), subtotal: pd.total, iva: 0, total: pd.total, por_pagar: [], facturas: [], parte: null, cliente: null, versao: "v1" } : null); }
      case "pedido": return json(F.pedidos[args.p_pedido] ?? null);
      default: return json([]);
    }
  });
  const offline = async (sim) => { estado.semRede = sim; };
  return { ctx, estado, offline };
}
async function pin(page, codigo) { for (const d of codigo) await page.getByRole("button", { name: d, exact: true }).click(); }

const browser = await chromium.launch();
try {
  const E = await contexto(browser);
  const p = await E.ctx.newPage();
  p.on("pageerror", (e) => console.log("ERRO", e.message, (e.stack ?? "").slice(0, 300)));
  // O aparelho acaba de abrir pela notificação (o endereço que a base põe no aviso «conta»).
  await p.goto(`${BASE}/conta?p=${PEDIDO_3}`);
  await p.getByRole("button", { name: /João Manuel/ }).waitFor({ timeout: 20000 });
  ok(p.url().includes(`voltar=${encodeURIComponent(`/conta?p=${PEDIDO_3}`)}`), "aberto pela notificação: o ecrã do PIN guarda a conta da mesa", p.url());
  await p.getByRole("button", { name: /João Manuel/ }).click();
  await pin(p, "4831");
  await p.waitForURL(/\/conta\?p=/, { timeout: 20000 }).catch(() => {});
  ok(new URL(p.url()).pathname === "/conta" && p.url().includes(PEDIDO_3), "depois do PIN, vai directo para a conta da mesa 3", p.url());
  // «Trocar» aqui: a pessoa seguinte começa do seu ecrã, não desta conta.
  await p.getByRole("button", { name: /dar a vez/ }).first().click();
  await p.getByRole("button", { name: /João Manuel/ }).waitFor({ timeout: 20000 });
  ok(!p.url().includes("voltar="), "depois de «Trocar», o ecrã do PIN não guarda a mesa", p.url());
  await p.getByRole("button", { name: /João Manuel/ }).click();
  await pin(p, "4831");
  await p.waitForURL(/\/sala/, { timeout: 20000 }).catch(() => {});
  ok(new URL(p.url()).pathname === "/sala", "a pessoa seguinte começa na sala", p.url());
  await E.ctx.close();
} finally {
  await browser.close();
}
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
