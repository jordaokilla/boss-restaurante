"use client";
import { useState } from "react";
import { MonitorUp, Printer } from "lucide-react";
import { api, mensagem } from "@/lib/api";
import { imprimirConta } from "@/lib/imprimirConta";
import type { Eu } from "@/lib/tipos";

/**
 * «Imprimir na caixa»: o tablet sem impressora manda o papel para a caixa principal. Sem `factura`, a conta da mesa
 * antes de pagar; com ela, o talão dessa factura. Diz para quem foi («Enviado para a caixa: Marta»).
 */
export function BotaoNaCaixa({ pedido, factura, className = "btn btn-ghost btn-sm", texto = "Imprimir na caixa" }: { pedido: string; factura?: string | null; className?: string; texto?: string }) {
  const [ocupado, setOcupado] = useState(false);
  const [estado, setEstado] = useState<{ ok: boolean; texto: string } | null>(null);
  return (
    <span className="inline-flex flex-col items-start">
      <button
        type="button"
        className={className}
        disabled={ocupado}
        onClick={async () => {
          setOcupado(true);
          setEstado(null);
          try {
            const r = await api.caixaImprimir(pedido, factura);
            setEstado({ ok: true, texto: r.para.length ? `Enviado para a caixa: ${r.para.join(", ")}.` : "Enviado para a caixa." });
          } catch (err) {
            setEstado({ ok: false, texto: mensagem(err) });
          } finally {
            setOcupado(false);
          }
        }}
      >
        <MonitorUp size={17} aria-hidden />
        {ocupado ? "A enviar…" : texto}
      </button>
      {estado && <span className={`mt-1.5 text-sm font-medium ${estado.ok ? "text-success" : "text-danger"}`} role={estado.ok ? "status" : "alert"}>{estado.texto}</span>}
    </span>
  );
}

/** Imprime aqui, neste aparelho, a conta da mesa antes de pagar (consulta de mesa, não é factura). */
export function BotaoConta({ eu, pedido, className = "btn btn-ghost btn-sm", texto = "Imprimir a conta" }: { eu: Eu; pedido: string; className?: string; texto?: string }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start">
      <button
        type="button"
        className={className}
        disabled={ocupado}
        onClick={async () => {
          setOcupado(true);
          setErro(null);
          try {
            await imprimirConta(pedido, { restaurante: eu.restaurante?.nome ?? eu.empresa ?? "Restaurante", empresa: eu.empresa, largura: eu.restaurante?.largura_talao ?? 80 });
          } catch (err) {
            setErro(mensagem(err));
          } finally {
            setOcupado(false);
          }
        }}
      >
        <Printer size={17} aria-hidden />
        {ocupado ? "A preparar…" : texto}
      </button>
      {erro && <span className="mt-1.5 text-sm font-medium text-danger" role="alert">{erro}</span>}
    </span>
  );
}
