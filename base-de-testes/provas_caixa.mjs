// Provas da caixa (abertura com fundo, saídas da gaveta e contagem às cegas no fecho), feitas pela API como a aplicação.
// Uso: URL=https://<projecto>.supabase.co CHAVE=<chave publicável> SENHA=<senha dos utilizadores de teste> node provas_caixa.mjs
// Corre contra a base de testes depois de provas.mjs (precisa do restaurante Kianda ligado, com equipa e menu).
// Pode repetir-se: se encontrar uma caixa aberta, fecha-a primeiro. Nunca contra a base do BOSS.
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

// O dono e o João começam no restaurante da empresa (provas.mjs deixa o João posto em estabelecimentos).
const empresa = (await dono.rpc("eu")).d?.company_id, idJoao = (await joao.rpc("eu")).d?.user_id;
await dono.pub("establishment_select", { _establishment: null });
await dono.apagarPub("establishment_members", `user_id=eq.${idJoao}`);

// Uma venda ao balcão paga de uma só forma; devolve o total.
const menu = (await joao.rpc("menu")).d ?? [];
const artigo = Object.fromEntries(menu.flatMap((c) => c.itens).map((i) => [i.nome, i]));
async function vender(nome, forma, quem = joao) {
  const p = (await quem.rpc("abrir_balcao")).d;
  await quem.rpc("adicionar", { p_pedido: p, p_item: artigo[nome].id, p_quantidade: 1 });
  await quem.rpc("enviar", { p_pedido: p });
  const r = await quem.rpc("fechar_conta", { p_pedido: p, p_forma: forma });
  if (r.erro) throw new Error(`venda ${nome}: ${r.erro}`);
  return r.d.total;
}
ok(!!artigo["Cuca"] && !!artigo["Água 1,5 L"], "o menu do Kianda está pronto (corra primeiro provas.mjs)");

// --- começar sem caixa aberta (se uma execução anterior deixou uma, fecha-se)
let r = await dono.rpc("caixa");
if (r.d?.aberta) await dono.rpc("caixa_fechar", { p_contado: 0, p_nota: "fechada pelas provas" });

// --- quem pode
ok(!!(await publico.rpc("caixa")).erro, "sem login, a caixa não se lê");
ok(!!(await cozinha.rpc("caixa")).erro && !!(await cozinha.rpc("caixa_abrir", { p_fundo: 1000 })).erro, "a cozinha não vê nem abre a caixa");
// (com uma empresa que existe: se a função estivesse aberta, a chamada funcionava)
for (const [fn, args] of [["_demo_caixa", { p_emp: "82f4db46-13c5-487c-971e-870f389fc6a6" }], ["_demo_manter", {}]]) {
  ok(!!(await publico.rpc(fn, args)).erro && !!(await joao.rpc(fn, args)).erro, `as funções internas não se chamam de fora (${fn})`);
}
r = await joao.ver("caixas");
ok(!!r.erro || (r.d ?? []).length === 0, "as tabelas da caixa não se lêem directamente", JSON.stringify(r).slice(0, 200));
ok(!!(await joao.criar("caixas", [{ company_id: empresa, fundo: 1 }])).erro, "as tabelas da caixa não se escrevem directamente");

// --- antes de abrir
r = await joao.rpc("caixa");
ok(r.d?.gere === false && r.d.aberta === null, "o empregado vê que a caixa está fechada", JSON.stringify(r));
ok(/não está aberta/.test((await joao.rpc("caixa_saida", { p_valor: 1000, p_motivo: "Gelo" })).erro ?? ""), "sem caixa aberta não se regista uma saída");
ok(/não está aberta/.test((await joao.rpc("caixa_fechar", { p_contado: 1000 })).erro ?? ""), "sem caixa aberta não se fecha");
ok(!!(await joao.rpc("caixa_abrir", { p_fundo: -5 })).erro && !!(await joao.rpc("caixa_abrir", { p_fundo: null })).erro, "o fundo não pode ser negativo nem vazio");

// --- abrir com fundo
r = await joao.rpc("caixa_abrir", { p_fundo: 20000 });
const aberta = r.d?.aberta;
ok(aberta?.fundo === 20000 && !!aberta.aberta_em && aberta.saidas_total === 0, "o empregado abre a caixa com 20 000 Kz de fundo", JSON.stringify(r));
ok(aberta && !("esperado" in aberta) && !("numerario" in aberta), "o empregado não vê quanto devia estar na gaveta (contagem às cegas)");
ok(/já está aberta/.test((await dono.rpc("caixa_abrir", { p_fundo: 5000 })).erro ?? ""), "não se abre uma segunda caixa com uma aberta");
r = await outro.rpc("caixa");
ok(!!r.erro || r.d?.aberta?.id !== aberta?.id, "o dono de outra empresa não vê a caixa do Kianda", JSON.stringify(r).slice(0, 200));

// --- saídas da gaveta
ok(!!(await joao.rpc("caixa_saida", { p_valor: 0, p_motivo: "Gelo" })).erro, "uma saída de 0 Kz é recusada");
ok(/para que foi/.test((await joao.rpc("caixa_saida", { p_valor: 500, p_motivo: "   " })).erro ?? ""), "uma saída sem motivo é recusada");
r = await joao.rpc("caixa_saida", { p_valor: 3000, p_motivo: "  Gelo   e  carvão " });
ok(r.d?.aberta?.saidas?.length === 1 && r.d.aberta.saidas[0].motivo === "Gelo e carvão" && r.d.aberta.saidas_total === 3000,
  "a saída de 3 000 Kz fica registada com o motivo", JSON.stringify(r.d?.aberta?.saidas));
ok(!("esperado" in (r.d?.aberta ?? {})), "depois da saída, o empregado continua sem ver o esperado");

// --- vendas enquanto a caixa está aberta: só o numerário conta
const emNumerario = (await vender("Cuca", "numerario")) + (await vender("Água 1,5 L", "numerario"));
await vender("Cuca", "multicaixa");
r = await dono.rpc("caixa");
ok(r.d?.gere === true && r.d.aberta?.numerario === emNumerario && r.d.aberta.esperado === 20000 + emNumerario - 3000,
  `o gerente vê o esperado: 20 000 + ${emNumerario} em numerário − 3 000 de saídas (o Multicaixa não conta)`, JSON.stringify(r.d?.aberta));
const esperado = 20000 + emNumerario - 3000;

// --- fechar com a contagem
ok(!!(await joao.rpc("caixa_fechar", { p_contado: -1 })).erro, "o dinheiro contado não pode ser negativo");
r = await joao.rpc("caixa_fechar", { p_contado: esperado - 500, p_nota: "  Faltou troco  " });
ok(r.d?.esperado === esperado && r.d.contado === esperado - 500 && r.d.diferenca === -500 && !!r.d.fechada_em,
  "o empregado fecha: só depois de gravar vê o esperado e a diferença (−500 Kz)", JSON.stringify(r));
ok(r.d?.nota === "Faltou troco" && r.d.numerario === emNumerario && r.d.saidas_total === 3000 && !!r.d.fechada_por, "o fecho guarda a nota, o numerário, as saídas e quem fechou");
const fecho1 = r.d?.id;
r = await joao.rpc("caixa");
ok(r.d?.aberta === null && r.d.ultima?.id === fecho1 && !!r.d.ultima.fechada_por, "depois do fecho, a caixa está fechada e o último fecho aparece");
ok(r.d?.ultima && !("diferenca" in r.d.ultima) && !("esperado" in r.d.ultima) && !("numerario" in r.d.ultima), "o empregado não recebe o resultado do último fecho", JSON.stringify(r.d?.ultima));
r = await dono.rpc("caixa");
ok(r.d?.ultima?.id === fecho1 && r.d.ultima.diferenca === -500, "o gerente recebe o resultado do último fecho (−500 Kz)", JSON.stringify(r.d?.ultima));
ok(/não está aberta/.test((await joao.rpc("caixa_fechar", { p_contado: 1 })).erro ?? ""), "a mesma caixa não se fecha duas vezes");

// --- o histórico
ok(!!(await joao.rpc("caixa_fechos")).erro, "o empregado não vê o histórico dos fechos");
r = await dono.rpc("caixa_fechos");
ok(Array.isArray(r.d) && r.d[0]?.id === fecho1 && r.d[0].diferenca === -500 && r.d[0].saidas.length === 1, "o gerente vê o fecho no histórico, com a saída", JSON.stringify(r).slice(0, 300));
await vender("Cuca", "numerario");
r = await dono.rpc("caixa_fechos", { p_limite: 1 });
ok(r.d?.length === 1 && r.d[0].id === fecho1 && r.d[0].numerario === emNumerario, "uma venda depois do fecho não muda o fecho gravado");

// --- o gerente também abre e fecha; uma contagem certa dá diferença zero
r = await dono.rpc("caixa_abrir", { p_fundo: 0 });
ok(r.d?.aberta?.fundo === 0 && r.d.aberta.esperado === 0, "o gerente abre sem fundo e vê o esperado (0 Kz)", JSON.stringify(r.d?.aberta));
r = await dono.rpc("caixa_fechar", { p_contado: 0 });
ok(r.d?.diferenca === 0 && r.d.nota === null, "contagem certa: diferença zero");
r = await dono.rpc("caixa_fechos");
ok(r.d?.[0]?.diferenca === 0 && r.d[1]?.id === fecho1, "o histórico vem do mais recente para o mais antigo");

// --- estabelecimentos: cada casa tem a sua caixa, e o numerário de uma não entra na de outra
r = await dono.verPub("establishments", "select=id,code&code=eq.CXA");
let casaCxa = r.d?.[0]?.id;
if (!casaCxa) casaCxa = (await dono.criarPub("establishments", [{ company_id: empresa, name: "Kianda Caixa", code: "CXA" }])).d?.[0]?.id;
ok(!!casaCxa, "há um estabelecimento para as provas da caixa", JSON.stringify(r));
await dono.pub("establishment_select", { _establishment: casaCxa });
if (!(await dono.rpc("eu")).d?.activo) await dono.rpc("activar", { p_nome: "Kianda Caixa" });
r = await dono.rpc("caixa");
if (r.d?.aberta) await dono.rpc("caixa_fechar", { p_contado: 0 });
ok(!r.erro && (await dono.rpc("eu")).d?.casa?.id === casaCxa, "o dono está no restaurante do estabelecimento", JSON.stringify(r));
r = await dono.rpc("caixa_abrir", { p_fundo: 1000 });
const cxa = r.d?.aberta;
ok(cxa?.fundo === 1000, "o estabelecimento abre a sua caixa", JSON.stringify(r));
r = await joao.rpc("caixa_abrir", { p_fundo: 2000 });
const daEmpresa = r.d?.aberta;
ok(daEmpresa?.fundo === 2000 && daEmpresa.id !== cxa?.id, "ao mesmo tempo, o restaurante da empresa abre a dele (uma caixa aberta por casa)", JSON.stringify(r));
const vendaCxa = await vender("Cuca", "numerario", dono);
r = await dono.rpc("caixa");
ok(r.d?.aberta?.id === cxa?.id && r.d.aberta.numerario === vendaCxa && r.d.aberta.esperado === 1000 + vendaCxa,
  "a venda em numerário do estabelecimento entra na caixa dele", JSON.stringify(r.d?.aberta));
r = await joao.rpc("caixa_fechar", { p_contado: 2000 });
ok(r.d?.id === daEmpresa?.id && r.d.numerario === 0 && r.d.diferenca === 0, "e não entra na caixa do restaurante da empresa", JSON.stringify(r));
const fechoEmpresa = r.d?.id;
r = await dono.rpc("caixa_fechar", { p_contado: 1000 + vendaCxa });
ok(r.d?.id === cxa?.id && r.d.diferenca === 0, "o estabelecimento fecha a sua caixa certa");
r = await dono.rpc("caixa_fechos");
ok(r.d?.[0]?.id === cxa?.id && !r.d.some((c) => c.id === fechoEmpresa), "o histórico do estabelecimento só tem os fechos dele");
await dono.pub("establishment_select", { _establishment: null });
r = await dono.rpc("caixa_fechos");
ok(r.d?.[0]?.id === fechoEmpresa && !r.d.some((c) => c.id === cxa?.id), "o histórico do restaurante da empresa só tem os dele");

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
