/**
 * Cópias das leituras: cada ecrã guarda a última resposta boa e mostra-a quando a internet falha, com a hora da cópia.
 * As cópias são da pessoa e do estabelecimento (o «âmbito»): outra conta no mesmo aparelho nunca as vê, e saem todas
 * ao sair da conta. Uma cópia com mais de `VALIDADE` deixa de se mostrar.
 */
import { apagarTodos, escrever, ler } from "./armazem";

export const VALIDADE = 3 * 24 * 60 * 60 * 1000; // 3 dias

export interface Copia<T> {
  dados: T;
  /** Quando foi lida do servidor (ms). */
  em: number;
}

let ambito: string | null = null;

/** O âmbito actual, por exemplo `hotel:<pessoa>:<hotel>`. Nulo = sem sessão (nada se guarda nem se lê). */
export function definirAmbito(a: string | null) {
  ambito = a;
}

export function ambitoActual(): string | null {
  return ambito;
}

const chaveCompleta = (chave: string) => `${ambito}|${chave}`;

export async function guardarCopia<T>(chave: string, dados: T): Promise<void> {
  if (!ambito) return;
  await escrever("copias", chaveCompleta(chave), { dados, em: Date.now() } satisfies Copia<T>);
}

export async function lerCopia<T>(chave: string): Promise<Copia<T> | null> {
  if (!ambito) return null;
  const c = await ler<Copia<T>>("copias", chaveCompleta(chave));
  if (!c || Date.now() - c.em > VALIDADE) return null;
  return c;
}

/** Apaga as cópias de um âmbito (ou do actual). */
export async function apagarCopias(a: string | null = ambito): Promise<void> {
  if (!a) return;
  await apagarTodos("copias", `${a}|`);
}
