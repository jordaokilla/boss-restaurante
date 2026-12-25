// Prova no navegador do modo sem internet do BOSS Restaurante, com a base simulada (dados.mjs).
// Uso: npm run build && npx next start -p 3100; depois: node base-de-testes/sem-rede/provas_navegador.mjs <pasta-capturas>
// Não toca em nenhuma base: o navegador recebe as respostas de dados.mjs.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fixtures, artigo, PEDIDO_3 } from "./dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-restaurante-sem-rede";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function jwt(sub) { const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"); return `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.x`; }

async function contexto(browser, papel, { escuro = false, largura = 390 } = {}) {
  const F = fixtures(papel);
  const estado = { semRede: false, chamadas: [], desconhecidas: new Set(), pedidos: 100 };
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 2, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: `${papel}@rest.teste`, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const sessao = { access_token: jwt(user.id), refresh_token: "r", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: 4102444800, user };
  await ctx.addInitScript(([s]) => {
    if (!localStorage.getItem("boss-restaurante")) localStorage.setItem("boss-restaurante", s);
    // O talão da cozinha vai para uma moldura escondida (srcdoc): guarda-se aqui para a prova o ver. print() não abre nada.
    const d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "srcdoc");
    Object.defineProperty(HTMLIFrameElement.prototype, "srcdoc", { set(v) { (window.__taloes ??= []).push(v); d.set.call(this, v); }, get() { return d.get.call(this); } });
    window.print = () => {};
  }, [JSON.stringify(sessao)]);
  await ctx.route(`${SB}/**`, async (route) => {
    if (estado.semRede) return route.abort("internetdisconnected");
    const url = new URL(route.request().url());
    const json = (d, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname === "/auth/v1/health") return json({ name: "GoTrue" });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/auth/v1/")) return json(sessao);
    const m = url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/);
    if (!m) return json([]);
    const fn = m[1]; let args = {}; try { args = JSON.parse(route.request().postData() || "{}"); } catch {}
    estado.chamadas.push({ fn, args });
    switch (fn) {
      case "eu": return json(F.eu);
      case "sala": return json(F.sala);
      case "menu": return json(F.menu);
      case "reservas": return json({ dia: new Date().toISOString().slice(0, 10), reservas: [] });
      case "pedido": return F.pedidos[args.p_pedido] ? json(F.pedidos[args.p_pedido]) : json({ message: "Pedido não encontrado." }, 400);
      case "fila": return json([]);
      case "pedido_sem_rede": {
        const ja = estado.chamadas.filter((c) => c.fn === "pedido_sem_rede" && c.args.p_envio === args.p_envio).length > 1;
        const pedido = args.p_pedido ?? `99999999-0000-4000-8000-${String(estado.pedidos++).padStart(12, "0")}`;
        // A mesa 5 também foi aberta noutro aparelho: a base junta e avisa.
        const juntou = args.p_mesa === F.sala.areas[0].mesas[4].id;
        return json({ envio: args.p_envio, accao: "pedido", estado: juntou ? "aviso" : "feito", mensagem: juntou ? "A mesa 5 já tinha um pedido aberto noutro aparelho: os artigos juntaram-se a esse pedido (n.º 44)." : null, feita_em: args.p_feita_em, recebido_em: new Date().toISOString(), pedido_id: pedido, numero: 44, mesa_nome: args.p_mesa ? "5" : null, linhas: args.p_linhas.length, repetido: ja });
      }
      default: estado.desconhecidas.add(fn); return json(null);
    }
  });
  const offline = async (sim) => { estado.semRede = sim; await ctx.setOffline(sim); };
  return { ctx, estado, offline, F };
}

async function swPronto(page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  for (let i = 0; i < 60; i++) {
    const n = await page.evaluate(async () => { let t = 0; for (const k of await caches.keys()) t += (await (await caches.open(k)).keys()).length; return t; });
    if (n >= 12) return n;
    await espera(250);
  }
  return 0;
}
const foto = (page, nome) => page.screenshot({ path: `${PASTA}/${nome}.png`, fullPage: false });
const texto = (page) => page.evaluate(() => document.body.innerText);

const browser = await chromium.launch();
try {
  const E = await contexto(browser, "empregado");
  const p = await E.ctx.newPage();
  p.on("pageerror", (e) => console.log("  [erro na página]", e.message));

  // ── Com internet: a sala, o menu e a mesa 3 ficam guardados.
  await p.goto(`${BASE}/sala`);
  await p.getByRole("heading", { name: "Sala" }).waitFor();
  ok((await swPronto(p)) > 0, "o service worker guarda as páginas e os ficheiros");
  await p.getByRole("button", { name: /^3\b/ }).click();
  await p.getByText("Fechar conta").waitFor();
  await p.goto(`${BASE}/sala`);
  await p.getByRole("heading", { name: "Sala" }).waitFor();
  await espera(800);

  // ── A internet cai e a aplicação abre do zero.
  await E.offline(true);
  await p.goto(`${BASE}/sala`);
  await p.getByRole("heading", { name: "Sala" }).waitFor({ timeout: 15000 });
  let t = await texto(p);
  ok(/Sem internet/.test(t) && /Cada mesa fica só neste aparelho/.test(t), "sem internet: a sala abre da cópia, com a faixa e a regra da mesa", t.slice(0, 300));
  ok(/A mostrar a sala guardada às/.test(t), "diz a hora da cópia da sala");
  await foto(p, "01-sala-sem-internet");

  // ── Mesa 5, livre: abre neste aparelho.
  await p.getByRole("button", { name: /^5\b/ }).click();
  await p.waitForURL(/\/mesa\?l=/);
  await p.getByRole("tab", { name: "Pratos" }).waitFor();
  await p.getByRole("button", { name: /^Mufete/ }).click();
  await p.getByRole("button", { name: /^Mufete/ }).click();
  await p.getByRole("tab", { name: "Bebidas" }).click();
  await p.getByRole("button", { name: /^Cuca/ }).click();
  // nota no Mufete
  await p.getByRole("button", { name: /2 × Mufete/ }).click();
  await p.getByLabel("Nota para a cozinha").fill("Sem picante");
  await p.getByRole("button", { name: "Guardar" }).click();
  await espera(300);
  t = await texto(p);
  ok(/2 artigos por enviar/.test(t) && /Sem picante/.test(t) && /20\s?200/.test(t.replace(/\u00a0/g, " ")), "junta artigos e nota no aparelho; total certo", t.slice(0, 500));
  await foto(p, "02-mesa-por-enviar");
  await p.getByRole("button", { name: "Enviar para a cozinha" }).click();
  await p.getByText(/Talão impresso/).waitFor();
  const taloes = await p.evaluate(() => window.__taloes ?? []);
  ok(taloes.length === 1 && /PEDIDO SEM INTERNET/.test(taloes[0]) && /COZINHA/.test(taloes[0]) && /BAR/.test(taloes[0]) && /Sem picante/.test(taloes[0]) && /Mesa 5/.test(taloes[0]), "o talão da cozinha sai, com a cozinha e o bar à parte e a nota", taloes[0]?.slice(0, 200));
  await foto(p, "03-mesa-enviada");
  // O talão, como sai no papel.
  const tp = await E.ctx.newPage();
  await tp.setViewportSize({ width: 340, height: 700 });
  await tp.setContent(taloes[0]);
  await tp.screenshot({ path: `${PASTA}/04-talao-cozinha.png`, fullPage: true });
  await tp.close();
  ok(!E.estado.chamadas.some((c) => c.fn === "pedido_sem_rede"), "sem internet, nada chega à base (fica na fila)");

  // ── Venda ao balcão.
  await p.getByRole("link", { name: "Voltar à sala" }).click();
  await p.getByRole("heading", { name: "Sala" }).waitFor();
  t = await texto(p);
  ok(/Neste aparelho/.test(t), "na sala, a mesa 5 aparece como «Neste aparelho»");
  await p.getByRole("button", { name: "Venda ao balcão" }).click();
  await p.waitForURL(/\/mesa\?l=/);
  await p.getByRole("tab", { name: "Bebidas" }).click();
  await p.getByRole("button", { name: /^Sumo de múcua/ }).click();
  t = await texto(p);
  ok(/Balcão S2/.test(t) && /a factura sai deste aparelho/.test(t), "venda ao balcão sem internet: diz que a factura sai deste aparelho", t.slice(0, 400));
  await foto(p, "05-balcao-sem-internet");
  await p.getByRole("button", { name: "Enviar para a cozinha" }).click();
  await p.getByText(/Talão impresso/).waitFor();

  // ── Mesa 3, que já estava aberta no BOSS: os artigos juntam-se a ela.
  await p.getByRole("link", { name: "Voltar à sala" }).click();
  await p.getByRole("heading", { name: "Sala" }).waitFor();
  t = await texto(p);
  ok(/Balcão S2/.test(t), "a venda ao balcão aparece em «Balcão neste aparelho»");
  await foto(p, "06-sala-com-pedidos-do-aparelho");
  await p.getByRole("button", { name: /^3\b/ }).click();
  await p.waitForURL(/\/mesa\?p=/);
  await p.getByText("Já no BOSS").waitFor();
  await p.getByRole("tab", { name: "Pratos" }).click();
  await p.getByRole("button", { name: /^Calulu de peixe/ }).click();
  await p.getByText("1 artigo por enviar").waitFor();
  t = await texto(p);
  ok(/Já no BOSS/i.test(t) && /29\s?400/.test(t.replace(/\u00a0/g, " ")), "mesa já aberta: mostra o que estava no BOSS e soma o novo", t.slice(0, 500));
  ok(await p.getByRole("button", { name: /^Doce de ginguba/ }).isDisabled(), "artigo esgotado continua desligado sem internet");
  await foto(p, "07-mesa-aberta-antes");
  await p.getByRole("button", { name: "Enviar para a cozinha" }).click();
  await p.getByText(/Talão impresso/).waitFor();
  // (cobrar sem internet tem as suas provas: provas_cobrar_sem_rede.mjs)
  ok(await p.getByRole("button", { name: /^Cobrar/ }).isVisible(), "sem internet, a conta cobra-se neste aparelho");

  // ── A ligação volta: a fila envia tudo, por ordem.
  await E.offline(false);
  await p.evaluate(() => window.dispatchEvent(new Event("online")));
  for (let i = 0; i < 40 && E.estado.chamadas.filter((c) => c.fn === "pedido_sem_rede").length < 3; i++) await espera(250);
  const envios = E.estado.chamadas.filter((c) => c.fn === "pedido_sem_rede");
  ok(envios.length === 3, "a ligação volta: os 3 envios chegam à base", String(envios.length));
  ok(envios[0]?.args.p_mesa && !envios[0].args.p_pedido && envios[0].args.p_linhas.length === 2 && envios[0].args.p_linhas.find((l) => l.nome === "Mufete")?.nota === "Sem picante", "1.º envio: mesa 5, nova, com a nota", JSON.stringify(envios[0]?.args));
  ok(envios[1] && !envios[1].args.p_mesa && envios[1].args.p_linhas[0]?.item === artigo("Sumo de múcua").id, "2.º envio: venda ao balcão", JSON.stringify(envios[1]?.args));
  ok(envios[2]?.args.p_pedido === PEDIDO_3 && envios[2].args.p_local === PEDIDO_3, "3.º envio: junta-se ao pedido da mesa 3", JSON.stringify(envios[2]?.args));
  ok(envios.every((e) => e.args.p_envio && e.args.p_feita_em && e.args.p_aparelho), "cada envio leva o número único, a hora e o aparelho");
  await p.goto(`${BASE}/sala`);
  await p.getByRole("heading", { name: "Sala" }).waitFor();
  await espera(800);
  t = await texto(p);
  ok(/precisa da sua atenção/.test(t) && !/Neste aparelho/.test(t) && !/Balcão neste aparelho/.test(t), "depois de chegar, os pedidos saem do aparelho e o aviso fica à vista", t.slice(0, 400));
  await p.getByRole("button", { name: "Ver" }).click();
  t = await texto(p);
  ok(/outro aparelho/.test(t), "o aviso diz que a mesa 5 foi junta ao pedido do outro aparelho");
  await foto(p, "08-ligacao-voltou");

  // ── Computador, modo escuro, sem internet.
  const C = await contexto(browser, "empregado", { escuro: true, largura: 1280 });
  const pc = await C.ctx.newPage();
  await pc.goto(`${BASE}/sala`);
  await pc.getByRole("heading", { name: "Sala" }).waitFor();
  await swPronto(pc);
  await espera(800);
  await C.offline(true);
  await pc.goto(`${BASE}/sala`);
  await pc.getByRole("heading", { name: "Sala" }).waitFor({ timeout: 15000 });
  await pc.getByRole("button", { name: /^2\b/ }).click();
  await pc.waitForURL(/\/mesa\?l=/);
  await pc.getByRole("button", { name: /^Bife à casa/ }).click();
  await pc.getByRole("button", { name: /^Funge com moamba/ }).click();
  await foto(pc, "09-mesa-computador-escuro");

  // ── A cozinha, sem internet.
  const K = await contexto(browser, "cozinha");
  const pk = await K.ctx.newPage();
  await pk.goto(`${BASE}/`);
  await pk.waitForURL(/\/estacao/);
  await swPronto(pk);
  await espera(500);
  await K.offline(true);
  await pk.reload();
  await pk.getByText("Sem internet").first().waitFor({ timeout: 15000 });
  t = await texto(pk);
  ok(/siga os talões impressos/.test(t), "a cozinha sem internet: siga os talões impressos");
  await foto(pk, "10-cozinha-sem-internet");

  if (E.estado.desconhecidas.size) console.log("  (funções sem resposta simulada:", [...E.estado.desconhecidas].join(", "), ")");
} finally {
  await browser.close();
}
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
