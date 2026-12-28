"use client";
/**
 * O resumo do fecho da caixa em talão (80 ou 58 mm): quando abriu e fechou e quem, o que se vendeu (total, pedidos,
 * facturas, por forma de pagamento), a gaveta (fundo, numerário, entradas, saídas, esperado, contado, diferença), o
 * que pede atenção (anulações, contas por pagar, numerário fora da caixa) e os artigos vendidos. É controlo interno:
 * não é documento fiscal. Os dados vêm de restaurante.caixa_relatorio; imprime-se pelo caminho do talão.
 */
import { api } from "./api";
import { escapeHtml, type ReceiptWidth } from "./boss/invoiceReceipt";
import { dia, FORMA, hora, kz, quantidade } from "./formato";
import { imprimirHtml } from "./imprimirTalao";
import type { Forma, RelatorioCaixa } from "./tipos";

const e = escapeHtml;
const FORMAS: Forma[] = ["numerario", "multicaixa", "transferencia"];

/** «28/12 às 08h05». */
function quando(iso: string | null | undefined): string {
  return iso ? `${dia(iso)} às ${hora(iso)}` : "—";
}

/** «9 h 35 min» entre a abertura e o fecho. */
function duracao(de: string, ate: string): string {
  const min = Math.max(0, Math.round((new Date(ate).getTime() - new Date(de).getTime()) / 60000));
  const h = Math.floor(min / 60);
  return h ? `${h} h ${String(min % 60).padStart(2, "0")} min` : `${min} min`;
}

const linha = (nome: string, valor: string, classe = "") => `<div class="soma ${classe}"><span>${e(nome)}</span><span>${e(valor)}</span></div>`;
const titulo = (texto: string) => `<div class="sec">${e(texto)}</div>`;

export function htmlDoFechoDaCaixa(r: RelatorioCaixa, largura: ReceiptWidth, agora: Date = new Date()): string {
  const papel = largura === 58 ? { pagina: 58, corpo: 50, letra: 11 } : { pagina: 80, corpo: 72, letra: 13 };
  const c = r.caixa;
  const fechada = !!c.fechada_em;
  const ate = c.fechada_em ?? agora.toISOString();
  const casa = r.casa || r.empresa || "Restaurante";
  const pedidos = r.pedidos ?? null;
  const media = pedidos ? r.total / pedidos : null;
  const entradas = c.entradas_total ?? 0;
  const movimentos = (c.saidas ?? []).filter((m) => !m.anulada_em);
  const anuladosMov = (c.saidas ?? []).filter((m) => m.anulada_em).length;
  const anulacoesValor = r.anulacoes.reduce((s, a) => s + Number(a.valor || 0), 0);
  const fora = Number(r.numerario_fora_caixa || 0);
  const diferenca = c.diferenca ?? (c.contado !== null && c.esperado !== undefined ? c.contado - c.esperado : null);
  const textoDiferenca = diferenca === null ? "—" : diferenca === 0 ? "Certo" : diferenca < 0 ? `Falta ${kz(-diferenca)}` : `Sobra ${kz(diferenca)}`;

  const porForma = FORMAS.filter((f) => r.por_forma[f] !== undefined || f === "numerario")
    .map((f) => linha(FORMA[f], kz(Number(r.por_forma[f] ?? 0))))
    .join("");

  const lista = (itens: string[]) => itens.join("");
  const movHtml = movimentos.length
    ? lista(movimentos.map((m) => `<div class="mini"><span>${e(hora(m.quando))} ${m.tipo === "entrada" ? "+" : "−"} ${e(m.motivo)}${m.por ? ` (${e(m.por)})` : ""}</span><span>${e(kz(m.valor))}</span></div>`))
    : "";
  const anulHtml = r.anulacoes.length
    ? lista(r.anulacoes.slice(0, 15).map((a) => `<div class="mini"><span>${e(quantidade(a.quantidade))}× ${e(a.artigo)} · ${e(a.onde)}${a.por ? ` (${e(a.por)})` : ""}</span><span>${e(kz(a.valor))}</span></div>`)) +
      (r.anulacoes.length > 15 ? `<div class="mini"><span>… e mais ${r.anulacoes.length - 15}</span><span></span></div>` : "")
    : "";
  const abertas = r.abertas ?? null;
  const abertasHtml = abertas && abertas.length
    ? lista(abertas.slice(0, 15).map((a) => `<div class="mini"><span>${e(a.onde)}${a.aberto_por ? ` (${e(a.aberto_por)})` : ""}</span><span>${e(kz(a.total))}</span></div>`)) +
      (abertas.length > 15 ? `<div class="mini"><span>… e mais ${abertas.length - 15}</span><span></span></div>` : "")
    : "";
  const artigosHtml = r.artigos.length
    ? lista(r.artigos.map((a) => `<div class="linha"><span class="q">${e(quantidade(Number(a.quantidade)))}×</span><span class="n">${e(a.nome)}</span><span class="v">${e(kz(Number(a.total)))}</span></div>`))
    : `<div class="muted">Nenhum artigo vendido.</div>`;

  return `<!doctype html><html lang="pt-AO"><head><meta charset="utf-8"><title>Fecho de caixa ${e(dia(ate))}</title>
<style>
@page { size: ${papel.pagina}mm auto; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; padding: 3mm ${(papel.pagina - papel.corpo) / 2}mm 6mm; width: ${papel.pagina}mm; font-family: Arial, Helvetica, sans-serif; font-size: ${papel.letra}px; color: #000; background: #fff; }
.topo { text-align: center; font-weight: 700; font-size: 1.1em; }
.empresa { text-align: center; font-size: 0.85em; }
.titulo { text-align: center; font-weight: 800; font-size: 1.25em; letter-spacing: 0.04em; margin: 2mm 0 1mm; }
.muted { text-align: center; font-size: 0.85em; }
.sec { font-weight: 800; letter-spacing: 0.04em; border-top: 1.5px solid #000; margin-top: 2.5mm; padding-top: 1.2mm; margin-bottom: 0.6mm; }
.soma { display: flex; justify-content: space-between; gap: 2mm; padding: 0.5mm 0; }
.soma span:last-child { white-space: nowrap; text-align: right; }
.forte { font-weight: 800; }
.grande { font-size: 1.3em; font-weight: 800; }
.mini { display: flex; justify-content: space-between; gap: 2mm; font-size: 0.85em; padding: 0.4mm 0 0.4mm 2mm; }
.mini span:last-child { white-space: nowrap; }
.linha { display: flex; gap: 1.5mm; padding: 0.8mm 0; border-top: 1px dashed #000; font-size: 0.9em; }
.q { min-width: 8mm; }
.n { flex: 1; }
.v { white-space: nowrap; }
.nota { font-size: 0.9em; margin-top: 1mm; }
.assina { display: flex; gap: 4mm; margin-top: 9mm; font-size: 0.85em; text-align: center; }
.assina div { flex: 1; border-top: 1px solid #000; padding-top: 1mm; }
.aviso { text-align: center; font-size: 0.8em; margin-top: 3mm; }
</style></head><body>
<div class="topo">${e(casa)}</div>
${r.empresa && r.empresa !== casa ? `<div class="empresa">${e(r.empresa)}</div>` : ""}
<div class="titulo">${fechada ? "FECHO DE CAIXA" : "CAIXA ABERTA (PARCIAL)"}</div>

${titulo("TURNO")}
${linha("Abertura", quando(c.aberta_em))}
${c.aberta_por ? linha("Aberta por", c.aberta_por) : ""}
${linha(fechada ? "Fecho" : "Até agora", quando(ate))}
${fechada && c.fechada_por ? linha("Fechada por", c.fechada_por) : ""}
${linha("Duração", duracao(c.aberta_em, ate))}

${titulo("VENDAS")}
${linha("Total vendido", kz(r.total), "grande")}
${pedidos !== null ? linha("Pedidos pagos", String(pedidos)) : ""}
${linha("Facturas", String(r.facturas))}
${media !== null ? linha("Média por pedido", kz(Math.round(media * 100) / 100)) : ""}
${porForma}
${r.conta_quarto?.contas ? linha(`Conta do quarto (${r.conta_quarto.contas})`, kz(r.conta_quarto.total)) : ""}

${titulo("GAVETA (NUMERÁRIO)")}
${linha("Fundo inicial", kz(c.fundo))}
${linha("+ Recebido em numerário", kz(c.numerario ?? 0))}
${entradas ? linha("+ Entradas", kz(entradas)) : ""}
${linha("− Saídas", kz(c.saidas_total ?? 0))}
${movHtml}
${anuladosMov ? `<div class="mini"><span>${anuladosMov} movimento${anuladosMov === 1 ? "" : "s"} anulado${anuladosMov === 1 ? "" : "s"}</span><span></span></div>` : ""}
${linha(fechada ? "Esperado na gaveta" : "Esperado agora", kz(c.esperado ?? 0), "forte")}
${fechada ? linha("Contado", kz(c.contado), "forte") : ""}
${fechada ? linha("Diferença", textoDiferenca, "grande") : ""}
${c.nota ? `<div class="nota">Nota: «${e(c.nota)}»</div>` : ""}

${titulo("CONTROLO")}
${linha("Artigos anulados", r.anulacoes.length ? `${r.anulacoes.length} · ${kz(anulacoesValor)}` : "0")}
${anulHtml}
${abertas === null ? "" : linha(fechada ? "Contas por pagar ao fechar" : "Contas por pagar", abertas.length ? `${abertas.length} · ${kz(Number(r.abertas_total || 0))}` : "0")}
${abertasHtml}
${fora ? linha("Numerário fora da caixa", kz(fora)) : ""}

${titulo("ARTIGOS VENDIDOS")}
${artigosHtml}

<div class="assina"><div>Caixa</div><div>Gerente</div></div>
<div class="aviso">Impresso a ${e(quando(agora.toISOString()))}. Controlo interno: não serve de factura.</div>
</body></html>`;
}

/** Lê o resumo da caixa na base e imprime-o neste aparelho, na largura de talão da casa. */
export async function imprimirFechoDaCaixa(caixa: string, larguraDaCasa: ReceiptWidth = 80): Promise<void> {
  const r = await api.caixaRelatorio(caixa);
  const largura = (r.largura_talao ?? larguraDaCasa) as ReceiptWidth;
  await imprimirHtml(htmlDoFechoDaCaixa(r, largura), largura, `Fecho de caixa ${dia(r.caixa.fechada_em ?? new Date().toISOString()).replace("/", "-")}.pdf`);
}
