// Provas das reservas de mesa, feitas pela API como a aplicação.
// Uso: URL=https://<projecto>.supabase.co CHAVE=<chave publicável> SENHA=<senha dos utilizadores de teste> node provas_reservas.mjs
// Corre contra a base de testes depois de provas.mjs (precisa do restaurante Kianda ligado, com equipa e mesas).
// Pode repetir-se: usa um dia afastado e escolhido ao acaso, e no fim cancela o que marcou. Nunca contra a base do BOSS.
const URL = process.env.URL, CHAVE = process.env.CHAVE, SENHA = process.env.SENHA;
if (!URL || !CHAVE || !SENHA) { console.error("Faltam URL, CHAVE ou SENHA."); process.exit(2); }

let passou = 0, falhou = 0;
const ok = (cond, nome, extra = "") => { cond ? passou++ : falhou++; console.log(`${cond ? "✓" : "✗"} ${nome}${cond ? "" : "  → " + extra}`); };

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
    verPub: async (tabela, q = "select=*") => ler(await fetch(`${URL}/rest/v1/${tabela}?${q}`, { headers: h })),
    criarPub: async (tabela, linhas) => ler(await fetch(`${URL}/rest/v1/${tabela}`, { method: "POST", headers: { ...h, Prefer: "return=representation" }, body: JSON.stringify(linhas) })),
    apagarPub: async (tabela, q) => ler(await fetch(`${URL}/rest/v1/${tabela}?${q}`, { method: "DELETE", headers: h })),
    ver: async (tabela, q = "select=*") => ler(await fetch(`${URL}/rest/v1/${tabela}?${q}`, { headers: { ...h, "Accept-Profile": "restaurante" } })),
    criar: async (tabela, linhas) => ler(await fetch(`${URL}/rest/v1/${tabela}`, { method: "POST", headers: { ...h, "Content-Profile": "restaurante", Prefer: "return=representation" }, body: JSON.stringify(linhas) })),
  };
}

const dono = cliente(await entrar("dono@kianda.teste"));
const joao = cliente(await entrar("joao@kianda.teste"));
const cozinha = cliente(await entrar("cozinha@kianda.teste"));
const outro = cliente(await entrar("dono@outra.teste"));
const publico = cliente(null);

// O dono e o João no restaurante da empresa (provas.mjs deixa o João posto em estabelecimentos).
const empresa = (await dono.rpc("eu")).d?.company_id, idJoao = (await joao.rpc("eu")).d?.user_id;
await dono.pub("establishment_select", { _establishment: null });
await dono.apagarPub("establishment_members", `user_id=eq.${idJoao}`);

// Um dia afastado (Luanda é UTC+1): as horas escrevem-se com o fuso, como o ecrã as envia.
const dia = new Date(Date.now() + (200 + Math.floor(Math.random() * 300)) * 86400000).toISOString().slice(0, 10);
const as = (hhmm, d = dia) => `${d}T${hhmm}:00+01:00`;
const mesas = (await joao.rpc("sala")).d.areas.flatMap((a) => a.mesas);
const livres = mesas.filter((m) => !m.pedido);
const [A, B] = livres;
ok(!!A && !!B, "há duas mesas livres no Kianda (corra primeiro provas.mjs)");
const marcar = (quem, campos) => quem.rpc("reserva_guardar", { p_telefone: "923 000 000", p_pessoas: 2, ...campos });
const marcadas = [];

// --- quem pode
ok(!!(await publico.rpc("reservas")).erro, "sem login, as reservas não se lêem");
ok(!!(await cozinha.rpc("reservas")).erro && !!(await marcar(cozinha, { p_nome: "X", p_quando: as("20:00") })).erro, "a cozinha não vê nem marca reservas");
for (const [fn, args] of [["_demo_reservas", { p_emp: "82f4db46-13c5-487c-971e-870f389fc6a6" }], ["_reserva_choque", { p_mesa: A.id, p_quando: as("20:00"), p_duracao: 60, p_excepto: null }]]) {
  ok(!!(await publico.rpc(fn, args)).erro && !!(await joao.rpc(fn, args)).erro, `as funções internas não se chamam de fora (${fn})`);
}
r = await joao.ver("reservas");
ok(!!r.erro || (r.d ?? []).length === 0, "a tabela das reservas não se lê directamente", JSON.stringify(r).slice(0, 160));
ok(!!(await joao.criar("reservas", [{ company_id: empresa, nome: "X", pessoas: 2, quando: as("20:00") }])).erro, "a tabela das reservas não se escreve directamente");

// --- marcar
var r = await marcar(joao, { p_nome: "  ", p_quando: as("20:00") });
ok(/nome/.test(r.erro ?? ""), "sem nome não se marca", JSON.stringify(r));
ok(/quantas pessoas/.test((await marcar(joao, { p_nome: "Silva", p_pessoas: 0, p_quando: as("20:00") })).erro ?? ""), "zero pessoas não se marca");
ok(/já passou/.test((await marcar(joao, { p_nome: "Silva", p_quando: "2020-01-01T20:00:00+01:00" })).erro ?? ""), "uma hora que já passou não se marca");
r = await marcar(joao, { p_nome: "  Família   Silva ", p_telefone: "+244 923-111-222 (casa)", p_pessoas: 4, p_quando: as("20:00"), p_mesa: A.id, p_nota: " Aniversário " });
const silva = r.d;
ok(silva?.nome === "Família Silva" && silva.telefone === "+244 923111222" && silva.estado === "marcada" && silva.mesa?.id === A.id && silva.nota === "Aniversário" && silva.duracao === 120,
  "o empregado marca uma reserva com mesa: nome e telefone arrumados, 2 horas por omissão", JSON.stringify(r));
marcadas.push(silva?.id);
r = await marcar(joao, { p_nome: "Pedro", p_quando: as("21:00"), p_mesa: A.id });
ok(/já está reservada às 20h00 \(Família Silva\)/.test(r.erro ?? ""), "a mesma mesa não se reserva por cima de outra reserva", JSON.stringify(r));
r = await marcar(joao, { p_nome: "Pedro", p_quando: as("22:00"), p_mesa: A.id });
ok(r.d?.mesa?.id === A.id, "duas horas depois, a mesma mesa já se reserva", JSON.stringify(r));
const pedro = r.d; marcadas.push(pedro?.id);
r = await marcar(joao, { p_nome: "Grupo grande", p_pessoas: 99, p_quando: as("13:00"), p_mesa: B.id });
ok(/pessoas e a mesa .* tem \d+ lugares/.test(r.d?.aviso ?? ""), "mais pessoas do que lugares: marca, com aviso", JSON.stringify(r));
const grande = r.d; marcadas.push(grande?.id);
r = await marcar(dono, { p_nome: "Sem mesa", p_quando: as("19:30") });
ok(r.d?.mesa === null && r.d.aviso === null, "o gerente marca uma reserva ainda sem mesa", JSON.stringify(r));
const semMesa = r.d; marcadas.push(semMesa?.id);

// --- a lista do dia
r = await joao.rpc("reservas", { p_dia: dia });
ok(r.d?.dia === dia && r.d.reservas.map((x) => x.nome).join("|") === "Grupo grande|Sem mesa|Família Silva|Pedro", "a lista do dia vem por hora", JSON.stringify(r.d?.reservas?.map((x) => x.nome)));
ok((await outro.rpc("reservas", { p_dia: dia })).d?.reservas?.length === 0 || !!(await outro.rpc("reservas", { p_dia: dia })).erro, "outra empresa não vê as reservas do Kianda");

// --- mudar
r = await marcar(joao, { p_reserva: pedro?.id, p_nome: "Pedro", p_quando: as("21:30"), p_mesa: A.id });
ok(/já está reservada/.test(r.erro ?? ""), "mudar para cima de outra reserva da mesma mesa é recusado");
r = await marcar(joao, { p_reserva: silva?.id, p_nome: "Família Silva", p_pessoas: 5, p_quando: as("20:00"), p_mesa: A.id, p_nota: "Aniversário, bolo às 21h" });
ok(r.d?.pessoas === 5 && r.d.nota === "Aniversário, bolo às 21h", "muda-se uma reserva marcada (a própria reserva não choca consigo)", JSON.stringify(r));

// --- faltou e cancelada
ok(/inválido/.test((await joao.rpc("reserva_estado", { p_reserva: pedro?.id, p_estado: "sentada" })).erro ?? ""), "«sentada» não se escreve à mão (só ao sentar)");
r = await joao.rpc("reserva_estado", { p_reserva: pedro?.id, p_estado: "cancelada" });
ok(r.d?.estado === "cancelada", "o cliente desmarcou: a reserva fica cancelada");
ok(!!(await marcar(joao, { p_reserva: pedro?.id, p_nome: "Pedro", p_quando: as("22:00") })).erro, "uma reserva cancelada já não se muda");
ok(!!(await joao.rpc("reserva_estado", { p_reserva: pedro?.id, p_estado: "faltou" })).erro, "nem muda de estado outra vez");
r = await marcar(joao, { p_nome: "Outro Pedro", p_quando: as("21:30"), p_mesa: A.id });
ok(/já está reservada às 20h00/.test(r.erro ?? ""), "a reserva das 20h00 continua a guardar a mesa até às 22h00");
r = await marcar(joao, { p_nome: "Outro Pedro", p_quando: as("22:00"), p_mesa: A.id });
ok(!!r.d, "com a das 22h00 cancelada, a mesa volta a ficar livre a essa hora", JSON.stringify(r)); marcadas.push(r.d?.id);

// --- sentar
ok(/Escolha a mesa/.test((await joao.rpc("reserva_sentar", { p_reserva: semMesa?.id })).erro ?? ""), "sem mesa não se senta: pede a mesa");
const ocupada = mesas.find((m) => m.pedido);
if (ocupada) ok(/está ocupada/.test((await joao.rpc("reserva_sentar", { p_reserva: semMesa?.id, p_mesa: ocupada.id })).erro ?? ""), "numa mesa ocupada não se senta");
// uma mesa guardada para outra reserva a partir de agora não serve para sentar quem chegou

const agoraMais = (min) => new Date(Date.now() + min * 60000).toISOString();
const guardada = (await marcar(joao, { p_nome: "Guardada", p_quando: agoraMais(30), p_mesa: B.id })).d;
marcadas.push(guardada?.id);
r = await joao.rpc("reserva_sentar", { p_reserva: semMesa?.id, p_mesa: B.id });
ok(/está reservada às .*\(Guardada\)/.test(r.erro ?? ""), "não se senta ninguém numa mesa reservada para daqui a pouco", JSON.stringify(r));
await joao.rpc("reserva_estado", { p_reserva: guardada?.id, p_estado: "cancelada" });

r = await joao.rpc("reserva_sentar", { p_reserva: semMesa?.id, p_mesa: B.id });
const pedidoB = r.d;
ok(typeof pedidoB === "string", "o cliente chegou: sentar abre a mesa", JSON.stringify(r));
r = await joao.rpc("pedido", { p_pedido: pedidoB });
ok(r.d?.mesa_nome === B.nome && r.d.pessoas === 2, "o pedido é da mesa escolhida, com as pessoas da reserva", JSON.stringify(r.d).slice(0, 200));
r = await joao.rpc("reservas", { p_dia: dia });
const sentada = r.d?.reservas?.find((x) => x.id === semMesa?.id);
ok(sentada?.estado === "sentada" && sentada.pedido_id === pedidoB && sentada.mesa?.id === B.id, "a reserva fica sentada, com a mesa e o pedido", JSON.stringify(sentada));
ok(!!(await joao.rpc("reserva_sentar", { p_reserva: semMesa?.id })).erro, "a mesma reserva não se senta duas vezes");
ok(/está ocupada/.test((await joao.rpc("reserva_sentar", { p_reserva: grande?.id })).erro ?? ""), "outra reserva da mesma mesa, com a mesa ocupada, não se senta");
await joao.rpc("cancelar_pedido", { p_pedido: pedidoB });

// --- estabelecimentos: cada casa tem as suas reservas
r = await dono.verPub("establishments", "select=id,code&code=eq.CXA");
let casa = r.d?.[0]?.id;
if (!casa) casa = (await dono.criarPub("establishments", [{ company_id: empresa, name: "Kianda Caixa", code: "CXA" }])).d?.[0]?.id;
await dono.pub("establishment_select", { _establishment: casa });
if (!(await dono.rpc("eu")).d?.activo) await dono.rpc("activar", { p_nome: "Kianda Caixa" });
r = await dono.rpc("reservas", { p_dia: dia });
ok(Array.isArray(r.d?.reservas) && r.d.reservas.length === 0, "no estabelecimento não aparecem as reservas do restaurante da empresa", JSON.stringify(r));
ok(/Mesa não encontrada/.test((await marcar(dono, { p_nome: "Y", p_quando: as("20:00"), p_mesa: A.id })).erro ?? ""), "uma mesa do restaurante da empresa não se reserva no estabelecimento");
await dono.pub("establishment_select", { _establishment: null });

// --- arrumar: cancela o que ficou marcado
for (const id of marcadas.filter(Boolean)) await dono.rpc("reserva_estado", { p_reserva: id, p_estado: "cancelada" });
r = await dono.rpc("reservas", { p_dia: dia });
ok((r.d?.reservas ?? []).every((x) => x.estado !== "marcada"), "no fim, nenhuma reserva das provas fica marcada");

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
