"use client";
/**
 * Cobrar a conta sem internet: a factura sai neste aparelho (contingência) e segue para a AGT quando a ligação voltar.
 * Pedido do Jordão (25/12/2026), a mesma regra do BOSS Loja: DP 71/25, art. 18.º (emissão offline no software validado,
 * com a menção «Emitido em contingência, pendente de autorização», e submissão posterior) e art. 17.º, n.º 5.
 *
 *  - A série é do APARELHO (o número guardado neste navegador, lib/semRede.ts `aparelhoId`): dois aparelhos nunca
 *    repetem números. Com internet, `prepararContingencia` pede ao BOSS (função contingencia-serie →
 *    restaurante.contingencia_preparar) a série já registada na AGT, o último número e hash, os preços sem IVA, as
 *    taxas e isenções do menu e o que o talão precisa.
 *  - Sem internet, `emitirSemInternet` dá o número seguinte, faz as contas como a base (lib/contingenciaContas.ts),
 *    calcula o hash encadeado (data;número;total;anterior, SHA-256, como public.generate_invoice_hash) e guarda tudo.
 *    O envio ao BOSS vai pela fila do aparelho (lib/semRede.ts, acção «pagar»), DEPOIS dos artigos da mesma conta:
 *    restaurante.pagar_contingencia grava a factura tal como foi impressa e fecha a conta.
 *  - Ao fim de 60 dias sem contacto com o BOSS, o aparelho deixa de emitir (art. 17.º, n.º 5).
 */
import { supabase } from "./supabase";
import { eFalhaDeRede } from "./api";
import { escrever, ler } from "./sem-rede/armazem";
import { estaLigado, marcarSemRede } from "./sem-rede/ligacao";
import { hojeLuanda, linhasDaFactura, textoDoHash, totaisDe, type Consumo, type LinhaDaFactura, type PrecoDoProduto } from "./contingenciaContas";
import { AGT_QR_OPTIONS, agtQrSegments } from "./boss/agt-qr";
import { receiptQrContent, type ReceiptData } from "./boss/invoiceReceipt";
import type { Eu, Pagamento } from "./tipos";

export const MENCAO = "Emitido em contingência, pendente de autorização.";
const DIA = 24 * 60 * 60 * 1000;

/** sem_agt: série de uma empresa sem a AGT configurada (sem NIF ou sem chave activa): não se regista na AGT e o talão não
 *  leva a menção de contingência; no BOSS a factura fica como as outras dessa empresa (appbossao 20270640). */
interface Serie { id: string; ano: number; series_code: string; agt_series_code: string | null; sem_agt?: boolean; proximo: number; ultimoHash: string }

interface Estado {
  ambito: string;
  aparelho: string;
  ligada: boolean;
  motivo: string | null;
  ultimoContacto: number;
  limiteDias: number;
  avisoHoras: number;
  series: Serie[];
  cliente: { id: string; name: string; nif: string | null } | null;
  company: ReceiptData["company"];
  settings: ReceiptData["settings"];
  establishment: ReceiptData["establishment"];
  regimeSemIva: string | null;
  produtos: Record<string, PrecoDoProduto>;
  itens: Record<string, string>;
  /** Clientes com NIF (nome e NIF, os mais recentes), para a factura com NIF de um cliente já guardado. */
  clientes: { nome: string; nif: string }[];
  /** O período sem internet em curso (art. 18.º, n.º 4): desde a primeira factura emitida sem ligação. */
  periodo: { inicio: string; primeira: string; facturas: number } | null;
  /**
   * O BOSS recusou uma factura deste aparelho: a numeração pode ter ficado fora de ordem, por isso não se emite mais
   * nenhuma até o aparelho voltar a falar com o BOSS (que lhe diz o último número que tem).
   */
  recusada: string | null;
}

export interface FacturaSemInternet {
  serie: string;
  numero: number;
  full_number: string;
  agt_series_code: string | null;
  /** Série sem AGT: o talão saiu sem a menção de contingência. */
  sem_agt?: boolean;
  data: string;
  feita_em: string;
  linhas: LinhaDaFactura[];
  subtotal: number;
  iva: number;
  total: number;
  hash: string;
  pagamentos: Pagamento[];
  cliente: { nif: string; nome: string } | null;
  aparelho: string;
  emitida_por: string | null;
  emitida_por_nome: string | null;
  /** Para o período sem internet (o primeiro número e a hora em que começou). */
  periodo: { inicio: string; primeira: string; facturas: number };
}

const ambitoDe = (eu: Eu) => `${eu.company_id ?? "-"}:${eu.casa?.id ?? "-"}`;
const chaveEstado = (eu: Eu) => `contingencia:restaurante:${ambitoDe(eu)}#estado`;

async function lerEstado(eu: Eu): Promise<Estado | null> {
  return ler<Estado>("fila", chaveEstado(eu));
}

// ------------------------------------------------------------------ preparar (com internet)

interface RespostaPreparar {
  ligada: boolean;
  motivo?: string | null;
  limite_dias?: number;
  aviso_horas?: number;
  series?: { id: string; ano: number; series_code: string; agt_series_code: string | null; sem_agt?: boolean; ultimo_numero: number; ultimo_hash: string | null }[];
  cliente?: Estado["cliente"];
  company?: Estado["company"];
  settings?: Estado["settings"];
  establishment?: Estado["establishment"];
  regime_sem_iva?: string | null;
  produtos?: Record<string, PrecoDoProduto>;
  itens?: Record<string, string>;
  clientes?: { nome: string; nif: string }[];
}

let aPreparar: Promise<void> | null = null;
let ultimaPreparacao = 0;

/**
 * Com internet (de 10 em 10 minutos, no máximo): a série deste aparelho registada na AGT, o último número e hash, os
 * preços e o que o talão precisa. `temPorEnviar`: há facturas desta série ainda na fila; então o aparelho sabe mais do
 * que o BOSS e fica o número e o hash dele. Sem nenhuma, manda o BOSS.
 */
export function prepararContingencia(eu: Eu, aparelho: string, temPorEnviar: (serie: string) => boolean, forcar = false): Promise<void> {
  if (!eu.company_id || (eu.papel !== "gerente" && eu.papel !== "empregado") || !estaLigado()) return Promise.resolve();
  if (aPreparar) return aPreparar;
  if (!forcar && Date.now() - ultimaPreparacao < 10 * 60 * 1000) return Promise.resolve();
  aPreparar = (async () => {
    try {
      const { data, error } = await supabase().functions.invoke("contingencia-serie", { body: { aplicacao: "restaurante", aparelho } });
      if (error) throw error;
      const resposta = data as { preparar?: RespostaPreparar | null; error?: string | null } | null;
      ultimaPreparacao = Date.now();
      // Dentro da mesma vez que a emissão: nunca se mistura com uma factura a meio.
      await emFila(() => guardarPreparacao(eu, aparelho, resposta, temPorEnviar));
      avisarProntidao();
      try { await navigator.storage?.persist?.(); } catch { /* o navegador decide */ }
    } catch (err) {
      if (eFalhaDeRede(err)) marcarSemRede();
    } finally {
      aPreparar = null;
    }
  })();
  return aPreparar;
}

async function guardarPreparacao(eu: Eu, aparelho: string, resposta: { preparar?: RespostaPreparar | null; error?: string | null } | null, temPorEnviar: (serie: string) => boolean) {
  const r: RespostaPreparar = resposta?.preparar ?? { ligada: false };
  const antes = await lerEstado(eu);
  const series: Serie[] = (r.series ?? []).map((s) => {
    const local = antes?.series.find((x) => x.id === s.id);
    if (local && temPorEnviar(s.id)) return { ...local, agt_series_code: s.agt_series_code, sem_agt: !!s.sem_agt };
    return { id: s.id, ano: s.ano, series_code: s.series_code, agt_series_code: s.agt_series_code, sem_agt: !!s.sem_agt, proximo: s.ultimo_numero + 1, ultimoHash: s.ultimo_hash ?? "0" };
  });
  const pendentes = series.some((s) => temPorEnviar(s.id));
  const estado: Estado = {
    ambito: ambitoDe(eu), aparelho, ligada: !!r.ligada, motivo: r.motivo ?? resposta?.error ?? null,
    ultimoContacto: Date.now(), limiteDias: r.limite_dias ?? 60, avisoHoras: r.aviso_horas ?? 48, series,
    cliente: r.cliente ?? null, company: r.company ?? null, settings: r.settings ?? null, establishment: r.establishment ?? null,
    regimeSemIva: r.regime_sem_iva ?? null, produtos: r.produtos ?? {}, itens: r.itens ?? {}, clientes: r.clientes ?? [],
    // Com a ligação de volta e tudo enviado, o período sem internet acabou e o BOSS já disse o último número.
    periodo: pendentes ? antes?.periodo ?? null : null,
    recusada: pendentes ? antes?.recusada ?? null : null,
  };
  await escrever("fila", chaveEstado(eu), estado);
}

/** O BOSS recusou uma factura deste aparelho: pára a emissão até falar outra vez com o BOSS. */
export async function marcarRecusada(eu: Eu, motivo: string | null) {
  await emFila(async () => {
    const e = await lerEstado(eu);
    if (!e) return;
    await escrever("fila", chaveEstado(eu), { ...e, recusada: motivo || "O BOSS recusou uma factura emitida sem internet." });
  });
  avisarProntidao();
}

// ------------------------------------------------------------------ pode emitir?

/** Porque é que a série ainda não está registada na AGT, e o que fazer (sem NIF e sem chave resolvem-se no BOSS). */
function motivoDaAgt(motivo: string | null): string {
  const m = motivo ?? "";
  if (/NIF/i.test(m)) return "A empresa ainda não tem NIF no BOSS. O dono ou o gestor põe-no em Configurações › Empresa (app.boss.ao); depois, abra esta aplicação outra vez com internet.";
  if (/factura[çc][aã]o electr[oó]nica|chave/i.test(m)) return "A empresa ainda não está ligada à AGT: falta importar a chave do emissor em Configurações › Empresa (app.boss.ao). Depois, abra esta aplicação outra vez com internet.";
  return `A AGT ainda não registou a série deste aparelho${m ? ` (${m.replace(/\.$/, "")})` : ""}. O BOSS tenta outra vez sozinho enquanto houver internet; se o aviso não sair em meia hora, avise o apoio do BOSS.`;
}

export interface Prontidao { pode: boolean; motivo: string | null; avisar: string | null }

const ouvintes = new Set<() => void>();
function avisarProntidao() { ouvintes.forEach((f) => f()); }
export function ouvirProntidao(f: () => void): () => void { ouvintes.add(f); return () => { ouvintes.delete(f); }; }

/** Este aparelho pode emitir a factura sem internet agora? Se não, porquê (para o ecrã mostrar). */
export async function prontidao(eu: Eu): Promise<Prontidao> {
  const e = await lerEstado(eu);
  if (!e) return { pode: false, motivo: "Este aparelho ainda não está preparado para facturar sem internet. Abra a aplicação com internet uma vez.", avisar: null };
  if (!e.ligada) return { pode: false, motivo: e.motivo ?? "As facturas sem internet estão desligadas neste restaurante.", avisar: null };
  const ano = Number(hojeLuanda().slice(0, 4));
  const s = e.series.find((x) => x.ano === ano);
  if (!s) return { pode: false, motivo: "Este aparelho ainda não tem série para este ano. Abra a aplicação com internet.", avisar: null };
  if (!s.agt_series_code && !s.sem_agt) return { pode: false, motivo: motivoDaAgt(e.motivo), avisar: null };
  if (!e.cliente) return { pode: false, motivo: "Falta o cliente «Consumidor final» no BOSS.", avisar: null };
  const sem = Date.now() - e.ultimoContacto;
  if (sem > e.limiteDias * DIA) return { pode: false, motivo: `Há mais de ${e.limiteDias} dias sem ligação ao BOSS. A lei obriga a parar a emissão até a ligação voltar.`, avisar: null };
  if (e.recusada) return { pode: false, motivo: `O BOSS recusou uma factura emitida sem internet neste aparelho (${e.recusada.replace(/\.$/, "")}). Só se volta a emitir quando a ligação voltar. Chame o gerente.`, avisar: null };
  const avisar = sem > e.avisoHoras * 60 * 60 * 1000 ? `Este aparelho está há ${Math.floor(sem / DIA) || 1} dia(s) sem ligação ao BOSS. Ao fim de ${e.limiteDias} dias deixa de emitir.` : null;
  return { pode: true, motivo: null, avisar };
}

/** O produto de uma linha lançada neste aparelho (as linhas antigas só têm o artigo do menu). */
export async function produtoDoArtigo(eu: Eu, item: string): Promise<string | null> {
  return (await lerEstado(eu))?.itens[item] ?? null;
}

/** Os clientes com NIF guardados neste aparelho (sem internet não se procura no BOSS). */
export async function clientesGuardados(eu: Eu): Promise<{ nome: string; nif: string }[]> {
  return (await lerEstado(eu))?.clientes ?? [];
}

/** As linhas e os totais que a factura vai ter (para o ecrã mostrar o total certo antes de cobrar). */
export async function preverFactura(eu: Eu, consumos: Consumo[]): Promise<{ linhas: LinhaDaFactura[]; subtotal: number; iva: number; total: number }> {
  const e = await lerEstado(eu);
  if (!e) throw new Error("Este aparelho ainda não está preparado para facturar sem internet.");
  const linhas = linhasDaFactura(consumos, e.produtos, e.regimeSemIva);
  return { linhas, ...totaisDe(linhas) };
}

// ------------------------------------------------------------------ emitir (sem internet)

async function sha256(texto: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

let trinco: Promise<unknown> = Promise.resolve();
/** Uma emissão de cada vez (com várias abas abertas, o Web Locks do navegador, quando existe). */
function emFila<T>(f: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & { locks?: { request: (n: string, cb: () => Promise<unknown>) => Promise<unknown> } }).locks;
  const correr = (): Promise<T> => (locks ? (locks.request("boss-restaurante-contingencia", f) as Promise<T>) : f());
  const p = trinco.then(correr, correr);
  trinco = p.catch(() => undefined);
  return p;
}

/**
 * Emite a Factura-Recibo neste aparelho, sem internet. `ultimaGuardada`: a última factura desta série que o aparelho
 * ainda tem (na fila ou numa conta paga), para nunca repetir um número se o contador ficou para trás. `guardar`: põe a
 * factura na fila e na conta ANTES de o contador avançar e de imprimir (uma factura impressa nunca fica sem envio).
 */
export function emitirSemInternet(args: {
  eu: Eu; aparelho: string; consumos: Consumo[]; pagamentos: Pagamento[]; cliente: { nif: string; nome: string } | null;
  ultimaGuardada: (serie: string) => { numero: number; hash: string } | null; guardar: (f: FacturaSemInternet) => Promise<void>;
}): Promise<FacturaSemInternet> {
  return emFila(async () => {
    const p = await prontidao(args.eu);
    if (!p.pode) throw new Error(p.motivo ?? "Este aparelho não pode emitir facturas sem internet.");
    const e = (await lerEstado(args.eu))!;
    const agora = new Date();
    const data = hojeLuanda(agora);
    const serie = e.series.find((x) => x.ano === Number(data.slice(0, 4)))!;
    const ultima = args.ultimaGuardada(serie.id);
    if (ultima && ultima.numero >= serie.proximo) {
      serie.proximo = ultima.numero + 1;
      serie.ultimoHash = ultima.hash;
    }
    const linhas = linhasDaFactura(args.consumos, e.produtos, e.regimeSemIva);
    if (linhas.length === 0) throw new Error("Não há nada por pagar nesta conta.");
    const { subtotal, iva, total } = totaisDe(linhas);
    const pagamentos = args.pagamentos.filter((x) => x.valor > 0);
    const pago = Math.round(pagamentos.reduce((s, x) => s + x.valor, 0) * 100);
    if (pagamentos.length === 0 || pago !== Math.round(total * 100)) throw new Error("Os pagamentos não somam o total da conta.");
    const numero = serie.proximo;
    const fullNumber = `FR ${serie.series_code}/${numero}`;
    const hash = await sha256(textoDoHash(data, fullNumber, total, serie.ultimoHash));
    const periodo = e.periodo ?? { inicio: agora.toISOString(), primeira: fullNumber, facturas: 0 };
    periodo.facturas += 1;
    const f: FacturaSemInternet = {
      serie: serie.id, numero, full_number: fullNumber, agt_series_code: serie.agt_series_code, sem_agt: !!serie.sem_agt, data, feita_em: agora.toISOString(),
      linhas, subtotal, iva, total, hash, pagamentos, cliente: args.cliente, aparelho: args.aparelho,
      emitida_por: args.eu.user_id, emitida_por_nome: args.eu.nome, periodo: { ...periodo },
    };
    await args.guardar(f);
    serie.proximo = numero + 1;
    serie.ultimoHash = hash;
    e.periodo = periodo;
    await escrever("fila", chaveEstado(args.eu), e);
    return f;
  });
}

/** Os dados do talão de uma factura emitida neste aparelho (a forma de restaurante.talao), com o QR da AGT. */
export async function dadosDoTalaoSemInternet(eu: Eu, f: FacturaSemInternet): Promise<ReceiptData> {
  const e = await lerEstado(eu);
  const dados = {
    invoice: {
      document_type: "FR", status: "issued", invoice_number: f.numero, full_number: f.full_number,
      invoice_series: { agt_series_code: f.agt_series_code }, issue_date: f.data, currency: "AOA",
      subtotal: f.subtotal, total_vat: f.iva, total: f.total, retention_rate: 0, hash: f.hash, notes: f.sem_agt ? null : MENCAO,
    },
    items: f.linhas.map((l) => ({
      description: l.nome, quantity: l.quantidade, unit_price: l.preco, vat_rate: l.taxa, discount_percent: 0,
      tax_exemption_code: l.isencao, subtotal: l.subtotal, vat_amount: l.iva, total: Math.round((l.subtotal + l.iva) * 100) / 100,
    })),
    company: e?.company ?? null,
    settings: e?.settings ?? null,
    establishment: e?.establishment ?? null,
    client: f.cliente ? { name: f.cliente.nome, nif: f.cliente.nif } : e?.cliente ? { name: e.cliente.name, nif: e.cliente.nif } : null,
  } as ReceiptData;
  try {
    const QRCode = await import("qrcode");
    dados.qrDataUrl = await QRCode.toDataURL(agtQrSegments(receiptQrContent(dados)), AGT_QR_OPTIONS);
  } catch (err) {
    console.error("QR do talão sem internet", err);
  }
  return dados;
}

/** O período sem internet chegou ao BOSS (art. 18.º, n.º 4). Sem resposta, fica para a próxima factura enviada. */
export async function registarPeriodo(f: FacturaSemInternet) {
  await supabase().schema("restaurante").rpc("contingencia_periodo", {
    p_aparelho: f.aparelho, p_inicio: f.periodo.inicio, p_fim: f.feita_em, p_primeira: f.periodo.primeira, p_ultima: f.full_number,
    p_facturas: f.periodo.facturas,
  }).then(() => undefined, () => undefined);
}
