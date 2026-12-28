"use client";
import { tocar } from "./som";
import type { Eu, PedidoResumo, Sala } from "./tipos";

type Visto = { chamada: string | null; conta: boolean; porConfirmar: number; prontos: number; anulacoes: number };

/** O que este aparelho já viu de cada pedido aberto. Nulo até à primeira sala: ao abrir, nada toca. */
let vistos: Map<string, Visto> | null = null;
let empresa: string | null = null;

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
  const aprova = eu.papel === "gerente" || !!eu.caixa;
  const novo = new Map<string, Visto>();
  const toques = new Set<Parameters<typeof tocar>[0]>();
  for (const p of pedidosDe(sala)) {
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
