"use client";
import { tocar } from "./som";
import type { Eu, PedidoResumo, Sala } from "./tipos";

type Visto = { chamada: string | null; conta: boolean; porConfirmar: number; prontos: number; anulacoes: number };

/** O que este aparelho já viu de cada pedido aberto. Nulo até à primeira sala: ao abrir, nada toca. */
let vistos: Map<string, Visto> | null = null;
let empresa: string | null = null;

/** Uma mesa que chamou o empregado ou pediu a conta e que ninguém abriu ainda neste aparelho. */
export interface Chamada {
  pedido: string;
  onde: string;
  tipo: "chamar" | "conta";
  desde: number;
}

/** Repete o toque de 20 em 20 segundos enquanto ninguém abrir a mesa, durante 3 minutos no máximo. */
const REPETIR_MS = 20000;
const REPETIR_ATE_MS = 3 * 60000;

let chamadas: Chamada[] = [];
const ouvintes = new Set<() => void>();
let relogio: ReturnType<typeof setInterval> | null = null;

function mudou(nova: Chamada[]) {
  chamadas = nova;
  for (const o of ouvintes) o();
  if (chamadas.length > 0 && !relogio && typeof window !== "undefined") {
    relogio = setInterval(() => {
      const agora = Date.now();
      const activas = chamadas.filter((c) => agora - c.desde < REPETIR_ATE_MS);
      if (activas.some((c) => c.tipo === "conta")) tocar("conta");
      else if (activas.length > 0) tocar("chamar");
    }, REPETIR_MS);
  } else if (chamadas.length === 0 && relogio) {
    clearInterval(relogio);
    relogio = null;
  }
}

export function ouvirChamadas(cb: () => void): () => void {
  ouvintes.add(cb);
  return () => ouvintes.delete(cb);
}
export function chamadasPorAtender(): Chamada[] {
  return chamadas;
}
const SEM_CHAMADAS: Chamada[] = [];
export function chamadasNoServidor(): Chamada[] {
  return SEM_CHAMADAS;
}

/** A pessoa abriu a mesa (ou fechou o aviso): pára de tocar por ela. */
export function chamadaAtendida(pedido: string) {
  if (chamadas.some((c) => c.pedido === pedido)) mudou(chamadas.filter((c) => c.pedido !== pedido));
}

/** O endereço que abre a mesa que chamou: a conta, se pediu a conta; senão, a mesa. */
export function enderecoDa(c: Chamada): string {
  return `${c.tipo === "conta" ? "/conta" : "/mesa"}?p=${c.pedido}`;
}

function ondeDe(p: PedidoResumo): string {
  return p.tipo === "mesa" ? `Mesa ${p.mesa_nome ?? ""}`.trim() : `Balcão n.º ${p.numero}`;
}

function pedidosDe(sala: Sala): PedidoResumo[] {
  return [...sala.areas.flatMap((a) => a.mesas.flatMap((m) => (m.pedido ? [m.pedido] : []))), ...sala.balcao];
}

/**
 * Compara a sala nova com a anterior e toca o aviso certo para o que é novo: o cliente chamou, pediu a conta, fez um
 * pedido pelo QR, há artigos prontos, ou (para o gerente e o caixa) há uma anulação por aprovar. Serve ao ecrã da sala
 * e à vigia que corre nos outros ecrãs, por isso a memória é uma só para a aplicação. Chamar e pedir a conta ficam
 * também na faixa «Abrir a mesa» e voltam a tocar até alguém abrir a mesa.
 */
export function observarSala(sala: Sala, eu: Eu) {
  if (empresa !== eu.company_id) {
    empresa = eu.company_id;
    vistos = null;
    mudou([]);
  }
  const aprova = eu.papel === "gerente" || !!eu.caixa;
  const novo = new Map<string, Visto>();
  const toques = new Set<Parameters<typeof tocar>[0]>();
  let lista = chamadas;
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
    let tipo: Chamada["tipo"] | null = null;
    if (v.conta && !a?.conta) tipo = "conta";
    else if (v.chamada && v.chamada !== a?.chamada) tipo = "chamar";
    if (tipo) {
      toques.add(tipo);
      lista = [...lista.filter((c) => c.pedido !== p.id), { pedido: p.id, onde: ondeDe(p), tipo, desde: Date.now() }];
    }
    if (v.porConfirmar > (a?.porConfirmar ?? 0)) toques.add("pedido_cliente");
    if (v.prontos > (a?.prontos ?? 0)) toques.add("pronto");
    if (aprova && v.anulacoes > (a?.anulacoes ?? 0)) toques.add("anulacao");
  }
  // Mesas fechadas (ou que deixaram de chamar e não pediram a conta) saem da faixa.
  lista = lista.filter((c) => {
    const v = novo.get(c.pedido);
    return !!v && (c.tipo === "conta" ? v.conta : !!v.chamada || v.conta);
  });
  if (lista.length !== chamadas.length || lista.some((c, i) => c !== chamadas[i])) mudou(lista);
  vistos = novo;
  // O mais urgente primeiro; os outros seguem logo a seguir.
  for (const t of ["anulacao", "conta", "chamar", "pedido_cliente", "pronto"] as const) if (toques.has(t)) tocar(t);
}
