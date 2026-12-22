/**
 * Estado da ligação. `navigator.onLine` não chega (um telemóvel com Wi-Fi sem internet diz «ligado»), por isso a
 * aplicação também avisa quando um pedido falha por falta de rede (`marcarSemRede`) ou passa (`marcarLigado`). Sem
 * rede, a peça pergunta ao servidor de tempos a tempos (a «sonda») até a ligação voltar.
 */

type Ouvinte = (ligado: boolean) => void;

let ligado = typeof navigator === "undefined" ? true : navigator.onLine;
const ouvintes = new Set<Ouvinte>();
let sonda: (() => Promise<boolean>) | null = null;
let temporizador: ReturnType<typeof setTimeout> | null = null;
let tentativa = 0;
let instalado = false;

function avisar() {
  for (const o of ouvintes) o(ligado);
}

/** A sonda: um pedido pequeno ao servidor que diz se a internet voltou (true = respondeu). */
export function definirSonda(f: () => Promise<boolean>) {
  sonda = f;
}

export function estaLigado(): boolean {
  return ligado;
}

export function marcarLigado() {
  if (temporizador) clearTimeout(temporizador);
  temporizador = null;
  tentativa = 0;
  if (!ligado) {
    ligado = true;
    avisar();
  }
}

export function marcarSemRede() {
  if (ligado) {
    ligado = false;
    avisar();
  }
  agendarSonda();
}

function agendarSonda() {
  if (temporizador || typeof window === "undefined") return;
  // 2 s, 4 s, 8 s, … até 30 s entre perguntas.
  const espera = Math.min(30_000, 2_000 * 2 ** Math.min(tentativa, 4));
  tentativa++;
  temporizador = setTimeout(async () => {
    temporizador = null;
    if (await perguntar()) marcarLigado();
    else agendarSonda();
  }, espera);
}

async function perguntar(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  if (!sonda) return typeof navigator === "undefined" ? true : navigator.onLine;
  try {
    return await sonda();
  } catch {
    return false;
  }
}

/** Pergunta já (por exemplo, ao voltar ao ecrã). */
export async function verificarAgora(): Promise<boolean> {
  const ok = await perguntar();
  if (ok) marcarLigado();
  else marcarSemRede();
  return ok;
}

export function ouvirLigacao(o: Ouvinte): () => void {
  instalar();
  ouvintes.add(o);
  return () => ouvintes.delete(o);
}

function instalar() {
  if (instalado || typeof window === "undefined") return;
  instalado = true;
  window.addEventListener("offline", () => marcarSemRede());
  window.addEventListener("online", () => void verificarAgora());
  if (!navigator.onLine) marcarSemRede();
}
