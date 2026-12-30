"use client";
/**
 * A conta da mesa antes de pagar (consulta de mesa): o que a mesa consumiu e o total, para o cliente conferir. Não é
 * documento fiscal e diz isso em letra grande; a factura sai só ao fechar a conta. Imprime-se pelo mesmo caminho do
 * talão (lib/imprimirTalao.ts), na largura definida em Gestão.
 */
import { api } from "./api";
import { escapeHtml, type ReceiptWidth } from "./boss/invoiceReceipt";
import { hora, kz, nomeDoPedido, quantidade } from "./formato";
import { imprimirHtml } from "./imprimirTalao";
import type { Conta } from "./tipos";

export function htmlDaConta(o: { restaurante: string; empresa: string | null; conta: Conta; largura: ReceiptWidth; agora?: Date }): string {
  const papel = o.largura === 58 ? { pagina: 58, corpo: 50, letra: 11 } : { pagina: 80, corpo: 72, letra: 13 };
  const { conta } = o;
  const titulo = nomeDoPedido(conta.pedido);
  const quando = (o.agora ?? new Date()).toISOString();
  const linhas = conta.linhas
    .filter((l) => l.quantidade > 0)
    .map((l) => `<div class="linha"><span class="q">${escapeHtml(quantidade(l.quantidade))}×</span><span class="n">${escapeHtml(l.nome)}</span><span class="v">${escapeHtml(kz(l.total))}</span></div>`)
    .join("");
  const pago = conta.facturas.reduce((s, f) => s + Number(f.total || 0), 0);
  return `<!doctype html><html lang="pt-AO"><head><meta charset="utf-8"><title>Conta ${escapeHtml(titulo)}</title>
<style>
@page { size: ${papel.pagina}mm auto; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; padding: 3mm ${(papel.pagina - papel.corpo) / 2}mm 6mm; width: ${papel.pagina}mm; font-family: Arial, Helvetica, sans-serif; font-size: ${papel.letra}px; color: #000; background: #fff; }
.topo { text-align: center; font-weight: 700; font-size: 1.1em; }
.empresa { text-align: center; font-size: 0.85em; }
.titulo { text-align: center; font-weight: 800; letter-spacing: 0.06em; margin-top: 2mm; }
.mesa { text-align: center; font-size: 1.6em; font-weight: 800; line-height: 1.15; margin: 1mm 0; }
.muted { text-align: center; font-size: 0.85em; margin-bottom: 2mm; }
.linha { display: flex; gap: 1.5mm; padding: 1mm 0; border-top: 1px dashed #000; }
.q { min-width: 8mm; }
.n { flex: 1; }
.v { white-space: nowrap; }
.soma { display: flex; justify-content: space-between; padding: 0.6mm 0; }
.total { display: flex; justify-content: space-between; font-size: 1.35em; font-weight: 800; border-top: 1.5px solid #000; margin-top: 1mm; padding-top: 1.5mm; }
.aviso { text-align: center; font-weight: 800; border: 1.5px solid #000; padding: 1.2mm; margin: 3mm 0 1mm; }
.rodape { text-align: center; font-size: 0.85em; }
</style></head><body>
<div class="topo">${escapeHtml(o.restaurante)}</div>
${o.empresa && o.empresa !== o.restaurante ? `<div class="empresa">${escapeHtml(o.empresa)}</div>` : ""}
<div class="titulo">CONSULTA DE MESA</div>
<div class="mesa">${escapeHtml(titulo)}</div>
<div class="muted">${escapeHtml(hora(quando))}${conta.pedido.pessoas ? ` · ${conta.pedido.pessoas} pessoas` : ""}</div>
${linhas}
${conta.iva > 0 ? `<div class="soma" style="border-top:1px dashed #000;padding-top:1mm"><span>Sem IVA</span><span>${escapeHtml(kz(conta.subtotal))}</span></div><div class="soma"><span>IVA</span><span>${escapeHtml(kz(conta.iva))}</span></div>` : ""}
${pago > 0 ? `<div class="soma"><span>Já pago</span><span>${escapeHtml(kz(pago))}</span></div>` : ""}
<div class="total"><span>${pago > 0 ? "Falta pagar" : "Total"}</span><span>${escapeHtml(kz(conta.total))}</span></div>
<div class="aviso">ESTE DOCUMENTO NÃO SERVE DE FACTURA</div>
<div class="rodape">A factura é emitida ao pagar.</div>
</body></html>`;
}

/** Lê a conta do pedido na base e imprime-a neste aparelho. */
export async function imprimirConta(pedido: string, o: { restaurante: string; empresa: string | null; largura: ReceiptWidth }): Promise<void> {
  const conta = await api.conta(pedido);
  // Fica registado o que o cliente viu no papel: depois disto, só o gerente tira artigos desta conta. Uma base ainda
  // sem esta função (ou uma falha momentânea) não impede a impressão.
  await api.consultaRegistar(pedido).catch(() => {});
  await imprimirHtml(htmlDaConta({ ...o, conta }), o.largura, `Conta ${nomeDoPedido(conta.pedido)}.pdf`);
}
