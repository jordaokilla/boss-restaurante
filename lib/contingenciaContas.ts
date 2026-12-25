// Contas da factura emitida sem internet (lib/contingencia.ts), sem dependências, para se provarem à parte
// (base-de-testes/contingencia.test.mjs). Têm de dar exactamente o que a base dá, porque o hash impresso no talão leva o
// total e o servidor grava a factura com os mesmos valores (public._contingencia_factura confere-os).

export interface PrecoDoProduto { preco: number; taxa: number; isencao: string | null }

/** Uma linha de consumo como o aparelho a conhece: o produto do BOSS e a quantidade por facturar. */
export interface Consumo { produto: string; nome: string; quantidade: number }

export interface LinhaDaFactura {
  produto: string;
  nome: string;
  quantidade: number;
  /** Preço unitário sem IVA (o de agora no BOSS, guardado na preparação). */
  preco: number;
  taxa: number;
  isencao: string | null;
  subtotal: number;
  iva: number;
}

const cent = (v: number) => Math.round(v * 100) / 100;

/** restaurante._iva: IVA por excesso ao cêntimo, sobre a base arredondada. */
export function ivaDe(base: number, taxa: number): number {
  return Math.ceil(Math.round(Math.round(base * 100) * taxa * 100) / 10000) / 100;
}

/** restaurante._preco_final: o preço com IVA que o menu mostra. */
export function precoFinal(preco: number, taxa: number): number {
  const p = cent(preco);
  return cent(p + ivaDe(p, taxa));
}

/**
 * As linhas da factura, agrupadas como restaurante._conta (mesmo produto, nome, preço e taxa somam), pela ordem em que
 * apareceram. `regimeSemIva`: o código do regime simplificado ou de exclusão; as linhas com IVA passam a 0 % com o
 * mesmo total (public.invoices_regime_sem_iva_na_emissao). Lança um erro se faltar o preço de um produto.
 */
export function linhasDaFactura(consumos: Consumo[], precos: Record<string, PrecoDoProduto>, regimeSemIva: string | null = null): LinhaDaFactura[] {
  const grupos = new Map<string, { produto: string; nome: string; quantidade: number; p: PrecoDoProduto }>();
  for (const c of consumos) {
    if (!(c.quantidade > 0)) continue;
    const p = precos[c.produto];
    if (!p) throw new Error(`O preço de «${c.nome}» não está guardado neste aparelho. Abra a aplicação com internet para o guardar.`);
    const chave = [c.produto, c.nome, p.preco, p.taxa, p.isencao ?? ""].join("|");
    const g = grupos.get(chave);
    if (g) g.quantidade = Math.round((g.quantidade + c.quantidade) * 1000) / 1000;
    else grupos.set(chave, { produto: c.produto, nome: c.nome, quantidade: c.quantidade, p });
  }
  return [...grupos.values()].map((g) => {
    const subtotal = cent(g.quantidade * cent(g.p.preco));
    const iva = ivaDe(subtotal, g.p.taxa);
    if (regimeSemIva && g.p.taxa > 0) {
      const total = cent(subtotal + iva);
      return { produto: g.produto, nome: g.nome, quantidade: g.quantidade, preco: cent(total / g.quantidade), taxa: 0, isencao: regimeSemIva, subtotal: total, iva: 0 };
    }
    return { produto: g.produto, nome: g.nome, quantidade: g.quantidade, preco: cent(g.p.preco), taxa: g.p.taxa, isencao: g.p.taxa === 0 ? g.p.isencao ?? null : null, subtotal, iva };
  });
}

export function totaisDe(linhas: LinhaDaFactura[]): { subtotal: number; iva: number; total: number } {
  const subtotal = cent(linhas.reduce((s, l) => s + l.subtotal, 0));
  const iva = cent(linhas.reduce((s, l) => s + l.iva, 0));
  return { subtotal, iva, total: cent(subtotal + iva) };
}

/** O texto do hash como public.generate_invoice_hash o monta (total com duas casas, numeric(15,2)). */
export function textoDoHash(data: string, numero: string, total: number, anterior: string | null): string {
  return `${data};${numero};${total.toFixed(2)};${anterior || "0"}`;
}

/** O dia em Luanda (a data da factura). */
export function hojeLuanda(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** NIF só com letras e algarismos, como a base o compara. */
export const soNif = (v: string) => v.replace(/[^0-9A-Za-z]/g, "").toUpperCase();

/** A mesma regra de restaurante.cliente_novo: nulo se serve, senão a frase para a pessoa. */
export function problemaDoNif(nif: string, nome: string): string | null {
  const n = soNif(nif);
  if (!n) return null;
  if (n === "999999999") return "Esse é o NIF do consumidor final. Deixe o NIF em branco.";
  if (n.length < 9 || n.length > 15 || !/[0-9]/.test(n) || /^0+$/.test(n)) return "O NIF não parece válido. Confirme com o cliente: tem 9 a 14 letras e algarismos (10 algarismos numa empresa).";
  if (nome.trim().length < 2) return "Escreva o nome do cliente (pessoa ou empresa).";
  return null;
}
