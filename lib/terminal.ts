"use client";
// Entrada com PIN num aparelho da casa («terminal»). O gerente activa o aparelho com a sua palavra-passe
// (restaurante.terminal_registar): o segredo do aparelho só sai da base uma vez e fica guardado aqui, no
// armazenamento local do navegador. Com ele, a função de servidor `restaurante-pin` (verify_jwt desligado; só aceita a
// origem rest.boss.ao) mostra a equipa da casa com PIN, confere o PIN e devolve um bilhete de acesso da pessoa:
// sem bilhete de renovação e sem sessão no Auth, só para o esquema restaurante e só na casa do terminal. O bilhete
// renova-se pela mesma função (`renovar`), dura no máximo o turno (12 horas) e acaba quando a pessoa sai.
//
// O bilhete fica no armazenamento da sessão do separador (sessionStorage): fechar a aplicação esquece-o.
import { SUPABASE_KEY, SUPABASE_URL } from "./config";
import { lerRespostaPin, type Bilhete, type RespostaPin } from "./pinRegras";
import { esquecerSemRede, esquecerPinNaMemoria } from "./pinSemRede";

export interface TerminalGuardado {
  /** Segredo do aparelho (64 algarismos hexadecimais). Nunca sai deste aparelho, a não ser para a função. */
  segredo: string;
  id: string;
  nome: string;
  casa: string | null;
}

export interface SessaoPin {
  bilhete: Bilhete;
  pessoa: { id: string; nome: string };
  /** Id do terminal em que a pessoa entrou. */
  terminal: string;
  /** Definições do terminal no momento da entrada: sair sozinho ao fim de N minutos parado, e depois de cada pedido. */
  bloqueio_minutos: number;
  bloquear_apos_pedido: boolean;
  /**
   * A sessão abriu (ou continuou) sem internet, com o PIN conferido no aparelho (lib/pinSemRede.ts): o bilhete é o
   * BILHETE_LOCAL e nada vai ao servidor até a sessão se confirmar lá, quando a ligação voltar.
   */
  local?: boolean;
  /** Quando a pessoa entrou (ms), para a sessão sem internet não passar do turno. */
  desde?: number;
}

const CHAVE_TERMINAL = "boss-restaurante-terminal";
const CHAVE_SESSAO = "boss-restaurante-pin";
const CHAVE_ERROS = "boss-restaurante-pin-erros";

function ler<T>(armazem: Storage | undefined, chave: string): T | null {
  try {
    const t = armazem?.getItem(chave);
    return t ? (JSON.parse(t) as T) : null;
  } catch {
    return null;
  }
}
function escrever(armazem: Storage | undefined, chave: string, valor: unknown) {
  try {
    if (valor === null) armazem?.removeItem(chave);
    else armazem?.setItem(chave, JSON.stringify(valor));
  } catch {
    // navegação privada sem armazenamento: o PIN não fica neste aparelho
  }
}
const local = () => (typeof window === "undefined" ? undefined : window.localStorage);
const doSeparador = () => (typeof window === "undefined" ? undefined : window.sessionStorage);

// O mesmo objecto enquanto o texto guardado não muda (useSyncExternalStore compara por referência).
let ultimoTexto: string | null = null;
let ultimo: TerminalGuardado | null = null;
export function terminalGuardado(): TerminalGuardado | null {
  let texto: string | null = null;
  try {
    texto = local()?.getItem(CHAVE_TERMINAL) ?? null;
  } catch {
    texto = null;
  }
  if (texto === ultimoTexto) return ultimo;
  ultimoTexto = texto;
  let t: TerminalGuardado | null = null;
  try {
    t = texto ? (JSON.parse(texto) as TerminalGuardado) : null;
  } catch {
    t = null;
  }
  ultimo = t && typeof t.segredo === "string" && /^[0-9a-f]{64}$/.test(t.segredo) ? t : null;
  return ultimo;
}
export function guardarTerminal(t: TerminalGuardado | null) {
  // Terminal desligado ou trocado: a equipa e as chaves do PIN guardadas para entrar sem internet deixam de valer.
  if (!t || t.id !== terminalGuardado()?.id) {
    esquecerSemRede();
    esquecerPinNaMemoria();
  }
  escrever(local(), CHAVE_TERMINAL, t);
  avisar();
}

export function sessaoPinGuardada(): SessaoPin | null {
  const s = ler<SessaoPin>(doSeparador(), CHAVE_SESSAO);
  return s?.bilhete?.access_token ? s : null;
}
export function guardarSessaoPin(s: SessaoPin | null) {
  escrever(doSeparador(), CHAVE_SESSAO, s);
}

// Erros seguidos de cada pessoa neste aparelho (só para avisar «faltam N tentativas»; a base conta a sério).
type Erros = Record<string, { n: number; em: number }>;
export function errosDe(pessoa: string): number {
  const e = ler<Erros>(local(), CHAVE_ERROS)?.[pessoa];
  // A série da base dura 24 horas.
  return e && Date.now() - e.em < 24 * 3600_000 ? e.n : 0;
}
export function marcarErro(pessoa: string, n: number | null) {
  const todos = ler<Erros>(local(), CHAVE_ERROS) ?? {};
  if (n === null) delete todos[pessoa];
  else todos[pessoa] = { n, em: Date.now() };
  escrever(local(), CHAVE_ERROS, Object.keys(todos).length ? todos : null);
}

// Quem quer saber quando o terminal deste aparelho muda (activado ou desactivado).
const ouvintes = new Set<() => void>();
function avisar() {
  ouvintes.forEach((f) => f());
}
export function ouvirTerminal(f: () => void): () => void {
  ouvintes.add(f);
  const doutroSeparador = (e: StorageEvent) => e.key === CHAVE_TERMINAL && f();
  window.addEventListener("storage", doutroSeparador);
  return () => {
    ouvintes.delete(f);
    window.removeEventListener("storage", doutroSeparador);
  };
}

/** Chama a função `restaurante-pin`. Erros de rede lançam; as recusas vêm na resposta. */
async function chamar(corpo: Record<string, unknown>, bilhete?: string): Promise<RespostaPin> {
  let r: Response;
  // Num Wi-Fi sem internet o pedido pode ficar pendurado muito tempo: ao fim de 10 segundos conta como sem ligação.
  const parar = new AbortController();
  const limite = setTimeout(() => parar.abort(), 10_000);
  try {
    r = await fetch(`${SUPABASE_URL}/functions/v1/restaurante-pin`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_KEY,
        "Content-Type": "application/json",
        ...(bilhete ? { Authorization: `Bearer ${bilhete}` } : {}),
      },
      body: JSON.stringify(corpo),
      cache: "no-store",
      signal: parar.signal,
    });
  } catch {
    throw new Error("Sem ligação ao servidor. Verifique a internet e tente de novo.");
  } finally {
    clearTimeout(limite);
  }
  let dados: unknown = null;
  try {
    dados = await r.json();
  } catch {
    dados = null;
  }
  if (r.status === 403 && (dados as { error?: string } | null)?.error === "Origem não autorizada") {
    return { tipo: "erro", erro: "A entrada com PIN só funciona no endereço oficial do restaurante (rest.boss.ao).", generico: false };
  }
  return lerRespostaPin(dados ?? { erro: "Não foi possível entrar agora. Tente de novo dentro de um momento." });
}

export const pin = {
  nomes: (t: TerminalGuardado) => chamar({ accao: "nomes", terminal: t.segredo }),
  estado: (t: TerminalGuardado) => chamar({ accao: "estado", terminal: t.segredo }),
  entrar: (t: TerminalGuardado, pessoa: string, codigo: string) => chamar({ accao: "entrar", terminal: t.segredo, pessoa, pin: codigo }),
  renovar: (t: TerminalGuardado, bilhete: string) => chamar({ accao: "renovar", terminal: t.segredo }, bilhete),
};
