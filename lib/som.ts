"use client";

/**
 * Os sons dos avisos da equipa, o mais alto que o navegador deixa: onda quadrada (soa mais forte do que a «sine» nos
 * altifalantes pequenos dos tablets), na zona de 1 a 3 kHz (onde o ouvido e esses altifalantes rendem mais), com um
 * compressor à saída para ficar sempre no máximo sem distorcer, repetida, e com vibração nos telemóveis Android.
 *
 * O que fica fora do alcance da página:
 * - o navegador só deixa tocar depois de a pessoa tocar no ecrã uma vez (por isso a faixa «Ligar o som»);
 * - o volume do aparelho não se mexe a partir da página: tem de estar no máximo nas definições do tablet;
 * - com o ecrã bloqueado ou a aplicação fechada, quem avisa é a notificação push, com o som do próprio aparelho.
 *
 * Há um só AudioContext para a aplicação toda, destravado no primeiro toque em qualquer sítio. Antes, cada apito
 * criava o seu, e alguns aparelhos (iPad) deixavam-no calado.
 */

export type Toque = "chamar" | "conta" | "pedido_cliente" | "pronto" | "pedido" | "anulacao" | "impressao" | "equipa";

type Nota = { f: number; ini: number; dur: number };

/** Uma nota em cada 0,x segundos; cada toque repete o desenho para não passar despercebido. */
function repetir(desenho: Nota[], vezes: number, pausa: number): Nota[] {
  const fim = Math.max(...desenho.map((n) => n.ini + n.dur));
  const r: Nota[] = [];
  for (let i = 0; i < vezes; i++) for (const n of desenho) r.push({ ...n, ini: n.ini + i * (fim + pausa) });
  return r;
}

const DESENHOS: Record<Toque, Nota[]> = {
  // Campainha «ding-dong» forte: o cliente chamou o empregado.
  chamar: repetir([{ f: 1760, ini: 0, dur: 0.28 }, { f: 1318, ini: 0.3, dur: 0.45 }], 3, 0.2),
  // Três toques agudos, duas vezes: o cliente pediu a conta.
  conta: repetir([{ f: 2093, ini: 0, dur: 0.14 }, { f: 2093, ini: 0.2, dur: 0.14 }, { f: 2637, ini: 0.4, dur: 0.3 }], 3, 0.25),
  // Subida de três notas: o cliente fez um pedido pelo QR.
  pedido_cliente: repetir([{ f: 1318, ini: 0, dur: 0.15 }, { f: 1760, ini: 0.17, dur: 0.15 }, { f: 2349, ini: 0.34, dur: 0.3 }], 2, 0.25),
  // Duas notas a subir: há artigos prontos para levar.
  pronto: repetir([{ f: 1568, ini: 0, dur: 0.18 }, { f: 2093, ini: 0.2, dur: 0.3 }], 3, 0.2),
  // Quatro apitos rápidos: chegou um pedido à cozinha ou ao bar.
  pedido: repetir([{ f: 2000, ini: 0, dur: 0.12 }, { f: 2000, ini: 0.18, dur: 0.12 }, { f: 2000, ini: 0.36, dur: 0.12 }, { f: 2000, ini: 0.54, dur: 0.2 }], 2, 0.3),
  // Sirene: anulação (a cozinha tem de parar; o gerente tem de aprovar).
  anulacao: repetir([{ f: 2400, ini: 0, dur: 0.22 }, { f: 1400, ini: 0.24, dur: 0.22 }], 5, 0.02),
  // Três apitos: pedido «Imprimir na caixa».
  impressao: repetir([{ f: 1760, ini: 0, dur: 0.15 }, { f: 1760, ini: 0.22, dur: 0.15 }, { f: 2349, ini: 0.44, dur: 0.25 }], 2, 0.3),
  // Três notas a descer, como um sino de balcão: a cozinha, o bar ou a caixa chamam o empregado.
  equipa: repetir([{ f: 2637, ini: 0, dur: 0.16 }, { f: 2093, ini: 0.18, dur: 0.16 }, { f: 1568, ini: 0.36, dur: 0.34 }], 3, 0.2),
};

const VIBRAR: Record<Toque, number[]> = {
  chamar: [500, 150, 500, 150, 500],
  conta: [300, 100, 300, 100, 600],
  pedido_cliente: [300, 100, 300],
  pronto: [250, 100, 250, 100, 250],
  pedido: [200, 100, 200, 100, 200, 100, 400],
  anulacao: [700, 150, 700, 150, 700],
  impressao: [250, 100, 250],
  equipa: [400, 120, 400, 120, 400],
};

let ctx: AudioContext | null = null;
let saida: AudioNode | null = null;
/** Até quando está ocupado o altifalante: um toque novo começa depois do anterior, para se ouvirem os dois. */
let livreEm = 0;
const ultimo: Partial<Record<Toque, number>> = {};
const ouvintes = new Set<() => void>();
let preparado = false;

function avisar() {
  for (const o of ouvintes) o();
}

function contexto(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    // iPhone e iPad (iOS 17+): «playback» toca mesmo com o interruptor de silêncio ligado.
    const sessao = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (sessao) sessao.type = "playback";
  } catch {
    /* navegador sem audioSession */
  }
  try {
    ctx = new Ctx();
  } catch {
    return null;
  }
  // Compressor rápido e ganho final no máximo: o som fica sempre no topo sem estalar.
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 6;
  comp.ratio.value = 12;
  comp.attack.value = 0.002;
  comp.release.value = 0.1;
  // O compressor deixa o pico em cerca de 0,7; este ganho leva-o para perto de 1 (o máximo da saída).
  const ganho = ctx.createGain();
  ganho.gain.value = 1.4;
  comp.connect(ganho).connect(ctx.destination);
  saida = comp;
  ctx.onstatechange = avisar;
  return ctx;
}

/** Destrava o som (tem de ser chamado dentro de um toque ou tecla). No iPad também toca um silêncio curto. */
export function destravarSom() {
  const c = contexto();
  if (!c) return;
  if (c.state !== "running") void c.resume().then(avisar, () => {});
  try {
    const b = c.createBuffer(1, 1, 22050);
    const s = c.createBufferSource();
    s.buffer = b;
    s.connect(c.destination);
    s.start(0);
  } catch {
    /* sem som neste aparelho */
  }
}

/** Liga, uma só vez, o destravar ao primeiro toque ou tecla em qualquer sítio da aplicação. */
export function prepararSom() {
  if (preparado || typeof window === "undefined") return;
  preparado = true;
  const destravar = () => destravarSom();
  for (const ev of ["pointerdown", "touchend", "keydown"]) window.addEventListener(ev, destravar, { capture: true, passive: true });
}

export function somLigado(): boolean {
  return !!ctx && ctx.state === "running";
}

export function ouvirSom(cb: () => void): () => void {
  ouvintes.add(cb);
  return () => ouvintes.delete(cb);
}

/** Toca um aviso. O mesmo aviso não se repete em menos de 2 segundos (vários avisos juntos fazem um só toque). */
export function tocar(t: Toque) {
  const agoraMs = Date.now();
  if ((ultimo[t] ?? 0) > agoraMs - 2000) return;
  ultimo[t] = agoraMs;
  try {
    navigator.vibrate?.(VIBRAR[t]);
  } catch {
    /* sem vibração */
  }
  const c = contexto();
  if (!c || !saida) return;
  if (c.state !== "running") void c.resume().catch(() => {});
  const ini = Math.max(c.currentTime + 0.02, livreEm);
  let fim = ini;
  for (const n of DESENHOS[t]) {
    const a = ini + n.ini;
    const b = a + n.dur;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = "square";
    osc.frequency.value = n.f;
    // Ataque e fim de 5 ms: forte, mas sem estalidos.
    g.gain.setValueAtTime(0.0001, a);
    g.gain.exponentialRampToValueAtTime(0.9, a + 0.005);
    g.gain.setValueAtTime(0.9, b - 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, b);
    osc.connect(g).connect(saida);
    osc.start(a);
    osc.stop(b + 0.01);
    fim = Math.max(fim, b);
  }
  livreEm = fim + 0.15;
}

/**
 * Mantém o ecrã aceso nos aparelhos que ficam na casa (tablet da sala com PIN, cozinha, bar): com o ecrã apagado,
 * a página deixa de tocar. Volta a pedir quando a página volta a ficar visível. Devolve a função para largar.
 */
export function manterEcraAceso(): () => void {
  type Trinco = { release: () => Promise<void> };
  const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<Trinco> } }).wakeLock;
  if (!wl) return () => {};
  let trinco: Trinco | null = null;
  let fim = false;
  const pedir = () => {
    if (fim || document.visibilityState !== "visible") return;
    wl.request("screen").then((t) => {
      if (fim) void t.release().catch(() => {});
      else trinco = t;
    }, () => {});
  };
  pedir();
  document.addEventListener("visibilitychange", pedir);
  return () => {
    fim = true;
    document.removeEventListener("visibilitychange", pedir);
    if (trinco) void trinco.release().catch(() => {});
  };
}
