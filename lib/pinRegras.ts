// Regras da entrada com PIN que não dependem do navegador nem da rede (testadas em base-de-testes/pin_regras.test.mjs).
// A base é que decide: estas funções só servem para mostrar logo à pessoa o que a base vai dizer, e para ler as
// respostas da função `restaurante-pin` (ver lib/terminal.ts e as migrações restaurante_pin* do appbossao).
// Sem importações: o ficheiro corre também directamente no Node, nas provas.

/** Erros seguidos de uma pessoa num terminal antes de ficar bloqueada (restaurante._pin_falha, série de 5). */
export const ERROS_ATE_BLOQUEAR = 5;

/** O bilhete do PIN vale 1 hora; a base só aceita renová-lo 20 minutos depois de emitido (pin_renovar_pedir). */
export const RENOVAR_ANTES_DO_FIM_S = 8 * 60;

/** Iniciais para o círculo da pessoa: «Ana Kiala» → «AK»; «Delfina» → «DE». */
export function iniciais(nome: string | null | undefined): string {
  const partes = (nome ?? "").replace(/\(.*?\)/g, " ").trim().split(/\s+/).filter((p) => /\p{L}/u.test(p));
  if (partes.length === 0) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toLocaleUpperCase("pt");
  return (partes[0][0] + partes[partes.length - 1][0]).toLocaleUpperCase("pt");
}

/**
 * Espelho de restaurante._pin_trivial (migração restaurante_pin_seguranca): PIN fácil de adivinhar. A base recusa-o de
 * qualquer maneira; aqui só se avisa antes de enviar.
 */
export function pinFraco(pin: string): boolean {
  if (!/^[0-9]{4}$/.test(pin)) return true;
  const d = pin.split("").map(Number);
  const a = Number(pin.slice(0, 2));
  const b = Number(pin.slice(2, 4));
  const lista = ["2580", "0852", "1004", "1100", "1110", "2000", "1999", "6969", "1313", "4200", "0007", "2468",
    "1357", "8520", "0258", "1590", "9510", "7410", "0147", "3690", "9630", "1379", "9731"];
  return (d[0] === d[1] && d[1] === d[2] && d[2] === d[3])
    || (d[1] === d[0] + 1 && d[2] === d[1] + 1 && d[3] === d[2] + 1)
    || (d[1] === d[0] - 1 && d[2] === d[1] - 1 && d[3] === d[2] - 1)
    || (d[0] === d[2] && d[1] === d[3])
    || (d[0] === d[1] && d[2] === d[3])
    || (d[0] === d[3] && d[1] === d[2])
    || /^(19|20)[0-9]{2}$/.test(pin)
    || (a >= 1 && a <= 31 && b >= 1 && b <= 12)
    || (a >= 1 && a <= 12 && b >= 1 && b <= 31)
    || lista.includes(pin);
}

export interface Bilhete { access_token: string; expires_at: number | null; expires_in: number | null }

/** Resposta da função `restaurante-pin`, já arrumada para o ecrã. */
export type RespostaPin =
  | { tipo: "terminal_invalido" }
  | { tipo: "nomes"; terminal: TerminalInfo; pessoas: PessoaComPin[] }
  | { tipo: "estado"; bloqueio_minutos: number; bloquear_apos_pedido: boolean }
  | { tipo: "sessao"; bilhete: Bilhete }
  | { tipo: "bloqueado"; erro: string; ate: string | null }
  | { tipo: "erro"; erro: string; generico: boolean }
  | { tipo: "aguarde" }
  | { tipo: "terminada" };

export interface TerminalInfo { id: string; nome: string; casa: string | null; bloqueio_minutos: number; bloquear_apos_pedido: boolean }
export interface PessoaComPin { id: string; nome: string }

/** A frase genérica da função para PIN errado (não diz se falhou a pessoa ou o PIN). */
export const ERRO_GENERICO = "Não foi possível entrar. Confirme o PIN e tente de novo.";

/** Lê o corpo devolvido pela função (`tratar` em _shared/restaurante-pin-core.ts). */
export function lerRespostaPin(corpo: unknown): RespostaPin {
  const c = (corpo && typeof corpo === "object" ? corpo : {}) as Record<string, unknown>;
  if (c.terminal_invalido === true) return { tipo: "terminal_invalido" };
  if (c.sessao_terminada === true) return { tipo: "terminada" };
  if (c.aguarde === true) return { tipo: "aguarde" };
  const s = c.sessao as Record<string, unknown> | undefined;
  if (s && typeof s.access_token === "string") {
    return {
      tipo: "sessao",
      bilhete: {
        access_token: s.access_token,
        expires_at: typeof s.expires_at === "number" ? s.expires_at : null,
        expires_in: typeof s.expires_in === "number" ? s.expires_in : null,
      },
    };
  }
  if (typeof c.erro === "string" || typeof c.error === "string") {
    const erro = String(c.erro ?? c.error);
    if ("bloqueado_ate" in c) return { tipo: "bloqueado", erro, ate: typeof c.bloqueado_ate === "string" ? c.bloqueado_ate : null };
    return { tipo: "erro", erro, generico: erro === ERRO_GENERICO };
  }
  if (c.terminal && typeof c.terminal === "object") {
    const t = c.terminal as Record<string, unknown>;
    const pessoas = Array.isArray(c.pessoas) ? c.pessoas : [];
    return {
      tipo: "nomes",
      terminal: {
        id: String(t.id ?? ""),
        nome: String(t.nome ?? "Terminal"),
        casa: typeof t.casa === "string" ? t.casa : null,
        bloqueio_minutos: typeof t.bloqueio_minutos === "number" ? t.bloqueio_minutos : 2,
        bloquear_apos_pedido: t.bloquear_apos_pedido === true,
      },
      pessoas: pessoas
        .filter((p): p is { id: string; nome: string | null } => !!p && typeof (p as { id?: unknown }).id === "string")
        .map((p) => ({ id: p.id, nome: p.nome?.trim() || "Sem nome" })),
    };
  }
  if (typeof c.bloqueio_minutos === "number") {
    return { tipo: "estado", bloqueio_minutos: c.bloqueio_minutos, bloquear_apos_pedido: c.bloquear_apos_pedido === true };
  }
  return { tipo: "erro", erro: "Resposta inesperada do servidor. Tente de novo.", generico: false };
}

/**
 * Quando pedir um bilhete novo (milissegundos a partir de agora): 8 minutos antes do fim e nunca antes de 1 minuto.
 * Sem data de fim, daqui a 50 minutos (o bilhete vale 1 hora).
 */
export function esperaAteRenovar(bilhete: Bilhete, agoraMs: number): number {
  if (!bilhete.expires_at) return 50 * 60_000;
  return Math.max(60_000, bilhete.expires_at * 1000 - RENOVAR_ANTES_DO_FIM_S * 1000 - agoraMs);
}

/** O bilhete já não serve (expirou ou expira dentro de 15 segundos). */
export function bilheteExpirado(bilhete: Bilhete, agoraMs: number): boolean {
  return !!bilhete.expires_at && bilhete.expires_at * 1000 - 15_000 <= agoraMs;
}

/**
 * Frase do PIN errado. `erros` é quantos erros seguidos esta pessoa já fez neste aparelho (contados no aparelho, a
 * base nunca o diz): serve só para avisar antes do bloqueio.
 */
export function fraseDoErro(erros: number): string {
  const faltam = ERROS_ATE_BLOQUEAR - erros;
  if (faltam <= 0) return "PIN errado.";
  if (faltam === 1) return "PIN errado. Falta 1 tentativa antes de a entrada ficar bloqueada.";
  return `PIN errado. Faltam ${faltam} tentativas antes de a entrada ficar bloqueada.`;
}

/** «14h35» em Luanda, para «bloqueado até». Mais de 12 horas: dia e hora. */
export function horaDoBloqueio(iso: string | null, agoraMs: number): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const h = new Intl.DateTimeFormat("pt-AO", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" }).format(d).replace(":", "h");
  if (d.getTime() - agoraMs > 12 * 3600_000) {
    const dia = new Intl.DateTimeFormat("pt-AO", { day: "numeric", month: "short", timeZone: "Africa/Luanda" }).format(d);
    return `${dia}, ${h}`;
  }
  return h;
}

export function fraseDoBloqueio(iso: string | null, agoraMs: number): string {
  const h = horaDoBloqueio(iso, agoraMs);
  if (!h) return "Entrada bloqueada por demasiadas tentativas. Peça ao gerente para a desbloquear.";
  return `Entrada bloqueada até ${h.includes(",") ? h.replace(", ", " às ") : `às ${h}`} por demasiadas tentativas. Peça ao gerente para a desbloquear.`;
}
