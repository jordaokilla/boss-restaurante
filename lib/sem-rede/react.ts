"use client";
import { useSyncExternalStore } from "react";
import { guardarCopia, lerCopia } from "./copias";
import { filaActual, ouvirFila, type Accao } from "./fila";
import { estaLigado, marcarLigado, marcarSemRede, ouvirLigacao } from "./ligacao";

const SEMPRE_LIGADO = () => true;
const FILA_VAZIA: Accao[] = [];
const semFila = () => FILA_VAZIA;

/** true com ligação; muda quando a ligação cai ou volta. */
export function useLigacao(): boolean {
  return useSyncExternalStore(ouvirLigacao, estaLigado, SEMPRE_LIGADO);
}

/** A fila do aparelho (acções por enviar, enviadas há pouco, avisos e recusas). */
export function useFila(): Accao[] {
  return useSyncExternalStore(ouvirFila, filaActual, semFila);
}

/**
 * Lê do servidor e guarda a cópia; sem rede, devolve a cópia guardada (com a hora dela em `copiaEm`).
 * Sem cópia, lança o erro de rede como antes. `eFalhaDeRede` diz se um erro é falta de rede.
 */
export async function lerComCopia<T>(chave: string, ler: () => Promise<T>, eFalhaDeRede: (e: unknown) => boolean): Promise<{ dados: T; copiaEm: number | null }> {
  try {
    const dados = await ler();
    marcarLigado();
    void guardarCopia(chave, dados);
    return { dados, copiaEm: null };
  } catch (erro) {
    if (!eFalhaDeRede(erro)) throw erro;
    marcarSemRede();
    const c = await lerCopia<T>(chave);
    if (!c) throw erro;
    return { dados: c.dados, copiaEm: c.em };
  }
}
