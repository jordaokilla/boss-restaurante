// Provas da revisão de 23/12/2026: a mesa ocupada e o QR, e o fecho da conta com artigos por entregar.
// Migração 20270613090000_restaurante_mesa_ocupada_e_conta_por_entregar.sql do appbossao.
// Uso: URL=https://<projecto>.supabase.co CHAVE=<chave publicável> SENHA=<senha de teste> node provas_mesa_e_conta.mjs
// Corre contra a base de testes, com o restaurante da «Restaurante Kianda (teste)» já ligado. Nunca contra a base do BOSS.
const URL = process.env.URL, CHAVE = process.env.CHAVE, SENHA = process.env.SENHA;
if (!URL || !CHAVE || !SENHA) { console.error("Faltam URL, CHAVE ou SENHA."); process.exit(2); }
if (URL.includes("dobrnawzvftlquhyonkn")) { console.error("Esta é a base do BOSS. As provas só correm na base de testes."); process.exit(2); }

let passou = 0, falhou = 0;
const ok = (cond, nome, extra = "") => { cond ? passou++ : falhou++; console.log(`${cond ? "✓" : "✗"} ${nome}${cond ? "" : "  → " + extra}`); };
const js = (x) => JSON.stringify(x);

async function entrar(email) {
  const r = await fetch(`${URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: CHAVE, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: SENHA }) });
  const j = await r.json();
  if (!j.access_token) throw new Error(`login ${email}: ${JSON.stringify(j)}`);
  return j.access_token;
}
function cliente(token) {
  const h = { apikey: CHAVE, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const ler = async (r) => { const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null; } catch { d = t; } return r.ok ? { d } : { erro: d?.message ?? String(t), estado: r.status }; };
  return {
    rpc: async (fn, args = {}) => ler(await fetch(`${URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { ...h, "Content-Profile": "restaurante" }, body: JSON.stringify(args) })),
    pub: async (fn, args = {}) => ler(await fetch(`${URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: h, body: JSON.stringify(args) })),
    ver: async (tabela, q = "select=*") => ler(await fetch(`${URL}/rest/v1/${tabela}?${q}`, { headers: { ...h, "Accept-Profile": "restaurante" } })),
  };
}

const dono = cliente(await entrar("dono@kianda.teste"));
const joao = cliente(await entrar("joao@kianda.teste"));
const cozinha = cliente(await entrar("cozinha@kianda.teste"));
const publico = cliente(null);

// A casa do João: o dono trabalha na mesma (o restaurante é por estabelecimento).
const eu = (await joao.rpc("eu")).d;
if (!eu?.activo) throw new Error("O restaurante da Kianda não está ligado na base de testes: " + js(eu));
await dono.pub("establishment_select", { _establishment: eu.casa?.id ?? null });

// Mesas livres desta casa e um artigo de cada estação.
const sala = (await joao.rpc("sala")).d;
const livres = sala.areas.flatMap((a) => a.mesas).filter((m) => !m.pedido).sort(() => Math.random() - 0.5);
if (livres.length < 4) throw new Error("Preciso de 4 mesas livres na sala do João.");
const menu = (await joao.rpc("menu")).d;
const artigos = menu.flatMap((c) => c.itens).filter((a) => !a.esgotado);
const mesas = (await dono.ver("mesas", `select=id,codigo&id=in.(${livres.map((m) => m.id).join(",")})`)).d;
const codigoQr = (id) => mesas.find((m) => m.id === id).codigo;
const caixa = (await joao.rpc("caixa")).d;
if (caixa && caixa.obrigatoria && !caixa.aberta) await dono.rpc("caixa_abrir", { p_fundo: 0 });

async function abrir(mesa) {
  const r = await joao.rpc("abrir_mesa", { p_mesa: mesa.id, p_pessoas: 2 });
  if (r.erro) throw new Error("abrir_mesa: " + r.erro);
  return r.d;
}
async function lancar(pedido, n = 2) {
  for (const a of artigos.slice(0, n)) await joao.rpc("adicionar", { p_pedido: pedido, p_item: a.id, p_quantidade: 1 });
  await joao.rpc("enviar", { p_pedido: pedido });
  return (await joao.rpc("pedido", { p_pedido: pedido })).d;
}

// ======================================================================================================
// 1. A mesa ocupada e o QR
// ======================================================================================================
const m1 = livres[0];
const qr = codigoQr(m1.id);
const p1 = await abrir(m1);
let ped = (await joao.rpc("pedido", { p_pedido: p1 })).d;
const codigo = ped.codigo_visita;
ok(/^\d{4}$/.test(codigo ?? ""), "a mesa aberta mostra ao empregado um código de 4 algarismos", js(ped));
ok(ped.telemoveis === 0, "ninguém entrou ainda pelo telemóvel", js(ped.telemoveis));

let e = (await publico.rpc("publico_estado", { p_codigo: qr, p_chave: null })).d;
ok(e?.aberta === true && e.precisa_codigo === true && !e.linhas && e.total === undefined, "um estranho que lê o QR da mesa ocupada só vê que está ocupada: nem artigos nem total", js(e));
let r = await publico.rpc("publico_pedir", { p_codigo: qr, p_linhas: [{ item: artigos[0].id, quantidade: 1 }], p_chave: null });
ok(/código/i.test(r.erro ?? ""), "sem o código, o estranho não consegue pedir", js(r));
r = await publico.rpc("publico_chamar", { p_codigo: qr, p_tipo: "empregado", p_chave: null });
ok(/código/i.test(r.erro ?? ""), "sem o código, o estranho não consegue chamar o empregado", js(r));
r = await publico.rpc("publico_chamar", { p_codigo: qr, p_tipo: "conta", p_chave: "inventada" });
ok(/código/i.test(r.erro ?? ""), "uma chave inventada não serve", js(r));

// Quem está sentado (recebeu o código do empregado): dois telemóveis da mesma mesa.
r = await publico.rpc("publico_entrar", { p_codigo: qr, p_visita: codigo, p_aparelho: "telemovel-ana-0001" });
const chave = r.d?.chave;
ok(r.d?.ok === true && typeof chave === "string" && chave.length > 10, "com o código certo, o primeiro telemóvel da mesa entra", js(r));
r = await publico.rpc("publico_entrar", { p_codigo: qr, p_visita: codigo, p_aparelho: "telemovel-rui-0002" });
ok(r.d?.ok === true && r.d.chave === chave, "o segundo telemóvel da mesma mesa também entra", js(r));
await publico.rpc("publico_entrar", { p_codigo: qr, p_visita: codigo, p_aparelho: "telemovel-ana-0001" });
ped = (await joao.rpc("pedido", { p_pedido: p1 })).d;
ok(ped.telemoveis === 2, "o empregado vê que entraram 2 telemóveis (entrar outra vez não conta duas vezes)", js(ped.telemoveis));
r = await publico.rpc("publico_entrar", { p_codigo: qr, p_visita: codigo });
ok(r.d?.ok === true, "um telemóvel antigo (sem identificador) continua a entrar", js(r));
ped = (await joao.rpc("pedido", { p_pedido: p1 })).d;
ok(ped.telemoveis === 3, "e também conta", js(ped.telemoveis));

r = await publico.rpc("publico_pedir", { p_codigo: qr, p_linhas: [{ item: artigos[0].id, quantidade: 1 }], p_chave: chave });
ok(r.d?.linhas === 1 && r.d.confirmacao === true, "quem entrou pede, e o pedido fica à espera do empregado", js(r));

// «Mudar o código»: quem tinha entrado sai.
r = await joao.rpc("codigo_novo", { p_pedido: p1 });
const codigo2 = r.d?.codigo;
ok(/^\d{4}$/.test(codigo2 ?? "") && codigo2 !== codigo && r.d.sairam === 3, "o empregado muda o código: código novo e os 3 telemóveis saem", js(r));
e = (await publico.rpc("publico_estado", { p_codigo: qr, p_chave: chave })).d;
ok(e?.precisa_codigo === true, "a chave de antes deixa de servir", js(e));
r = await publico.rpc("publico_pedir", { p_codigo: qr, p_linhas: [{ item: artigos[0].id, quantidade: 1 }], p_chave: chave });
ok(/código/i.test(r.erro ?? ""), "quem tinha entrado já não consegue pedir", js(r));
r = await publico.rpc("publico_entrar", { p_codigo: qr, p_visita: codigo, p_aparelho: "telemovel-ana-0001" });
ok(r.d?.ok === false && r.d.motivo === "errado", "o código antigo já não abre a mesa", js(r));
r = await publico.rpc("publico_entrar", { p_codigo: qr, p_visita: codigo2, p_aparelho: "telemovel-ana-0001" });
ok(r.d?.ok === true && r.d.chave !== chave, "com o código novo, entra-se outra vez (chave nova)", js(r));
ped = (await joao.rpc("pedido", { p_pedido: p1 })).d;
ok(ped.telemoveis === 1 && ped.por_confirmar === 1, "o pedido feito antes continua à espera de confirmação; agora há 1 telemóvel", js(ped));
ok(!!(await cozinha.rpc("codigo_novo", { p_pedido: p1 })).erro, "a cozinha não muda o código da mesa");
ok(!!(await publico.rpc("codigo_novo", { p_pedido: p1 })).erro, "sem login, ninguém muda o código");

// Adivinhar o código: 10 errados na mesma visita fecham a entrada até o empregado mudar o código.
const errado = codigo2 === "0000" ? "0001" : "0000";
let motivos = [];
// Já houve 1 errado (o código antigo): mais 7 fazem os 8 da janela.
for (let i = 0; i < 7; i++) motivos.push((await publico.rpc("publico_entrar", { p_codigo: qr, p_visita: errado })).d?.motivo);
ok(motivos.every((m) => m === "errado"), "até 8 códigos errados: «Código errado»", js(motivos));
r = await publico.rpc("publico_entrar", { p_codigo: qr, p_visita: codigo2 });
ok(r.d?.motivo === "bloqueado", "ao fim de 8 em 10 minutos, nem o certo entra até a janela acabar", js(r));
// A janela de 10 minutos não se pode esperar aqui: o limite da visita prova-se direto na base (ver o SQL abaixo).

// ======================================================================================================
// 2. O fecho da conta com artigos por entregar
// ======================================================================================================
const m2 = livres[1];
const p2 = await abrir(m2);
ped = await lancar(p2, 2);
const [l1, l2] = ped.linhas.filter((l) => l.estado === "enviado");
ok(ped.por_entregar === 2, "dois artigos enviados ficam por entregar", js(ped.por_entregar));
r = await joao.rpc("fechar_conta", { p_pedido: p2, p_forma: "numerario" });
ok(/Faltam entregar 2 artigos/.test(r.erro ?? ""), "a conta da mesa NÃO fecha com artigos por entregar", js(r));
r = await joao.rpc("fechar_conta", { p_pedido: p2, p_forma: null, p_partes: [{ forma: "numerario", valor: 1 }, { forma: "multicaixa", valor: 1 }] });
ok(/entregar/.test(r.erro ?? "") || /soma/.test(r.erro ?? ""), "dividir a conta também não passa", js(r));
r = await joao.rpc("facturar_parte", { p_pedido: p2, p_linhas: [{ linha: l1.id, quantidade: 1 }], p_forma: "numerario" });
ok(/Falta entregar 1 artigo/.test(r.erro ?? ""), "nem a factura separada de uma pessoa com um artigo por entregar", js(r));

// A cozinha começa e acaba um; o empregado serve-o: a parte dessa pessoa já se paga.
await cozinha.rpc("avancar", { p_linhas: [l1.id], p_estado: "pronto" }).then(async (x) => {
  if (x.erro) await dono.rpc("avancar", { p_linhas: [l1.id], p_estado: "pronto" });
});
ped = (await joao.rpc("pedido", { p_pedido: p2 })).d;
ok(ped.linhas.find((l) => l.id === l1.id).estado === "pronto" && ped.por_entregar === 2, "pronto ainda não é entregue", js(ped.linhas.map((l) => l.estado)));
r = await joao.rpc("avancar", { p_linhas: [l1.id], p_estado: "servido" });
ok(r.d === 1, "o empregado marca-o como servido", js(r));
r = await joao.rpc("facturar_parte", { p_pedido: p2, p_linhas: [{ linha: l1.id, quantidade: 1 }], p_forma: "numerario" });
ok(r.d?.fechado === false && !!r.d.factura_numero, "a pessoa do artigo servido paga a sua parte; a mesa continua aberta", js(r));
r = await joao.rpc("fechar_conta", { p_pedido: p2, p_forma: "numerario" });
ok(/Falta entregar 1 artigo/.test(r.erro ?? ""), "o resto ainda não fecha: falta 1", js(r));

// O cliente já não quer o outro: o empregado anula (a estação ainda não o começou).
r = await joao.rpc("anular_linha", { p_linha: l2.id, p_motivo: "Cliente desistiu" });
ok(!r.erro, "o empregado anula o que a cozinha ainda não começou, com motivo", js(r));
ped = (await joao.rpc("pedido", { p_pedido: p2 })).d;
ok(ped.estado === "aberto" && ped.total === 0 && ped.por_entregar === 0, "sem nada por pagar nem por entregar", js(ped));

// Mesa 3: tudo servido de uma vez (restaurante sem ecrã da cozinha) e a conta fecha.
const m3 = livres[2];
const p3 = await abrir(m3);
ped = await lancar(p3, 2);
r = await joao.rpc("avancar", { p_linhas: ped.linhas.map((l) => l.id), p_estado: "servido" });
ok(r.d === 2, "«Marcar tudo como servido» de uma vez, mesmo sem ecrã da cozinha", js(r));
r = await joao.rpc("fechar_conta", { p_pedido: p3, p_forma: "multicaixa" });
ok(r.d?.fechado === true, "com tudo servido, a conta fecha", js(r));

// Mesa 4: a cozinha já começou e o cliente desiste: o empregado não anula, o gerente sim.
const m4 = livres[3];
const p4 = await abrir(m4);
ped = await lancar(p4, 1);
const l4 = ped.linhas[0];
await cozinha.rpc("avancar", { p_linhas: [l4.id], p_estado: "a_preparar" }).then(async (x) => {
  if (x.erro || x.d === 0) await dono.rpc("avancar", { p_linhas: [l4.id], p_estado: "a_preparar" });
});
r = await joao.rpc("anular_linha", { p_linha: l4.id, p_motivo: "Cliente desistiu" });
ok(/gerente/i.test(r.erro ?? ""), "depois de a cozinha começar, o empregado não anula", js(r));
r = await dono.rpc("anular_linha", { p_linha: l4.id, p_motivo: "Cliente desistiu" });
ok(!r.erro, "o gerente anula", js(r));
r = await joao.rpc("cancelar_pedido", { p_pedido: p4, p_por_enviar: 0 });
ok(!r.erro, "e a mesa fecha sem consumo", js(r));

// Balcão: paga-se primeiro e a cozinha faz depois (não muda).
const b = (await joao.rpc("abrir_balcao")).d;
await lancar(b, 1);
r = await joao.rpc("fechar_conta", { p_pedido: b, p_forma: "numerario" });
ok(r.d?.fechado === true, "ao balcão, a conta fecha antes de a cozinha entregar (como sempre)", js(r));

// Arrumar: a mesa 1 e a mesa 2 ficam sem consumo.
for (const p of [p1, p2]) {
  const x = (await joao.rpc("pedido", { p_pedido: p })).d;
  if (x.por_confirmar > 0) await joao.rpc("responder_cliente", { p_pedido: p, p_aceitar: false });
  const y = (await joao.rpc("pedido", { p_pedido: p })).d;
  for (const l of y.linhas.filter((l) => !["anulado", "por_enviar", "por_confirmar"].includes(l.estado) && l.facturada < l.quantidade)) {
    await dono.rpc("anular_linha", { p_linha: l.id, p_motivo: "Fim das provas" });
  }
  const z = (await joao.rpc("pedido", { p_pedido: p })).d;
  if (z.estado === "aberto" && z.facturas.length === 0) await joao.rpc("cancelar_pedido", { p_pedido: p, p_por_enviar: 0 });
}

console.log(`\n${passou} passaram, ${falhou} falharam.`);
process.exit(falhou ? 1 : 0);
