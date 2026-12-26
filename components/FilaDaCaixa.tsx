"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Printer, X } from "lucide-react";
import { api, mensagem } from "@/lib/api";
import { imprimirConta } from "@/lib/imprimirConta";
import { imprimirTalao } from "@/lib/imprimirTalao";
import { nomeDoPedido } from "@/lib/formato";
import { supabase } from "@/lib/supabase";
import type { Eu, PedidoDeImpressao } from "@/lib/tipos";

/** Um toque curto quando chega um pedido novo (o computador da caixa pode estar com o ecrã noutra coisa). */
function tocar() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.4);
    o.onended = () => ctx.close();
  } catch {
    // Sem som: a faixa basta.
  }
}

function hora(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-AO", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Fila «Imprimir na caixa»: no computador da caixa principal (ou de quem tem a caixa, se nenhuma for a principal)
 * aparecem os pedidos de impressão feitos nos tablets sem impressora. Imprimir manda o papel para a impressora deste
 * computador; Dispensar tira-o da fila sem imprimir.
 */
export function FilaDaCaixa({ eu }: { eu: Eu }) {
  const [fila, setFila] = useState<PedidoDeImpressao[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const vistos = useRef<Set<string> | null>(null);
  const largura = eu.restaurante?.largura_talao ?? 80;

  const carregar = useCallback(async () => {
    try {
      const r = await api.caixaImpressoes();
      const nova = r.recebe ? r.fila : [];
      const antes = vistos.current;
      if (antes && nova.some((p) => !antes.has(p.id))) tocar();
      vistos.current = new Set(nova.map((p) => p.id));
      setFila(nova);
    } catch {
      // Sem rede ou base sem a fila: tenta outra vez na próxima volta.
    }
  }, []);

  useEffect(() => {
    if (!eu.company_id) return;
    let espera: ReturnType<typeof setTimeout> | null = null;
    const pedir = () => {
      if (espera) return;
      espera = setTimeout(() => {
        espera = null;
        void carregar();
      }, 300);
    };
    const primeira = setTimeout(() => void carregar(), 0);
    const canal = supabase()
      .channel(`fila-caixa-${eu.company_id}`)
      .on("postgres_changes", { event: "INSERT", schema: "restaurante", table: "sinais", filter: `company_id=eq.${eu.company_id}` }, pedir)
      .subscribe();
    const relogio = setInterval(() => document.visibilityState === "visible" && void carregar(), 15000);
    const visivel = () => document.visibilityState === "visible" && void carregar();
    document.addEventListener("visibilitychange", visivel);
    return () => {
      clearTimeout(primeira);
      if (espera) clearTimeout(espera);
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", visivel);
      supabase().removeChannel(canal);
    };
  }, [eu.company_id, carregar]);

  async function tratar(p: PedidoDeImpressao, imprimir: boolean) {
    setOcupado(p.id);
    setErro(null);
    try {
      if (imprimir) {
        if (p.tipo === "talao" && p.factura_id) await imprimirTalao(p.factura_id, largura);
        else await imprimirConta(p.pedido_id, { restaurante: eu.restaurante?.nome ?? eu.empresa ?? "Restaurante", empresa: eu.empresa, largura });
      }
      const r = await api.caixaImpressaoTratada(p.id, imprimir);
      const nova = r.recebe ? r.fila : [];
      vistos.current = new Set(nova.map((x) => x.id));
      setFila(nova);
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(null);
    }
  }

  if (!fila.length) return null;
  return (
    <section aria-label="Pedidos para imprimir na caixa" className="border-b border-line bg-accent-soft print:hidden">
      <div className="container-x py-2.5">
        <p className="text-sm font-semibold">
          <Printer size={15} className="mr-1.5 inline align-[-2px]" aria-hidden />
          Para imprimir na caixa ({fila.length})
        </p>
        <ul className="mt-2 flex flex-col gap-2">
          {fila.map((p) => (
            <li key={p.id} className="card flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
              <span className="min-w-0 flex-1 basis-48">
                <span className="block truncate font-semibold">
                  {p.tipo === "conta" ? "Conta" : `Talão ${p.numero ?? ""}`.trim()} · {nomeDoPedido(p.pedido)}
                </span>
                <span className="block truncate text-xs text-muted">Pedido por {p.por ?? "alguém da equipa"} às {hora(p.pedido_em)}</span>
              </span>
              <span className="ml-auto flex shrink-0 gap-2">
                <button type="button" className="btn btn-primary btn-sm" disabled={ocupado === p.id} onClick={() => tratar(p, true)}>
                  <Printer size={15} aria-hidden />
                  {ocupado === p.id ? "A imprimir…" : "Imprimir"}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado === p.id} onClick={() => tratar(p, false)} aria-label={`Dispensar ${p.tipo === "conta" ? "a conta" : "o talão"} de ${nomeDoPedido(p.pedido)}`}>
                  <X size={15} aria-hidden />
                  <span className="hidden sm:inline">Dispensar</span>
                </button>
              </span>
            </li>
          ))}
        </ul>
        {erro && <p className="mt-2 text-sm font-medium text-danger" role="alert">{erro}</p>}
      </div>
    </section>
  );
}
