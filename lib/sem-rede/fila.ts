/**
 * A fila do que se fez sem internet. Cada acção leva um número único (uuid) dado no aparelho e a hora em que foi
 * feita; segue para o servidor pela ordem em que foi feita, quando há ligação. O servidor guarda o número e nunca faz a
 * mesma acção duas vezes, por isso a fila pode repetir um envio cuja resposta se perdeu na rede.
 *
 * O resultado de cada envio é um destes:
 *  - «feito»: ficou como foi feito no aparelho; sai da fila pouco depois.
 *  - «aviso»: ficou, mas não exactamente como foi feito (outro quarto, o quarto mudou entretanto). Fica à vista até
 *    alguém o ler.
 *  - «recusado»: não ficou feito (sem lugar, sem permissão). Fica à vista até alguém o ler.
 */
import { apagar, apagarTodos, escrever, todos } from "./armazem";
import { ambitoActual } from "./copias";
import { estaLigado, marcarLigado, marcarSemRede, ouvirLigacao } from "./ligacao";

export type EstadoAccao = "por_enviar" | "a_enviar" | "feito" | "aviso" | "recusado";

export interface Accao<A = unknown> {
  id: string;
  ambito: string;
  tipo: string;
  args: A;
  /** Frase curta para a pessoa: «Quarto 12 limpo», «Reserva de Ana Silva, 24 a 26/12». */
  descricao: string;
  feita_em: string;
  estado: EstadoAccao;
  tentativas: number;
  mensagem?: string | null;
  resultado?: unknown;
  enviado_em?: string | null;
}

export interface RespostaEnvio {
  estado: "feito" | "aviso" | "recusado";
  mensagem?: string | null;
  resultado?: unknown;
}

/** Envia uma acção ao servidor. Deve lançar um erro de rede quando não há ligação (ver `definirFalhaDeRede`). */
export type Enviador = (accao: Accao) => Promise<RespostaEnvio>;

const enviadores = new Map<string, Enviador>();
let eFalhaDeRede: (erro: unknown) => boolean = (e) => /fetch|network|Failed to|Load failed/i.test(String((e as Error)?.message ?? e));
let eSessaoTerminada: (erro: unknown) => boolean = (e) => /JWT|token|sess/i.test(String((e as Error)?.message ?? e));

type Ouvinte = (fila: Accao[]) => void;
const ouvintes = new Set<Ouvinte>();
let cache: Accao[] = [];
let aEnviar: Promise<void> | null = null;
let instalado = false;

export function registarEnviador(tipo: string, f: Enviador) {
  enviadores.set(tipo, f);
}

export function definirFalhaDeRede(f: (erro: unknown) => boolean) {
  eFalhaDeRede = f;
}

export function definirSessaoTerminada(f: (erro: unknown) => boolean) {
  eSessaoTerminada = f;
}

function uuid(): string {
  const c: Crypto = globalThis.crypto;
  if (typeof c.randomUUID === "function") return c.randomUUID();
  // Navegadores antigos (ou página sem https): uuid v4 com getRandomValues.
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const prefixo = (a: string) => `${a}|`;

async function recarregar(): Promise<Accao[]> {
  const a = ambitoActual();
  cache = a ? (await todos<Accao>("fila", prefixo(a))).map((x) => x.valor).sort((x, y) => x.feita_em.localeCompare(y.feita_em)) : [];
  for (const o of ouvintes) o(cache);
  return cache;
}

async function gravar(accao: Accao) {
  await escrever("fila", `${prefixo(accao.ambito)}${accao.id}`, accao);
}

/** A fila do âmbito actual (cópia). */
export function filaActual(): Accao[] {
  return cache;
}

export function ouvirFila(o: Ouvinte): () => void {
  instalar();
  ouvintes.add(o);
  o(cache);
  void recarregar();
  return () => ouvintes.delete(o);
}

/** Põe uma acção na fila. Não envia: chame `enviarFila` ou `fazer`. */
export async function enfileirar<A>(tipo: string, args: A, descricao: string): Promise<Accao<A>> {
  const a = ambitoActual();
  if (!a) throw new Error("Entre de novo para guardar o que fez.");
  const accao: Accao<A> = { id: uuid(), ambito: a, tipo, args, descricao, feita_em: new Date().toISOString(), estado: "por_enviar", tentativas: 0 };
  await gravar(accao);
  await recarregar();
  return accao;
}

/**
 * Faz uma acção: guarda-a na fila e, havendo ligação, envia-a logo e espera pela resposta.
 * Devolve a resposta do servidor ou `{ guardada: true }` quando ficou no aparelho para seguir depois.
 */
export async function fazer<A>(tipo: string, args: A, descricao: string): Promise<{ accao: Accao<A>; resposta: RespostaEnvio | null }> {
  return enviarJa(await enfileirar(tipo, args, descricao));
}

/** Envia já uma acção que está na fila (havendo ligação) e devolve a resposta, como `fazer`. */
export async function enviarJa<A>(accao: Accao<A>): Promise<{ accao: Accao<A>; resposta: RespostaEnvio | null }> {
  if (!estaLigado()) return { accao, resposta: null };
  await enviarFila();
  // Se já havia um envio a correr (que não a incluía), envia outra vez.
  if (estaLigado() && cache.find((x) => x.id === accao.id)?.estado === "por_enviar") await enviarFila();
  const depois = cache.find((x) => x.id === accao.id) as Accao<A> | undefined;
  if (!depois || depois.estado === "por_enviar" || depois.estado === "a_enviar") return { accao, resposta: null };
  // Respondida logo e sem problemas: não fica na lista do que se fez sem internet. Um aviso ou uma recusa ficam na fila
  // até alguém carregar em «Percebi»: o ecrã costuma mudar logo a seguir e a mensagem perdia-se.
  if (depois.estado === "feito") {
    await apagar("fila", `${prefixo(depois.ambito)}${depois.id}`);
    await recarregar();
  }
  return { accao: depois, resposta: { estado: depois.estado as RespostaEnvio["estado"], mensagem: depois.mensagem, resultado: depois.resultado } };
}

/** Envia tudo o que está por enviar, pela ordem em que foi feito. Pára na primeira falha de rede. */
export function enviarFila(): Promise<void> {
  if (aEnviar) return aEnviar;
  aEnviar = (async () => {
    try {
      const lista = await recarregar();
      for (const accao of lista) {
        if (accao.estado !== "por_enviar" && accao.estado !== "a_enviar") continue;
        const f = enviadores.get(accao.tipo);
        if (!f) continue;
        accao.estado = "a_enviar";
        accao.tentativas++;
        await gravar(accao);
        try {
          const r = await f(accao);
          marcarLigado();
          accao.estado = r.estado;
          accao.mensagem = r.mensagem ?? null;
          accao.resultado = r.resultado;
          accao.enviado_em = new Date().toISOString();
          await gravar(accao);
        } catch (erro) {
          accao.estado = "por_enviar";
          await gravar(accao);
          if (eFalhaDeRede(erro)) {
            marcarSemRede();
            break;
          }
          if (eSessaoTerminada(erro)) break; // volta a tentar depois de a pessoa entrar outra vez
          // Outro erro do servidor (permissão, regra): não adianta repetir.
          accao.estado = "recusado";
          accao.mensagem = (erro as Error)?.message ?? String(erro);
          accao.enviado_em = new Date().toISOString();
          await gravar(accao);
        }
      }
      await limparFeitas();
    } finally {
      await recarregar();
      aEnviar = null;
    }
  })();
  return aEnviar;
}

/** As acções «feito» saem da fila 10 minutos depois de enviadas (ficam na lista do ecrã até lá). */
async function limparFeitas() {
  const agora = Date.now();
  for (const a of cache) {
    if (a.estado === "feito" && a.enviado_em && agora - Date.parse(a.enviado_em) > 10 * 60 * 1000) {
      await apagar("fila", `${prefixo(a.ambito)}${a.id}`);
    }
  }
}

/** A pessoa leu o aviso ou a recusa: sai da fila. */
export async function arrumar(id: string) {
  const a = cache.find((x) => x.id === id);
  if (!a || a.estado === "por_enviar" || a.estado === "a_enviar") return;
  await apagar("fila", `${prefixo(a.ambito)}${a.id}`);
  await recarregar();
}

export function porEnviar(fila: Accao[] = cache): Accao[] {
  return fila.filter((a) => a.estado === "por_enviar" || a.estado === "a_enviar");
}

/** Apaga a fila de um âmbito (ao sair da conta, depois de a pessoa confirmar). */
export async function apagarFila(a: string | null = ambitoActual()) {
  if (!a) return;
  await apagarTodos("fila", prefixo(a));
  await recarregar();
}

/** Volta a ler a fila (ao mudar de âmbito) e tenta enviar. */
export async function mudouAmbito() {
  await recarregar();
  if (estaLigado()) void enviarFila();
}

function instalar() {
  if (instalado || typeof window === "undefined") return;
  instalado = true;
  ouvirLigacao((ligado) => { if (ligado) void enviarFila(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && estaLigado()) void enviarFila(); });
  setInterval(() => { if (estaLigado() && porEnviar().length > 0) void enviarFila(); }, 30_000);
}
