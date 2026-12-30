// Provas no navegador do «Pequeno-almoço» dos hóspedes: separador só com o pequeno-almoço ligado (empresa com hotel e
// restaurante), lista dos quartos, picar por pessoa, pessoa a mais (cobrar / gerente autoriza), desfazer com motivo, e
// sem internet (toque guardado no aparelho, enviado depois com o mesmo número e a hora do aparelho). Base simulada: não
// toca em nenhuma base.
// Uso: npx next build && npx next start -p 3100; depois: node base-de-testes/provas_pequeno_almoco_ecra.mjs <pasta-capturas>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fixtures } from "./sem-rede/dados.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = "http://localhost:3100", SB = "https://zryznrmlesjlgufqykye.supabase.co";
const PASTA = process.argv[2] ?? "/tmp/provas-restaurante-pa";
mkdirSync(PASTA, { recursive: true });
let passou = 0, falhou = 0;
const ok = (c, nome, extra = "") => { c ? passou++ : falhou++; console.log(`${c ? "✓" : "✗"} ${nome}${c ? "" : "  → " + extra}`); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (sub) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.x`;
const ha = (min) => new Date(Date.now() - min * 60000).toISOString();
const R = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Os quartos como a base os devolve (só o apelido do hóspede). */
function quartos(gerente = false) {
  const q = (n, o) => ({ reserva_id: R(n), quarto: String(n), hospede: o.hospede, adultos: o.adultos ?? 2, criancas: o.criancas ?? 0, pessoas: (o.adultos ?? 2) + (o.criancas ?? 0),
    incluido: o.incluido ?? true, sai_hoje: !!o.sai_hoje, chegou_hoje: false, ja_saiu: !!o.ja_saiu, servidos: o.servidos ?? [] });
  const s = (id, o = {}) => ({ id, tipo: "incluido", cobrado: false, em: o.em ?? ha(30), feito_em: null, por: o.por ?? "Ana", autorizado: false, meu: !!o.meu, pode_desfazer: o.pode ?? gerente, ...o.x });
  return [
    q(101, { hospede: "Silva" }),
    q(102, { hospede: "Mendes", adultos: 1, sai_hoje: true }),
    q(103, { hospede: "Costa", adultos: 2, criancas: 1 }),
    q(104, { hospede: "Neto", servidos: [s("s1", { em: ha(40) }), s("s2", { em: ha(38) })] }),
    q(105, { hospede: "Gomes", incluido: false }),
  ];
}

async function abrir(browser, { papel = "empregado", caminho = "/pequeno-almoco", escuro = false, largura = 390, ligado = true, cobrar = false, noHorario = true, inicio = "06:30", fim = "10:30" }) {
  const F = fixtures(papel === "cozinha" ? "cozinha" : "empregado");
  F.eu.papel = papel;
  const gerente = papel === "gerente";
  const estado = { semRede: false, quartos: quartos(papel === "gerente"), envios: new Map(), n: 0 };
  const chamadas = [];
  const ctx = await browser.newContext({ viewport: { width: largura, height: largura < 600 ? 844 : 900 }, deviceScaleFactor: 1, colorScheme: escuro ? "dark" : "light", locale: "pt-AO", timezoneId: "Africa/Luanda" });
  const user = { id: F.eu.user_id, aud: "authenticated", role: "authenticated", email: "x@rest.teste", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const sessao = { access_token: jwt(user.id), refresh_token: "r", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: 4102444800, user };
  await ctx.addInitScript((s) => localStorage.setItem("boss-restaurante", s), JSON.stringify(sessao));
  const lista = () => ({ ligado: true, dia: "2026-12-30", hotel: "Hotel Kianda", inicio, fim, no_horario: noHorario, gerente, cobrar, preco: cobrar ? 8550 : null, quartos: estado.quartos });
  await ctx.route(`${SB}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (estado.semRede) return route.abort("internetdisconnected");
    const json = (d, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(d), headers: { "access-control-allow-origin": "*" } });
    const erro = (m) => json({ code: "P0001", message: m, details: null, hint: null }, 400);
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (url.pathname === "/auth/v1/health") return json({ name: "GoTrue" });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/auth/v1/")) return json(sessao);
    const fn = url.pathname.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1];
    const corpo = route.request().postDataJSON?.() ?? null;
    if (fn) chamadas.push({ fn, corpo });
    switch (fn) {
      case "eu": return json(F.eu);
      case "caixa": return json({ pode_caixa: false, gere: gerente, abertas: [], aberta: null, ultima: null, quem_pode: [], obrigatoria: false });
      case "sala": return json(F.sala);
      case "menu": return json(F.menu);
      case "reservas": return json({ dia: "2026-12-30", reservas: [] });
      case "chamadas_equipa": return json({ agora: new Date().toISOString(), sala: true, pode_chamar: false, chamadas: [], minhas: [] });
      case "caixa_impressoes": return json({ recebe: false, fila: [] });
      case "pequeno_almoco_ligado": return json(ligado && (papel === "gerente" || papel === "empregado"));
      case "pequeno_almoco": return json(ligado ? lista() : { ligado: false });
      case "pequeno_almoco_picar": {
        const q = estado.quartos.find((x) => x.reserva_id === corpo.p_reserva);
        if (estado.envios.has(corpo.p_envio)) return json({ ...q, repetido: true });
        const semRede = !!(corpo.p_envio && corpo.p_feito_em);
        if (!gerente && !semRede && !noHorario) return erro("Fora do horário do pequeno-almoço (06:30 – 10:30). Fora do horário, só o gerente pica.");
        const limite = q.incluido ? q.pessoas : 0;
        if (q.servidos.length + corpo.p_quantos > limite && !semRede) {
          if (!corpo.p_extra) return erro(limite === 0 ? `A reserva do quarto ${q.quarto} não inclui pequeno-almoço.` : `O quarto ${q.quarto} já tem ${q.servidos.length} de ${limite} pessoas servidas.`);
          if (corpo.p_extra === "servir" && cobrar && !gerente) return erro("Servir sem cobrar só com o gerente do restaurante.");
        }
        for (let i = 0; i < corpo.p_quantos; i++) {
          const tipo = q.servidos.length < limite ? "incluido" : limite === 0 ? "sem_incluido" : "a_mais";
          q.servidos.push({ id: `n${++estado.n}`, tipo, cobrado: tipo !== "incluido" && corpo.p_extra === "cobrar" && !semRede, em: new Date().toISOString(), feito_em: semRede ? corpo.p_feito_em : null,
            por: F.eu.nome.split(" ")[0], autorizado: tipo !== "incluido" && gerente && corpo.p_extra === "servir", meu: true, pode_desfazer: true });
        }
        estado.envios.set(corpo.p_envio, true);
        return json(q);
      }
      case "pequeno_almoco_desfazer": {
        const q = estado.quartos.find((x) => x.servidos.some((s) => s.id === corpo.p_registo));
        const s = q.servidos.find((x) => x.id === corpo.p_registo);
        if (gerente && !(s.meu && !s.cobrado) && !(corpo.p_motivo?.trim().length >= 3)) return erro("Indique o motivo.");
        q.servidos = q.servidos.filter((x) => x !== s);
        return json(q);
      }
      default: return json([]);
    }
  });
  const pagina = await ctx.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => erros.push(e.message));
  await pagina.goto(`${BASE}${caminho}`);
  const offline = async (sim) => { estado.semRede = sim; await ctx.setOffline(sim); };
  return { ctx, pagina, erros, chamadas, estado, offline };
}

const semScroll = async (pagina) => pagina.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const cartao = (pagina, n) => pagina.locator("ul li button").filter({ has: pagina.locator(`span:text-is("${n}")`) });
const folha = (pagina) => pagina.locator("dialog[open]");

const browser = await chromium.launch();
try {
  // 1. Separador: aparece com o pequeno-almoço ligado; não aparece desligado, nem para a cozinha.
  {
    const { ctx, pagina } = await abrir(browser, { caminho: "/sala" });
    await pagina.getByRole("link", { name: "Pequeno-almoço" }).waitFor({ timeout: 8000 }).catch(() => {});
    ok(await pagina.getByRole("link", { name: "Pequeno-almoço" }).count() === 1, "empregado com hotel: separador «Pequeno-almoço» na navegação");
    await ctx.close();
  }
  {
    const { ctx, pagina, chamadas } = await abrir(browser, { caminho: "/sala", ligado: false });
    await pagina.getByRole("link", { name: "Sala" }).waitFor();
    await pagina.waitForTimeout(800);
    ok(await pagina.getByRole("link", { name: "Pequeno-almoço" }).count() === 0, "empresa só com restaurante (ou desligado): sem separador");
    ok(chamadas.some((c) => c.fn === "pequeno_almoco_ligado"), "pergunta à base se está ligado");
    await ctx.close();
  }
  {
    const { ctx, pagina } = await abrir(browser, { caminho: "/pequeno-almoco", ligado: false });
    await pagina.getByText("Pequeno-almoço desligado").waitFor();
    ok(true, "desligado: o ecrã diz que se liga no BOSS Hotel");
    await ctx.close();
  }
  {
    const { ctx, pagina, chamadas } = await abrir(browser, { papel: "cozinha", caminho: "/pequeno-almoco" });
    await pagina.getByText("Este ecrã não é para o seu papel").waitFor();
    ok(!chamadas.some((c) => c.fn === "pequeno_almoco"), "cozinha: o ecrã não abre nem pede a lista");
    await ctx.close();
  }

  // 2. Lista e picar: telemóvel e computador, claro e escuro.
  for (const [sufixo, op] of [["tel", {}], ["tel-escuro", { escuro: true }], ["pc", { largura: 1280 }], ["pc-escuro", { largura: 1280, escuro: true }]]) {
    const { ctx, pagina, erros, chamadas } = await abrir(browser, op);
    await pagina.getByRole("heading", { name: "Pequeno-almoço" }).waitFor();
    await cartao(pagina, "101").waitFor();
    ok(await pagina.locator("ul li button").count() === 5, `${sufixo}: 5 quartos na lista`);
    ok(await pagina.getByText("2 de 8").count() === 1 || (await pagina.locator("text=de 8").count()) >= 1, `${sufixo}: pessoas servidas 2 de 8 (105 não conta)`);
    ok((await semScroll(pagina)) <= 0, `${sufixo}: sem scroll horizontal`);
    await pagina.screenshot({ path: `${PASTA}/01-lista-${sufixo}.png`, fullPage: true });
    if (sufixo === "tel") {
      await pagina.getByPlaceholder("Número do quarto ou apelido").fill("mendes");
      ok(await pagina.locator("ul li button").count() === 1, "procura pelo apelido sem acentos/maiúsculas");
      await pagina.getByPlaceholder("Número do quarto ou apelido").fill("");
      await pagina.getByRole("tab", { name: "Por servir" }).click();
      ok(await pagina.locator("ul li button").count() === 3, "«Por servir» esconde o quarto cheio e o sem pequeno-almoço");
      await pagina.getByRole("tab", { name: "Todos" }).click();
    }
    await cartao(pagina, "101").click();
    await folha(pagina).getByText("Pessoa 1 · por servir").waitFor();
    await pagina.screenshot({ path: `${PASTA}/02-folha-${sufixo}.png` });
    await folha(pagina).getByRole("button", { name: "Picar 1 pessoa" }).click();
    await folha(pagina).getByText("Pessoa 2 · por servir").waitFor();
    const c = chamadas.find((x) => x.fn === "pequeno_almoco_picar");
    ok(c && c.corpo.p_quantos === 1 && c.corpo.p_extra === null && /^[0-9a-f-]{36}$/.test(c.corpo.p_envio) && c.corpo.p_feito_em === null,
      `${sufixo}: com internet vai com número do toque e sem hora do aparelho`, JSON.stringify(c?.corpo));
    await folha(pagina).getByRole("button", { name: "Picar 1 pessoa" }).click();
    await folha(pagina).getByText("Mais uma pessoa?").waitFor();
    ok(await folha(pagina).getByRole("button", { name: "Servir mesmo assim" }).count() === 1, `${sufixo}: cheio e sem cobrança: «Servir mesmo assim»`);
    await pagina.screenshot({ path: `${PASTA}/03-folha-cheia-${sufixo}.png` });
    await folha(pagina).getByRole("button", { name: "Fechar" }).click();
    ok(erros.length === 0, `${sufixo}: sem erros na página`, erros.join(" | "));
    await ctx.close();
  }

  // 3. Picar as três pessoas de uma vez; quarto sem pequeno-almoço.
  {
    const { ctx, pagina, chamadas } = await abrir(browser, {});
    await cartao(pagina, "103").click();
    await folha(pagina).getByRole("button", { name: "Picar as 3 pessoas" }).click();
    await folha(pagina).getByText("Mais uma pessoa?").waitFor();
    ok(chamadas.filter((x) => x.fn === "pequeno_almoco_picar").at(-1)?.corpo.p_quantos === 3, "«Picar as 3 pessoas» envia 3 de uma vez");
    await folha(pagina).getByRole("button", { name: "Fechar" }).click();
    await cartao(pagina, "105").click();
    await folha(pagina).getByText("A reserva deste quarto não inclui pequeno-almoço.").waitFor();
    ok(await folha(pagina).getByRole("button", { name: "Picar 1 pessoa" }).count() === 0, "sem pequeno-almoço: não há «Picar» normal");
    await pagina.screenshot({ path: `${PASTA}/04-sem-pequeno-almoco-tel.png` });
    await ctx.close();
  }

  // 4. Com cobrança ligada: o empregado cobra na conta do quarto, mas não serve sem cobrar; o gerente pode.
  {
    const { ctx, pagina, chamadas } = await abrir(browser, { cobrar: true });
    await cartao(pagina, "104").click();
    await folha(pagina).getByText("Mais uma pessoa?").waitFor();
    ok(await folha(pagina).getByRole("button", { name: /Cobrar na conta do quarto/ }).count() === 1, "cobrança ligada: botão «Cobrar na conta do quarto» com preço");
    ok(await folha(pagina).getByText("Para servir sem cobrar, chame o gerente do restaurante.").count() === 1, "empregado: servir sem cobrar só com o gerente");
    await pagina.screenshot({ path: `${PASTA}/05-cobrar-empregado-tel.png` });
    await folha(pagina).getByRole("button", { name: /Cobrar na conta do quarto/ }).click();
    await folha(pagina).getByText(/na conta do quarto/).first().waitFor();
    ok(chamadas.filter((x) => x.fn === "pequeno_almoco_picar").at(-1)?.corpo.p_extra === "cobrar", "envia «cobrar»");
    await ctx.close();
  }
  {
    const { ctx, pagina } = await abrir(browser, { cobrar: true, papel: "gerente", largura: 1280 });
    await cartao(pagina, "104").click();
    await folha(pagina).getByRole("button", { name: "Servir sem cobrar (autorizado por si)" }).waitFor();
    ok(true, "gerente: «Servir sem cobrar (autorizado por si)»");
    await pagina.screenshot({ path: `${PASTA}/06-cobrar-gerente-pc.png` });
    // Desfazer o toque de outra pessoa: pede motivo.
    await folha(pagina).getByRole("button", { name: "Desfazer" }).first().click();
    const motivo = folha(pagina).getByPlaceholder("Motivo (ex.: quarto errado)");
    await motivo.waitFor();
    ok(await folha(pagina).locator("form button[type=submit]").isDisabled(), "gerente: sem motivo, «Desfazer» fica desligado");
    await motivo.fill("quarto errado");
    await pagina.screenshot({ path: `${PASTA}/07-desfazer-motivo-pc.png` });
    await folha(pagina).locator("form button[type=submit]").click();
    await folha(pagina).getByText("Pessoa 2 · por servir").waitFor();
    ok(true, "desfeito com motivo: volta a haver uma pessoa por servir");
    await ctx.close();
  }

  // 5. Fora do horário: o empregado não pica.
  {
    const { ctx, pagina } = await abrir(browser, { noHorario: false });
    await pagina.getByText("Só o gerente pica fora do horário.").first().waitFor();
    await cartao(pagina, "101").click();
    ok(await folha(pagina).getByRole("button", { name: "Picar 1 pessoa" }).count() === 0, "fora do horário: empregado sem botão de picar");
    await ctx.close();
  }

  // 6. Sem internet: a lista vem da cópia, o toque fica no aparelho e segue depois com o mesmo número e a hora do aparelho.
  {
    const { ctx, pagina, chamadas, offline, estado } = await abrir(browser, { inicio: "00:00", fim: "23:59" });
    await cartao(pagina, "102").waitFor();
    await pagina.waitForTimeout(500); // a cópia grava-se
    await offline(true);
    await pagina.reload();
    await pagina.getByText(/Sem internet: lista das/).waitFor({ timeout: 15000 });
    ok(true, "sem internet: a lista abre da cópia guardada");
    await cartao(pagina, "102").click();
    await folha(pagina).getByRole("button", { name: "Picar 1 pessoa" }).click();
    await folha(pagina).getByText(/ficou picada neste aparelho/).waitFor();
    ok(await folha(pagina).getByText("Picada neste aparelho, por enviar").count() === 1, "o toque aparece como «por enviar»");
    await folha(pagina).getByText("Mais uma pessoa?").waitFor();
    ok(await folha(pagina).getByRole("button", { name: "Picar a mais" }).count() === 1, "sem internet e cheio: «Picar a mais» (sem cobrar nem autorizar)");
    await pagina.screenshot({ path: `${PASTA}/08-sem-internet-tel.png` });
    await folha(pagina).getByRole("button", { name: "Fechar" }).click();
    ok(await cartao(pagina, "102").getByText("1 por enviar").count() === 1, "o cartão mostra «1 por enviar»");
    const antes = chamadas.filter((x) => x.fn === "pequeno_almoco_picar").length;
    await offline(false);
    await pagina.evaluate(() => window.dispatchEvent(new Event("online")));
    for (let i = 0; i < 40 && chamadas.filter((x) => x.fn === "pequeno_almoco_picar").length === antes; i++) await pagina.waitForTimeout(500);
    const env = chamadas.filter((x) => x.fn === "pequeno_almoco_picar").at(-1);
    ok(env && env.corpo.p_reserva === R(102) && env.corpo.p_feito_em && /^[0-9a-f-]{36}$/.test(env.corpo.p_envio), "ligação de volta: segue com o número do toque e a hora do aparelho", JSON.stringify(env?.corpo));
    ok(estado.quartos.find((q) => q.quarto === "102").servidos.length === 1, "a base ficou com 1 pequeno-almoço no 102");
    await ctx.close();
  }
  // 7. Sem internet, o horário vê-se pela hora do aparelho (a lista guardada pode ser de antes do início).
  {
    const { ctx, pagina, offline } = await abrir(browser, { noHorario: false, inicio: "00:00", fim: "23:59" });
    await pagina.getByText("Só o gerente pica fora do horário.").first().waitFor();
    await pagina.waitForTimeout(500);
    await offline(true);
    await pagina.reload();
    await pagina.getByText(/Sem internet: lista das/).waitFor({ timeout: 15000 });
    await cartao(pagina, "101").click();
    ok(await folha(pagina).getByRole("button", { name: "Picar 1 pessoa" }).count() === 1, "sem internet: dentro do horário pela hora do aparelho, pica");
    await ctx.close();
  }
  // 8. Cobrar com a ligação a falhar: nada fica na fila e a pessoa sabe que não cobrou.
  {
    const { ctx, pagina, estado, chamadas } = await abrir(browser, { cobrar: true });
    await cartao(pagina, "104").click();
    await folha(pagina).getByRole("button", { name: /Cobrar na conta do quarto/ }).waitFor();
    estado.semRede = true; // a rede cai no momento do toque (o aparelho ainda pensa que tem ligação)
    await folha(pagina).getByRole("button", { name: /Cobrar na conta do quarto/ }).click();
    await folha(pagina).getByText(/pode ter ficado registado/).waitFor({ timeout: 8000 });
    const naFila = await pagina.evaluate(() => document.body.textContent.includes("por enviar"));
    ok(!naFila, "cobrar sem resposta: aviso «pode ter ficado registado» e nada na fila");
    ok(!chamadas.some((c) => c.fn === "pequeno_almoco_picar"), "e nada chegou à base");
    // A ligação volta e a pessoa toca de novo: vai com o mesmo número do toque (a base não cobra duas vezes).
    estado.semRede = false;
    await folha(pagina).getByRole("button", { name: /Cobrar na conta do quarto/ }).click();
    await folha(pagina).getByText(/na conta do quarto/).first().waitFor();
    const env = chamadas.filter((c) => c.fn === "pequeno_almoco_picar");
    ok(env.length === 1 && env[0].corpo.p_extra === "cobrar", "ao tocar de novo, cobra uma vez");
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
