// Dados de um restaurante de exemplo, para simular a base no navegador (provas_navegador.mjs). Não vêm de nenhuma base.
const EMP = "0b7a6e2e-5d0c-4d5a-9a52-3a1f3c9b2e11";
const COZ = "c0c0c0c0-0000-4000-8000-000000000001", BAR = "c0c0c0c0-0000-4000-8000-000000000002";
export const ESTACOES = [{ id: COZ, nome: "Cozinha", tipo: "cozinha" }, { id: BAR, nome: "Bar", tipo: "bar" }];
const item = (n, nome, preco, extra = {}) => ({ id: `11111111-0000-4000-8000-0000000000${n}`, product_id: `22222222-0000-4000-8000-0000000000${n}`, nome, descricao: null, preco, foto: null, esgotado: false, visivel: true, ...extra });
export const MENU = [
  { id: "33333333-0000-4000-8000-000000000001", nome: "Pratos", estacao_id: COZ, itens: [item(11, "Mufete", 9500), item(12, "Calulu de peixe", 8000), item(13, "Bife à casa", 11000), item(14, "Funge com moamba", 7500), item(15, "Doce de ginguba", 3000, { esgotado: true })] },
  { id: "33333333-0000-4000-8000-000000000002", nome: "Bebidas", estacao_id: BAR, itens: [item(21, "Cuca", 1200), item(22, "Água 1,5 L", 1200), item(23, "Sumo de múcua", 2000)] },
];
export const artigo = (nome) => MENU.flatMap((c) => c.itens).find((a) => a.nome === nome);
const mesa = (n, pedido = null) => ({ id: `44444444-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`, nome: String(n), lugares: 4, pedido });
const resumo = (id, numero, mesa_nome, total, desde) => ({ id, numero, tipo: mesa_nome ? "mesa" : "balcao", mesa_id: null, mesa_nome, pessoas: 2, estado: "aberto", aberto_em: desde, chamada_em: null, conta_pedida_em: null, codigo_visita: null, total, pago: 0, por_confirmar: 0, por_enviar: 0, prontos: 0 });
export const PEDIDO_3 = "55555555-0000-4000-8000-000000000003";

export function fixtures(papel = "empregado") {
  const agora = Date.now();
  const desde = new Date(agora - 35 * 60000).toISOString();
  const eu = {
    user_id: papel === "empregado" ? "66666666-0000-4000-8000-000000000001" : "66666666-0000-4000-8000-000000000002",
    nome: papel === "empregado" ? "João Manuel" : "Carlos Cozinha", company_id: EMP, empresa: "Sabor de Angola (teste)", gere_empresa: false,
    activo: true, modulo: "activo", ja_configurado: true, demonstracao: false, bloqueio: null, papel,
    restaurante: { nome: "Sabor de Angola", cliente_pode_pedir: true, pedidos_directos: false, codigo_visita: false, largura_talao: 80 },
    estacoes: ESTACOES, casa: null, casas: [], sem_casa: false, restaurante_da_empresa: true, preso_a_casas: false,
  };
  const p3 = { ...resumo(PEDIDO_3, 41, "3", 21400, desde), mesa_id: mesa(3).id };
  const sala = {
    areas: [
      { id: "77777777-0000-4000-8000-000000000001", nome: "Sala", mesas: [mesa(1), mesa(2), mesa(3, p3), mesa(4), mesa(5), mesa(6)] },
      { id: "77777777-0000-4000-8000-000000000002", nome: "Esplanada", mesas: [mesa(7), mesa(8)] },
    ],
    balcao: [],
  };
  const pedido3 = {
    ...p3,
    linhas: [
      { id: "l1", product_id: artigo("Mufete").product_id, nome: "Mufete", quantidade: 2, nota: null, preco: 9500, estado: "servido", origem: "equipa", estacao_id: COZ, facturada: 0, criado_em: desde, anulado_motivo: null },
      { id: "l2", product_id: artigo("Cuca").product_id, nome: "Cuca", quantidade: 2, nota: null, preco: 1200, estado: "servido", origem: "equipa", estacao_id: BAR, facturada: 0, criado_em: desde, anulado_motivo: null },
    ],
    facturas: [], pagamentos: [], fechado_em: null,
  };
  return { eu, sala, menu: MENU, pedidos: { [PEDIDO_3]: pedido3 } };
}
