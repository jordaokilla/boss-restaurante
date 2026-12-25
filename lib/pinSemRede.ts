// Entrada com PIN sem internet, no aparelho da casa (terminal).
//
// Com internet, a função `restaurante-pin` confere o PIN e dá o bilhete. Sem internet, o aparelho:
//  - mostra a equipa da última vez que a leu (guardada em cada leitura com internet);
//  - confere o PIN contra uma chave guardada no aparelho na última entrada COM internet dessa pessoa (PBKDF2-SHA-256
//    do PIN com sal aleatório e o segredo do terminal; o PIN nunca fica guardado). Sem essa chave, a pessoa não entra.
//  - deixa trabalhar como na sessão sem internet de sempre (cópias e fila); quando a ligação volta, a sessão confirma-se
//    no servidor com o PIN que ficou só na memória do separador (lib/sessao.tsx). Se não conseguir, volta à equipa.
//
// Limites: a chave vale 3 dias (como a ficha da pessoa, lib/semRede.ts) e sai quando a pessoa deixa de estar na equipa
// do terminal, quando o terminal é desligado ou trocado, e ao fim de 5 PIN errados seguidos o aparelho bloqueia essa
// pessoa (5 minutos, depois mais tempo). Um PIN de 4 algarismos guardado assim não resiste a quem copie o
// armazenamento do aparelho e tente as 10 000 combinações: por isso a sessão sem internet não emite facturas nem fecha
// contas, e tudo o que faz segue para o servidor com a identidade confirmada quando a ligação volta.
//
// Sem importações de valores: o ficheiro corre também directamente no Node, nas provas (base-de-testes/pin_sem_rede.test.mjs).
import type { Bilhete, PessoaComPin, TerminalInfo } from "./pinRegras";

/** Quanto tempo vale a chave do PIN e a equipa guardadas (igual à ficha da pessoa). */
export const VALIDADE_SEM_REDE_MS = 3 * 24 * 60 * 60 * 1000;
/** O turno: uma sessão sem internet nunca dura mais do que isto (como o bilhete do PIN no servidor). */
export const TURNO_MS = 12 * 60 * 60 * 1000;
export const ERROS_SEM_REDE = 5;
const ITERACOES = 150_000;

/** O «bilhete» de uma sessão aberta sem internet. Não é um bilhete do servidor: lib/supabase.ts não o envia. */
export const BILHETE_LOCAL = "sem-rede";
export const bilheteLocal = (): Bilhete => ({ access_token: BILHETE_LOCAL, expires_at: null, expires_in: null });

const CHAVE_EQUIPA = "boss-restaurante-equipa";
const CHAVE_PINS = "boss-restaurante-pin-local";

interface TerminalMin { id: string; segredo: string }
export interface EquipaGuardada { terminal: string; info: TerminalInfo; pessoas: PessoaComPin[]; em: number }
interface ChavePin { terminal: string; sal: string; hash: string; em: number; erros: number; bloqueado_ate: number | null }
type Chaves = Record<string, ChavePin>;

function armazem(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
function ler<T>(chave: string): T | null {
  try {
    const t = armazem()?.getItem(chave);
    return t ? (JSON.parse(t) as T) : null;
  } catch {
    return null;
  }
}
function escrever(chave: string, valor: unknown) {
  try {
    if (valor === null) armazem()?.removeItem(chave);
    else armazem()?.setItem(chave, JSON.stringify(valor));
  } catch { /* sem armazenamento: sem entrada sem internet */ }
}

function chaves(): Chaves {
  const c = ler<Chaves>(CHAVE_PINS);
  return c && typeof c === "object" && !Array.isArray(c) ? c : {};
}

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const deB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derivar(segredo: string, pin: string, sal: Uint8Array): Promise<string> {
  const c = globalThis.crypto.subtle;
  const base = await c.importKey("raw", new TextEncoder().encode(`${segredo}:${pin}`), "PBKDF2", false, ["deriveBits"]);
  const bits = await c.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sal as BufferSource, iterations: ITERACOES }, base, 256);
  return b64(new Uint8Array(bits));
}

/** Comparação em tempo constante (o tempo não diz quantos caracteres acertaram). */
function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ------------------------------------------------------------------ equipa

/**
 * Guarda a equipa lida com internet. As chaves de quem já não está na lista (saiu da equipa, PIN apagado) ou de outro
 * terminal saem logo.
 */
export function guardarEquipa(t: TerminalMin, info: TerminalInfo, pessoas: PessoaComPin[], agora = Date.now()) {
  escrever(CHAVE_EQUIPA, { terminal: t.id, info, pessoas, em: agora } satisfies EquipaGuardada);
  const ids = new Set(pessoas.map((p) => p.id));
  const todas = chaves();
  let mudou = false;
  for (const [pessoa, c] of Object.entries(todas)) {
    if (c.terminal !== t.id || !ids.has(pessoa) || agora - c.em > VALIDADE_SEM_REDE_MS) {
      delete todas[pessoa];
      mudou = true;
    }
  }
  if (mudou) escrever(CHAVE_PINS, Object.keys(todas).length ? todas : null);
}

/** A equipa guardada deste terminal, se não for mais velha do que a validade. */
export function equipaGuardada(t: TerminalMin, agora = Date.now()): EquipaGuardada | null {
  const e = ler<EquipaGuardada>(CHAVE_EQUIPA);
  if (!e || e.terminal !== t.id || !Array.isArray(e.pessoas) || agora - e.em > VALIDADE_SEM_REDE_MS) return null;
  return e;
}

// ------------------------------------------------------------------ chave do PIN

/** Depois de uma entrada com internet: guarda a chave do PIN desta pessoa neste aparelho. */
export async function lembrarPin(t: TerminalMin, pessoa: string, pin: string, agora = Date.now()) {
  if (!/^[0-9]{4}$/.test(pin) || !globalThis.crypto?.subtle) return;
  const sal = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivar(t.segredo, pin, sal);
  escrever(CHAVE_PINS, { ...chaves(), [pessoa]: { terminal: t.id, sal: b64(sal), hash, em: agora, erros: 0, bloqueado_ate: null } });
}

/** Esta pessoa pode entrar sem internet neste terminal (tem chave válida). */
export function temChaveSemRede(t: TerminalMin, pessoa: string, agora = Date.now()): boolean {
  const c = chaves()[pessoa];
  return !!c && c.terminal === t.id && agora - c.em <= VALIDADE_SEM_REDE_MS;
}

export type ResultadoLocal =
  | { tipo: "ok" }
  | { tipo: "sem_chave" }
  | { tipo: "errado"; erros: number }
  | { tipo: "bloqueado"; ate: number };

/** Minutos de bloqueio depois de cada série de 5 erros: 5, 15, 60, 60… */
function bloqueioMs(erros: number): number {
  const serie = Math.floor(erros / ERROS_SEM_REDE);
  return [5, 15, 60][Math.min(serie, 3) - 1] * 60_000;
}

/** Confere o PIN sem internet. */
export async function conferirPinLocal(t: TerminalMin, pessoa: string, pin: string, agora = Date.now()): Promise<ResultadoLocal> {
  const todas = chaves();
  const c = todas[pessoa];
  if (!c || c.terminal !== t.id || agora - c.em > VALIDADE_SEM_REDE_MS || !globalThis.crypto?.subtle) return { tipo: "sem_chave" };
  if (c.bloqueado_ate && c.bloqueado_ate > agora) return { tipo: "bloqueado", ate: c.bloqueado_ate };
  const certo = /^[0-9]{4}$/.test(pin) && iguais(await derivar(t.segredo, pin, deB64(c.sal)), c.hash);
  if (certo) {
    todas[pessoa] = { ...c, erros: 0, bloqueado_ate: null };
    escrever(CHAVE_PINS, todas);
    return { tipo: "ok" };
  }
  const erros = c.erros + 1;
  const bloqueado_ate = erros % ERROS_SEM_REDE === 0 ? agora + bloqueioMs(erros) : null;
  todas[pessoa] = { ...c, erros, bloqueado_ate };
  escrever(CHAVE_PINS, todas);
  return bloqueado_ate ? { tipo: "bloqueado", ate: bloqueado_ate } : { tipo: "errado", erros: erros % ERROS_SEM_REDE };
}

/** O terminal foi desligado ou trocado: a equipa e as chaves saem deste aparelho. */
export function esquecerSemRede() {
  escrever(CHAVE_EQUIPA, null);
  escrever(CHAVE_PINS, null);
}

// ------------------------------------------------------------------ PIN na memória do separador

// Só na memória (nunca no armazenamento): serve para confirmar no servidor, quando a internet voltar, a sessão aberta
// sem internet, sem pedir o PIN outra vez. Recarregar a página esquece-o.
let naMemoria: { pessoa: string; pin: string } | null = null;

export function guardarPinNaMemoria(pessoa: string, pin: string) {
  naMemoria = { pessoa, pin };
}
export function pinNaMemoria(pessoa: string): string | null {
  return naMemoria?.pessoa === pessoa ? naMemoria.pin : null;
}
export function esquecerPinNaMemoria() {
  naMemoria = null;
}
