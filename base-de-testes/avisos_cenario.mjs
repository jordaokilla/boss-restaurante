// Cenário para ver os avisos da sala na base de testes (as tabelas dos avisos só se lêem com a chave de serviço:
// depois de correr, confira com SQL em restaurante.avisos, _aviso_mensagem e _aviso_destinatarios).
// Uso: URL=… CHAVE=… SENHA=… node avisos_cenario.mjs   → escreve o id do pedido usado.
const URL = process.env.URL, CHAVE = process.env.CHAVE, SENHA = process.env.SENHA;
async function entrar(email) {
  const j = await (await fetch(`${URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: CHAVE, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: SENHA }) })).json();
  return j.access_token;
}
const cliente = (token) => async (fn, args = {}) => {
  const r = await fetch(`${URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: CHAVE, "Content-Type": "application/json", "Content-Profile": "restaurante", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(args) });
  const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  if (!r.ok) throw new Error(`${fn}: ${d?.message ?? t}`); return d;
};
const dono = cliente(await entrar("dono@kianda.teste")), joao = cliente(await entrar("joao@kianda.teste")), cozinha = cliente(await entrar("cozinha@kianda.teste")), publico = cliente(null);
const tokDono = await entrar("dono@kianda.teste");
await fetch(`${URL}/rest/v1/rpc/establishment_select`, { method: "POST", headers: { apikey: CHAVE, "Content-Type": "application/json", Authorization: `Bearer ${tokDono}` }, body: JSON.stringify({ _establishment: null }) });
const eu = await joao("eu");
const mesa = (await joao("sala")).areas.flatMap((a) => a.mesas).find((m) => !m.pedido);
const pedido = await joao("abrir_mesa", { p_mesa: mesa.id, p_pessoas: 2 });
const visita = (await joao("pedido", { p_pedido: pedido })).codigo_visita;
const codigo = (await fetch(`${URL}/rest/v1/mesas?select=codigo&id=eq.${mesa.id}`, { headers: { apikey: CHAVE, Authorization: `Bearer ${tokDono}`, "Accept-Profile": "restaurante" } }).then((r) => r.json()))[0].codigo;
const chave = (await publico("publico_entrar", { p_codigo: codigo, p_visita: visita })).chave;
const itens = (await joao("menu")).flatMap((c) => c.itens).filter((i) => !i.esgotado);
// 1. o cliente chama o empregado (duas vezes: um só aviso)
await publico("publico_chamar", { p_codigo: codigo, p_tipo: "empregado", p_chave: chave });
await joao("atender_chamada", { p_pedido: pedido });
// 2. o cliente pede dois artigos pelo telemóvel (um só aviso)
await publico("publico_pedir", { p_codigo: codigo, p_linhas: [{ item: itens[0].id, quantidade: 1 }, { item: itens[1].id, quantidade: 2 }], p_chave: chave }).catch((e) => console.log("pedir:", e.message));
// 3. o empregado confirma e envia; a cozinha marca tudo pronto
await joao("responder_cliente", { p_pedido: pedido, p_aceitar: true }).catch((e) => console.log("responder:", e.message));
await joao("enviar", { p_pedido: pedido }).catch(() => {});
const fila = (await joao("pedido", { p_pedido: pedido })).linhas.filter((l) => ["enviado", "a_preparar"].includes(l.estado)).map((l) => l.id);
await cozinha("avancar", { p_linhas: fila, p_estado: "pronto" }).catch((e) => console.log("avancar:", e.message));
// 4. o cliente pede a conta
await publico("publico_chamar", { p_codigo: codigo, p_tipo: "conta", p_chave: chave }).catch((e) => console.log("conta:", e.message));
console.log(JSON.stringify({ pedido, mesa: mesa.nome, joao: eu.user_id, linhas_prontas: fila.length }));
