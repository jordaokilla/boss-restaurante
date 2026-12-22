/**
 * Armazém do aparelho (IndexedDB) da peça «sem internet». Duas gavetas:
 *  - `copias`: a última resposta de cada leitura (chave → { dados, em }).
 *  - `fila`: as acções feitas sem internet, por enviar.
 * Sem IndexedDB (janela privada em alguns navegadores), guarda só em memória: a aplicação funciona, mas o que estiver
 * por enviar perde-se ao fechar a página.
 *
 * Esta pasta (lib/sem-rede) não conhece o hotel: copia-se tal e qual para os outros verticais do BOSS.
 */

const NOME = "boss-sem-rede";
const VERSAO = 1;
export type Gaveta = "copias" | "fila";

let base: Promise<IDBDatabase | null> | null = null;
const memoria: Record<Gaveta, Map<string, unknown>> = { copias: new Map(), fila: new Map() };

function abrir(): Promise<IDBDatabase | null> {
  if (base) return base;
  base = new Promise((resolver) => {
    if (typeof indexedDB === "undefined") return resolver(null);
    try {
      const pedido = indexedDB.open(NOME, VERSAO);
      pedido.onupgradeneeded = () => {
        const db = pedido.result;
        if (!db.objectStoreNames.contains("copias")) db.createObjectStore("copias");
        if (!db.objectStoreNames.contains("fila")) db.createObjectStore("fila");
      };
      pedido.onsuccess = () => resolver(pedido.result);
      pedido.onerror = () => resolver(null);
      pedido.onblocked = () => resolver(null);
    } catch {
      resolver(null);
    }
  });
  return base;
}

function pedir<T>(db: IDBDatabase, gaveta: Gaveta, modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolver, rejeitar) => {
    const tx = db.transaction(gaveta, modo);
    const p = f(tx.objectStore(gaveta));
    tx.oncomplete = () => resolver(p.result);
    tx.onerror = () => rejeitar(tx.error);
    tx.onabort = () => rejeitar(tx.error);
  });
}

export async function ler<T>(gaveta: Gaveta, chave: string): Promise<T | null> {
  const db = await abrir();
  if (!db) return (memoria[gaveta].get(chave) as T) ?? null;
  try {
    return ((await pedir(db, gaveta, "readonly", (s) => s.get(chave))) as T) ?? null;
  } catch {
    return (memoria[gaveta].get(chave) as T) ?? null;
  }
}

export async function escrever(gaveta: Gaveta, chave: string, valor: unknown): Promise<void> {
  memoria[gaveta].set(chave, valor);
  const db = await abrir();
  if (!db) return;
  try {
    await pedir(db, gaveta, "readwrite", (s) => s.put(valor, chave));
  } catch {
    /* sem espaço ou bloqueado: fica em memória */
  }
}

export async function apagar(gaveta: Gaveta, chave: string): Promise<void> {
  memoria[gaveta].delete(chave);
  const db = await abrir();
  if (!db) return;
  try {
    await pedir(db, gaveta, "readwrite", (s) => s.delete(chave));
  } catch {
    /* nada a fazer */
  }
}

/** Todas as entradas cuja chave começa por `prefixo`. */
export async function todos<T>(gaveta: Gaveta, prefixo: string): Promise<{ chave: string; valor: T }[]> {
  const db = await abrir();
  if (!db) {
    return [...memoria[gaveta].entries()].filter(([k]) => k.startsWith(prefixo)).map(([chave, valor]) => ({ chave, valor: valor as T }));
  }
  try {
    const intervalo = IDBKeyRange.bound(prefixo, prefixo + "\uffff");
    const [chaves, valores] = await Promise.all([
      pedir(db, gaveta, "readonly", (s) => s.getAllKeys(intervalo)),
      pedir(db, gaveta, "readonly", (s) => s.getAll(intervalo)),
    ]);
    return chaves.map((k, i) => ({ chave: String(k), valor: valores[i] as T }));
  } catch {
    return [];
  }
}

/** Apaga tudo o que começa por `prefixo` (ao sair da conta). */
export async function apagarTodos(gaveta: Gaveta, prefixo: string): Promise<void> {
  for (const k of [...memoria[gaveta].keys()]) if (k.startsWith(prefixo)) memoria[gaveta].delete(k);
  const db = await abrir();
  if (!db) return;
  try {
    await pedir(db, gaveta, "readwrite", (s) => s.delete(IDBKeyRange.bound(prefixo, prefixo + "\uffff")));
  } catch {
    /* nada a fazer */
  }
}
