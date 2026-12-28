export function kz(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) return "—";
  return `${new Intl.NumberFormat("pt-AO", { maximumFractionDigits: 2 }).format(valor)} Kz`;
}

/** «12 min», «1 h 05», «8 dias», a partir de uma data. */
export function ha(iso: string | null | undefined, agora: number): string {
  if (!iso) return "";
  const min = Math.max(0, Math.floor((agora - new Date(iso).getTime()) / 60000));
  if (min < 1) return "agora";
  if (min < 60) return `${min} min`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
  const dias = Math.floor(min / (24 * 60));
  return dias === 1 ? "1 dia" : `${dias} dias`;
}

/** A data em Luanda, «19/12». */
export function dia(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("pt-AO", { day: "2-digit", month: "2-digit", timeZone: "Africa/Luanda" }).format(new Date(iso));
}

const diaCompleto = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda" }).format(new Date(t));

/** «às 15h32» se foi hoje (em Luanda), «a 19/12 às 15h32» se foi noutro dia. */
export function quando(iso: string | null | undefined, agora: number): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  return diaCompleto(t) === diaCompleto(agora) ? `às ${hora(iso)}` : `a ${dia(iso)} às ${hora(iso)}`;
}

/** Uma conta aberta há mais de 12 horas já não é do serviço de hoje: ficou esquecida. */
export const HORAS_CONTA_ESQUECIDA = 12;
export function contaEsquecida(abertoEm: string | null | undefined, agora: number): boolean {
  return !!abertoEm && agora - new Date(abertoEm).getTime() > HORAS_CONTA_ESQUECIDA * 3600000;
}

export function minutos(iso: string | null | undefined, agora: number): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((agora - new Date(iso).getTime()) / 60000));
}

export function hora(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("pt-AO", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" }).format(new Date(iso)).replace(":", "h");
}

export const quantidade = (n: number) => new Intl.NumberFormat("pt-AO", { maximumFractionDigits: 3 }).format(n);

export const PAPEL = { gerente: "Gerente", empregado: "Empregado de mesa", cozinha: "Cozinha", bar: "Bar" } as const;

/** Os papéis que se escolhem em Gestão › Equipa, pela ordem do serviço. «Caixa» = empregado de mesa com a caixa da casa. */
export const PAPEL_NA_EQUIPA = { gerente: "Gerente", caixa: "Caixa", empregado: "Empregado de mesa", cozinha: "Cozinha", bar: "Bar" } as const;

/** O nome do papel de quem tem a sessão, como aparece no cabeçalho. */
export function nomeDoPapel(eu: { papel: keyof typeof PAPEL | null; caixa?: boolean }): string {
  if (!eu.papel) return "";
  return eu.papel === "empregado" && eu.caixa ? PAPEL_NA_EQUIPA.caixa : PAPEL[eu.papel];
}

export const ESTADO_LINHA = {
  por_confirmar: "Por confirmar",
  por_enviar: "Por enviar",
  enviado: "Enviado",
  a_preparar: "A preparar",
  pronto: "Pronto",
  servido: "Servido",
  anulado: "Anulado",
} as const;

export const FORMA = { numerario: "Numerário", multicaixa: "Multicaixa", transferencia: "Transferência" } as const;

export function nomeDoPedido(p: { tipo: "mesa" | "balcao"; mesa_nome: string | null; numero: number }): string {
  return p.tipo === "mesa" ? `Mesa ${p.mesa_nome}` : `Balcão ${p.numero}`;
}

/** «1 artigo», «3 artigos». */
export function plural(n: number, um: string, varios: string): string {
  return n === 1 ? `1 ${um}` : `${n} ${varios}`;
}

/**
 * Para onde vão os artigos de um envio: só cozinha, só bar, ou os dois. Uma linha sem estação (ou com uma estação que
 * já não existe) conta como cozinha, como no talão impresso sem internet (lib/imprimirPedido.ts).
 */
export function destinoDoEnvio(estacoesDasLinhas: (string | null)[], estacoes: { id: string; tipo: "cozinha" | "bar" }[]): "cozinha" | "bar" | "ambos" {
  const tipos = new Set(estacoesDasLinhas.map((id) => estacoes.find((e) => e.id === id)?.tipo ?? "cozinha"));
  if (tipos.size > 1) return "ambos";
  return tipos.has("bar") ? "bar" : "cozinha";
}

/** O texto do botão de envio: «Enviar à cozinha» só com comida, «Enviar ao bar» só com bebidas, «Enviar pedido» com os dois. */
export function textoEnviar(estacoesDasLinhas: (string | null)[], estacoes: { id: string; tipo: "cozinha" | "bar" }[]): string {
  const d = destinoDoEnvio(estacoesDasLinhas, estacoes);
  return d === "bar" ? "Enviar ao bar" : d === "cozinha" ? "Enviar à cozinha" : "Enviar pedido";
}

/** Rótulo e exemplo da nota de um artigo, conforme vai para a cozinha ou para o bar. */
export function notaDoArtigo(estacao: string | null, estacoes: { id: string; tipo: "cozinha" | "bar" }[]): { rotulo: string; exemplo: string } {
  return destinoDoEnvio([estacao], estacoes) === "bar"
    ? { rotulo: "Nota para o bar", exemplo: "Sem gelo, com limão…" }
    : { rotulo: "Nota para a cozinha", exemplo: "Sem cebola, bem passado…" };
}
