"use client";
import { useState } from "react";
import { BellRing, Check } from "lucide-react";
import { api, mensagem } from "@/lib/api";
import { useAgora } from "@/lib/aoVivo";
import { useChamadas as useChamadasDaqui } from "@/lib/chamadas";
import { ha } from "@/lib/formato";
import type { ChamadaEquipa, Estacao } from "@/lib/tipos";
import { Folha } from "./Folha";

type Chamadas = ReturnType<typeof useChamadasDaqui>;

/** Os motivos de um toque, conforme quem chama. O primeiro é o mais comum. */
export function motivosDe(estacao: Estacao | null): string[] {
  if (estacao?.tipo === "bar") return ["Bebidas prontas", "Venha ao bar", "Preciso de ajuda"];
  if (estacao?.tipo === "cozinha") return ["Pratos prontos", "Venha à cozinha", "Preciso de ajuda"];
  return ["Venha à caixa", "Talão para levar à mesa", "Preciso de ajuda"];
}

function estado(c: ChamadaEquipa, agora: number): string {
  if (c.vou) return `${c.vou.nome} vai já`;
  const t = ha(c.chamado_em, agora);
  const quem = c.para_todos ? "da sala" : c.para_nome ? `de ${c.para_nome}` : "do empregado";
  return `À espera ${quem}${t === "agora" ? "" : ` há ${t}`}`;
}

/** Uma chamada feita daqui: quem vem, ou «à espera» com «Tocar outra vez» e «Já não é preciso». */
export function EstadoDaChamada({ c, chamadas, compacto = false }: { c: ChamadaEquipa; chamadas: Chamadas; compacto?: boolean }) {
  const agora = useAgora();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  async function fazer(f: () => Promise<unknown>) {
    setOcupado(true);
    setErro(null);
    try {
      await f();
      await chamadas.carregar();
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }
  if (c.vou) {
    return (
      <p className={`rounded-lg bg-success-soft px-3 py-2 text-center text-sm font-bold text-success ${compacto ? "" : "w-full"}`} role="status">
        <Check size={15} aria-hidden className="mr-1 inline align-[-2px]" />
        {estado(c, agora)}
      </p>
    );
  }
  return (
    <div className="rounded-lg bg-accent-soft px-3 py-2" role="status">
      <p className="text-center text-sm font-bold text-accent-text">
        <BellRing size={15} aria-hidden className="mr-1 inline align-[-2px]" />
        {!compacto && c.motivo ? `${c.motivo} · ` : ""}{estado(c, agora)}
      </p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          className="btn btn-ghost btn-sm flex-1"
          disabled={ocupado}
          onClick={() => fazer(() => api.chamarEmpregado(c.pedido?.id ?? null, null, c.estacao_id))}
        >
          Tocar outra vez
        </button>
        <button type="button" className="btn btn-ghost btn-sm flex-1" disabled={ocupado} onClick={() => fazer(() => api.chamadaCancelar(c.id))}>
          Já não é preciso
        </button>
      </div>
      {erro && <p className="mt-1 text-center text-xs font-medium text-danger" role="alert">{erro}</p>}
    </div>
  );
}

/**
 * «Chamar empregado» da cozinha, do bar e da caixa, sem mesa: um toque num motivo chama logo a sala toda. Por baixo,
 * as chamadas feitas daqui sem mesa (as de um pedido aparecem no próprio pedido).
 */
export function ChamarEmpregado({ estacao, chamadas, className = "" }: { estacao: Estacao | null; chamadas: Chamadas; className?: string }) {
  const [aberta, setAberta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  if (chamadas.dados && !chamadas.dados.pode_chamar) return null;

  async function chamar(motivo: string) {
    setOcupado(true);
    setErro(null);
    try {
      await api.chamarEmpregado(null, motivo, estacao?.id ?? null);
      await chamadas.carregar();
      setAberta(false);
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <button type="button" className={`btn btn-strong btn-sm shrink-0 ${className}`} onClick={() => { setErro(null); setAberta(true); }}>
        <BellRing size={15} aria-hidden />
        Chamar empregado
      </button>
      <Folha aberta={aberta} titulo="Chamar o empregado de sala" onFechar={() => setAberta(false)}>
        <p className="text-sm text-muted">Toca alto nos aparelhos da sala. Para chamar quem trata de uma mesa, use «Chamar empregado» no próprio pedido pronto.</p>
        <div className="mt-4 flex flex-col gap-2">
          {motivosDe(estacao).map((m, i) => (
            <button key={m} type="button" className={`btn ${i === 0 ? "btn-primary" : "btn-ghost"} w-full`} disabled={ocupado} onClick={() => chamar(m)}>
              {m}
            </button>
          ))}
        </div>
        {erro && <p className="mt-3 text-sm font-medium text-danger" role="alert">{erro}</p>}
      </Folha>
    </>
  );
}

/** As chamadas feitas daqui sem pedido (gerais), para quem chamou ver se alguém vem. */
export function ChamadasFeitasAqui({ chamadas }: { chamadas: Chamadas }) {
  const gerais = (chamadas.dados?.minhas ?? []).filter((c) => !c.pedido);
  if (!gerais.length) return null;
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Chamadas feitas daqui">
      {gerais.map((c) => (
        <li key={c.id}><EstadoDaChamada c={c} chamadas={chamadas} /></li>
      ))}
    </ul>
  );
}

/** No pedido pronto da estação: «Chamar empregado» (vai para quem abriu a mesa) ou o estado da chamada já feita. */
export function ChamarDoPedido({ pedido, estacao, chamadas, disabled }: { pedido: string; estacao: Estacao; chamadas: Chamadas; disabled?: boolean }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const feita = (chamadas.dados?.minhas ?? []).filter((c) => c.pedido?.id === pedido).sort((a, b) => b.chamado_em.localeCompare(a.chamado_em))[0];
  if (chamadas.dados && !chamadas.dados.pode_chamar) return null;
  if (feita) return <div className="mt-3"><EstadoDaChamada c={feita} chamadas={chamadas} compacto /></div>;
  async function chamar() {
    setOcupado(true);
    setErro(null);
    try {
      await api.chamarEmpregado(pedido, motivosDe(estacao)[0], estacao.id);
      await chamadas.carregar();
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }
  return (
    <>
      <button type="button" className="btn btn-strong mt-2 w-full" disabled={disabled || ocupado} onClick={chamar}>
        <BellRing size={16} aria-hidden />
        {ocupado ? "A chamar…" : "Chamar empregado"}
      </button>
      {erro && <p className="mt-1 text-center text-xs font-medium text-danger" role="alert">{erro}</p>}
    </>
  );
}

/** Na caixa (computador da caixa principal ou quem tem o papel «Caixa»): chamar alguém da sala e ver quem vem. */
export function ChamarDaCaixa({ companyId }: { companyId: string }) {
  const chamadas = useChamadasDaqui(companyId);
  if (!chamadas.dados?.pode_chamar) return null;
  return (
    <section aria-label="Chamar o empregado de sala" className="border-b border-line print:hidden">
      <div className="container-x space-y-2 py-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted">Precisa de alguém da sala aqui na caixa?</p>
          <ChamarEmpregado estacao={null} chamadas={chamadas} />
        </div>
        <ChamadasFeitasAqui chamadas={chamadas} />
      </div>
    </section>
  );
}
