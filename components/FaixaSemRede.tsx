"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CloudOff, RefreshCw } from "lucide-react";
import { hora, plural } from "@/lib/formato";
import { arrumar, enviarFila, porEnviar } from "@/lib/sem-rede/fila";
import { instalarNavegacaoSemRede } from "@/lib/sem-rede/navegacao";
import { useFila, useLigacao } from "@/lib/sem-rede/react";
import type { Papel } from "@/lib/tipos";

/**
 * A faixa «sem internet» por baixo do cabeçalho: diz que não há ligação e o que se pode fazer, quantos envios faltam
 * chegar ao BOSS e, depois de chegarem, o que não ficou exactamente como se fez (avisos e recusas).
 */
export function FaixaSemRede({ papel, comPin }: { papel: Papel; comPin: boolean }) {
  const ligado = useLigacao();
  const fila = useFila();
  const [aberta, setAberta] = useState(false);
  useEffect(() => instalarNavegacaoSemRede(), []);

  const pendentes = porEnviar(fila);
  const problemas = fila.filter((a) => a.estado === "aviso" || a.estado === "recusado");
  const feitas = fila.filter((a) => a.estado === "feito");
  const sala = papel === "gerente" || papel === "empregado";
  const oQue = sala
    ? `Pode abrir mesas e vendas ao balcão e lançar pedidos neste aparelho: ao enviar, o talão sai na impressora para a cozinha. Cada mesa fica só neste aparelho até a ligação voltar. Para cobrar, a factura sai deste aparelho e segue para o BOSS e para a AGT quando a internet voltar.${comPin ? " Ao «Trocar», só entra sem internet quem já entrou com o PIN neste aparelho com internet nos últimos 3 dias." : ""}`
    : "Este ecrã não recebe pedidos novos: siga os talões impressos. Quando a ligação voltar, o que foi pedido em papel não aparece aqui outra vez.";

  if (ligado && pendentes.length === 0 && problemas.length === 0 && feitas.length === 0) return null;

  return (
    <div className="print:hidden" role="status" aria-live="polite">
      {!ligado && (
        <div className="border-b border-line bg-strong text-on-strong">
          <div className="container-x py-2.5 text-sm">
            <p className="flex items-center gap-2">
              <CloudOff size={16} aria-hidden className="shrink-0" />
              <span className="font-semibold">Sem internet</span>
              {pendentes.length > 0 && <span className="pill ml-auto bg-surface text-ink">{plural(pendentes.length, "envio por chegar", "envios por chegar")}</span>}
            </p>
            <p className="mt-0.5 opacity-90">{oQue}</p>
          </div>
        </div>
      )}
      {ligado && pendentes.length > 0 && (
        <div className="border-b border-line bg-accent-soft text-accent-text">
          <div className="container-x flex items-center gap-2 py-2.5 text-sm font-medium">
            <RefreshCw size={15} aria-hidden className="shrink-0 animate-spin" />
            A enviar ao BOSS {plural(pendentes.length, "envio feito sem internet", "envios feitos sem internet")}…
          </div>
        </div>
      )}
      {(problemas.length > 0 || (ligado && feitas.length > 0)) && (
        <div className={`border-b border-line ${problemas.length > 0 ? "bg-danger-soft text-danger" : "bg-success-soft text-success"}`}>
          <div className="container-x py-2.5 text-sm">
            <button type="button" className="flex w-full items-center gap-2 text-left font-medium" aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
              {problemas.length > 0 ? <AlertTriangle size={15} aria-hidden className="shrink-0" /> : <CheckCircle2 size={15} aria-hidden className="shrink-0" />}
              <span className="flex-1">
                {problemas.length > 0
                  ? `${plural(problemas.length, "envio feito sem internet precisa", "envios feitos sem internet precisam")} da sua atenção.`
                  : `${plural(feitas.length, "envio feito sem internet chegou", "envios feitos sem internet chegaram")} ao BOSS.`}
              </span>
              <span className="font-bold underline">{aberta ? "Fechar" : "Ver"}</span>
            </button>
            {aberta && (
              <ul className="mt-2 space-y-2 text-ink">
                {[...problemas, ...feitas].map((a) => (
                  <li key={a.id} className="card flex items-start justify-between gap-3 p-3">
                    <span className="min-w-0">
                      <span className="block font-semibold">{a.descricao}</span>
                      <span className="block text-xs text-muted">Feito às {hora(a.feita_em)}{a.enviado_em ? ` · chegou às ${hora(a.enviado_em)}` : ""}</span>
                      {a.mensagem && <span className={`mt-1 block text-sm ${a.estado === "recusado" ? "font-semibold text-danger" : ""}`}>{a.mensagem}</span>}
                      {a.estado === "recusado" && !a.mensagem && <span className="mt-1 block text-sm font-semibold text-danger">Não entrou no BOSS. Lance estes artigos à mão.</span>}
                    </span>
                    <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => void arrumar(a.id)}>Percebi</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {ligado && pendentes.length > 0 && <TentarAgora />}
    </div>
  );
}

/** Ao montar com ligação e coisas por enviar, tenta já (por exemplo, ao abrir a aplicação). */
function TentarAgora() {
  useEffect(() => { void enviarFila(); }, []);
  return null;
}
