"use client";
import { tocar } from "./som";
import type { Eu, PedidoResumo, Sala } from "./tipos";

type Visto = { chamada: string | null; conta: boolean; porConfirmar: number; prontos: number; anulacoes: number };

/** O que este aparelho já viu de cada pedido aberto. Nulo até à primeira sala: ao abrir, nada toca. */
let vistos: Map<string, Visto> | null = null;
let empresa: string | null = null;

/** Uma mesa em que o cliente está à espera de alguém: chamou o empregado ou pediu a conta pelo telemóvel. */
export type ChamadaDeMesa = { pedido: PedidoResumo; tipo: "chamou" | "conta"; desde: string; chave: string };

const NENHUMA: ChamadaDeMesa[] = [];
let chamadas: ChamadaDeMesa[] = NENHUMA;
/** Contas pedidas cuja mesa já foi aberta neste aparelho: saem da faixa (a conta só deixa a sala quando é paga). */
const contasVistas = new Set<string>();
const ouvintes = new Set<() => void>();

export const chamadasDeMesa = () => chamadas;
export const semChamadas = () => NENHUMA;
export function ouvirChamadas(cb: () => void): () => void {
  ouvintes.add(cb);
  return () => ouvintes.delete(cb);
}

function guardarChamadas(novas: ChamadaDeMesa[]) {
  if (novas.map((c) => c.chave).join() === chamadas.map((c) => c.chave).join()) return;
  chamadas = novas;
  for (const o of ouvintes) o();
}

/** A mesa foi aberta neste aparelho. Quem chamou fica na faixa até alguém carregar em «Já fui». */
export function mesaAberta(pedido: string) {
  for (const c of chamadas) if (c.pedido.id === pedido && c.tipo === "conta") contasVistas.add(c.chave);
  guardarChamadas(chamadas.filter((c) => !contasVistas.has(c.chave)));
}

/** Só o que o cliente pediu: quando é a equipa a marcar a conta, `chamada_em` fica vazio. A mais antiga primeiro. */
function chamadasDe(pedidos: PedidoResumo[]): ChamadaDeMesa[] {
  return pedidos
    .flatMap((p): ChamadaDeMesa[] => {
      if (!p.chamada_em) return [];
      const conta = p.estado === "conta_pedida";
      const desde = conta ? (p.conta_pedida_em ?? p.chamada_em) : p.chamada_em;
      return [{ pedido: p, tipo: conta ? "conta" : "chamou", desde, chave: `${p.id}|${conta ? "conta" : "chamou"}|${desde}` }];
    })
    .filter((c) => !contasVistas.has(c.chave))
    .sort((a, b) => a.desde.localeCompare(b.desde));
}

function pedidosDe(sala: Sala): PedidoResumo[] {
  return [...sala.areas.flatMap((a) => a.mesas.flatMap((m) => (m.pedido ? [m.pedido] : []))), ...sala.balcao];
}

/**
 * Compara a sala nova com a anterior e toca o aviso certo para o que é novo: o cliente chamou, pediu a conta, fez um
 * pedido pelo QR, há artigos prontos, ou (para o gerente e o caixa) há uma anulação por aprovar. Serve ao ecrã da sala
 * e à vigia que corre nos outros ecrãs, por isso a memória é uma só para a aplicação.
 */
export function observarSala(sala: Sala, eu: Eu) {
  if (empresa !== eu.company_id) {
    empresa = eu.company_id;
    vistos = null;
  }
  const pedidos = pedidosDe(sala);
  guardarChamadas(chamadasDe(pedidos));
  const aprova = eu.papel === "gerente" || !!eu.caixa;
  const novo = new Map<string, Visto>();
  const toques = new Set<Parameters<typeof tocar>[0]>();
  for (const p of pedidos) {
    const v: Visto = {
      chamada: p.chamada_em,
      conta: p.estado === "conta_pedida",
      porConfirmar: p.por_confirmar,
      prontos: p.prontos,
      // Vem com a correcção contra fraudes (anular depois de enviado pede aprovação).
      anulacoes: (p as PedidoResumo & { anulacoes_pedidas?: number }).anulacoes_pedidas ?? 0,
    };
    novo.set(p.id, v);
    const a = vistos?.get(p.id);
    if (!vistos) continue;
    if (v.conta && !a?.conta) toques.add("conta");
    else if (v.chamada && v.chamada !== a?.chamada) toques.add("chamar");
    if (v.porConfirmar > (a?.porConfirmar ?? 0)) toques.add("pedido_cliente");
    if (v.prontos > (a?.prontos ?? 0)) toques.add("pronto");
    if (aprova && v.anulacoes > (a?.anulacoes ?? 0)) toques.add("anulacao");
  }
  vistos = novo;
  // O mais urgente primeiro; os outros seguem logo a seguir.
  for (const t of ["anulacao", "conta", "chamar", "pedido_cliente", "pronto"] as const) if (toques.has(t)) tocar(t);
}
