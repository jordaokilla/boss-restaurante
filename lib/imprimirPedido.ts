"use client";
/**
 * O talão da cozinha e do bar, feito no aparelho quando não há internet: durante a falha, o ecrã da cozinha não recebe
 * nada e a cozinha trabalha com este papel. Não é documento fiscal nem conta do cliente: só a mesa, a hora, quem pediu
 * e os artigos com as notas, um bloco por estação (cozinha, bar).
 */
import { escapeHtml, type ReceiptWidth } from "./boss/invoiceReceipt";
import { hora, quantidade } from "./formato";
import { imprimirHtml } from "./imprimirTalao";
import type { Estacao } from "./tipos";

export interface LinhaDoTalao { nome: string; quantidade: number; nota: string | null; estacao_id: string | null }

export function htmlDoPedido(o: {
  restaurante: string;
  titulo: string;
  pessoa: string | null;
  quando: string;
  linhas: LinhaDoTalao[];
  estacoes: Estacao[];
  largura: ReceiptWidth;
}): string {
  const papel = o.largura === 58 ? { pagina: 58, corpo: 50, letra: 11 } : { pagina: 80, corpo: 72, letra: 13 };
  const grupos = new Map<string, LinhaDoTalao[]>();
  for (const l of o.linhas) {
    const chave = l.estacao_id ?? "-";
    grupos.set(chave, [...(grupos.get(chave) ?? []), l]);
  }
  const nomeDe = (id: string) => o.estacoes.find((e) => e.id === id)?.nome ?? "Cozinha";
  const blocos = [...grupos.entries()].map(([id, linhas], i) => `
    ${i > 0 ? '<div class="corte">- - - - - - - - - - - - - - - -</div>' : ""}
    <div class="estacao">${escapeHtml(id === "-" ? "Cozinha" : nomeDe(id)).toUpperCase()}</div>
    <div class="mesa">${escapeHtml(o.titulo)}</div>
    <div class="muted">${escapeHtml(hora(o.quando))}${o.pessoa ? ` · ${escapeHtml(o.pessoa)}` : ""}</div>
    ${linhas.map((l) => `<div class="linha"><span class="q">${escapeHtml(quantidade(l.quantidade))}×</span><span>${escapeHtml(l.nome)}${l.nota ? `<span class="nota">${escapeHtml(l.nota)}</span>` : ""}</span></div>`).join("")}
  `).join("");
  return `<!doctype html><html lang="pt-AO"><head><meta charset="utf-8"><title>Pedido ${escapeHtml(o.titulo)}</title>
<style>
@page { size: ${papel.pagina}mm auto; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; padding: 3mm ${(papel.pagina - papel.corpo) / 2}mm 6mm; width: ${papel.pagina}mm; font-family: Arial, Helvetica, sans-serif; font-size: ${papel.letra}px; color: #000; background: #fff; }
.topo { text-align: center; font-size: 0.85em; }
.aviso { text-align: center; font-weight: 700; border: 1.5px solid #000; padding: 1mm; margin: 2mm 0; font-size: 0.85em; }
.estacao { text-align: center; font-weight: 800; letter-spacing: 0.08em; margin-top: 1mm; }
.mesa { text-align: center; font-size: 1.9em; font-weight: 800; line-height: 1.15; margin: 1mm 0; }
.muted { text-align: center; font-size: 0.85em; margin-bottom: 2mm; }
.linha { display: flex; gap: 2mm; font-size: 1.25em; font-weight: 700; padding: 1.2mm 0; border-top: 1px dashed #000; }
.q { min-width: 9mm; }
.nota { display: block; font-size: 0.8em; font-weight: 400; font-style: italic; }
.corte { text-align: center; margin: 4mm 0 2mm; letter-spacing: 0.1em; }
</style></head><body>
<div class="topo">${escapeHtml(o.restaurante)}</div>
<div class="aviso">PEDIDO SEM INTERNET · NÃO É FACTURA</div>
${blocos}
</body></html>`;
}

export async function imprimirPedido(o: Parameters<typeof htmlDoPedido>[0]): Promise<void> {
  await imprimirHtml(htmlDoPedido(o), o.largura, `Pedido ${o.titulo} ${hora(o.quando)}.pdf`);
}
