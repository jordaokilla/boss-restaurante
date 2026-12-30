"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BellRing, CloudOff, Plus } from "lucide-react";
import { api, mensagem } from "@/lib/api";
import { CHAVES, abrirLocal, comCopia, ir, nomeLocal, ouvirLocais, pedidosLocais, type PedidoLocal } from "@/lib/semRede";
import { useLigacao } from "@/lib/sem-rede/react";
import { useAgora, useAoVivo } from "@/lib/aoVivo";
import { observarSala } from "@/lib/avisosDaSala";
import { contaEsquecida, dia, ha, hora, kz, nomeDoPedido } from "@/lib/formato";
import type { Eu, MesaSala, PedidoResumo, Reserva, Sala as SalaT } from "@/lib/tipos";
import { Carregar, Moldura } from "@/components/Moldura";

function avisos(p: PedidoResumo, agora: number): string[] {
  const a: string[] = [];
  if ((p.anulacoes_pedidas ?? 0) > 0) a.push(p.anulacoes_pedidas === 1 ? "Anulação por aprovar" : `${p.anulacoes_pedidas} anulações por aprovar`);
  if (contaEsquecida(p.aberto_em, agora)) a.push(`Aberta desde ${dia(p.aberto_em)}`);
  if (p.por_confirmar > 0) a.push("Pedido do cliente");
  if (p.chamada_em && p.estado !== "conta_pedida") a.push("Chamou");
  if (p.prontos > 0) a.push(p.prontos === 1 ? "1 pronto" : `${p.prontos} prontos`);
  return a;
}

/** A próxima reserva marcada de uma mesa: a que já devia ter chegado (até 30 minutos) ou a que chega nas próximas 3 horas. */
function reservaDaMesa(mesa: string, reservas: Reserva[], agora: number): Reserva | undefined {
  return reservas.find((r) => {
    if (r.estado !== "marcada" || r.mesa?.id !== mesa) return false;
    const t = new Date(r.quando).getTime();
    return t >= agora - 30 * 60000 && t <= agora + 3 * 3600000;
  });
}

const SEM_LOCAIS: PedidoLocal[] = [];
const totalLocal = (l: PedidoLocal) => [...l.por_enviar, ...l.enviados.flatMap((e) => e.linhas)].reduce((s, x) => s + x.preco * x.quantidade, 0);

function CartaoMesa({ mesa, agora, onAbrir, ocupado, reserva, local }: { mesa: MesaSala; agora: number; onAbrir: () => void; ocupado: boolean; reserva?: Reserva; local?: PedidoLocal }) {
  const p = mesa.pedido;
  if (local) {
    // Aberta ou com artigos lançados neste aparelho sem internet.
    return (
      <button type="button" onClick={onAbrir} disabled={ocupado} className="relative flex min-h-[104px] flex-col justify-between rounded-2xl border border-accent bg-accent-soft p-3 text-left transition active:scale-[0.98] disabled:opacity-60">
        <span className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-strong text-on-strong" aria-hidden><CloudOff size={13} /></span>
        <span className="font-display text-xl leading-none font-bold">{mesa.nome}</span>
        <span className="space-y-0.5">
          <span className="block text-xs font-bold text-accent-text">Neste aparelho</span>
          <span className="block text-xs font-semibold text-accent-text">{kz((p?.total ?? 0) + totalLocal(local))}</span>
          <span className="block text-xs text-muted">{local.por_enviar.length > 0 ? "Por enviar" : "Sem internet"}</span>
        </span>
      </button>
    );
  }
  const conta = p?.estado === "conta_pedida";
  const alerta = p ? avisos(p, agora) : [];
  const cls = !p ? "border-line bg-surface"
    : conta ? "border-strong bg-strong text-on-strong"
    : "border-accent/50 bg-accent-soft";
  return (
    <button
      type="button"
      onClick={onAbrir}
      disabled={ocupado}
      className={`relative flex min-h-[104px] flex-col justify-between rounded-2xl border p-3 text-left transition active:scale-[0.98] disabled:opacity-60 ${cls}`}
    >
      {alerta.length > 0 && (
        <span className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-danger text-white" aria-hidden>
          <BellRing size={13} />
        </span>
      )}
      <span className="font-display text-xl leading-none font-bold">{mesa.nome}</span>
      {!p ? (
        reserva ? (
          <span className="text-xs leading-tight">
            <span className="block font-bold text-accent-text">Reserva {hora(reserva.quando)}</span>
            <span className="block truncate text-muted">{reserva.nome} · {reserva.pessoas} p.</span>
          </span>
        ) : (
          <span className="text-xs leading-tight text-muted">Livre<span className="block">{mesa.lugares} lugares</span></span>
        )
      ) : (
        <span className="space-y-0.5">
          {alerta.length > 0 && <span className={`block text-xs font-bold ${conta ? "text-accent" : "text-danger"}`}>{alerta.join(" · ")}</span>}
          <span className={`block text-xs font-semibold ${conta ? "text-accent" : "text-accent-text"}`}>
            {conta ? "Conta pedida" : kz(p.total)}
          </span>
          <span className={`block text-xs ${conta ? "opacity-80" : "text-muted"}`}>{conta ? kz(p.total) : ha(p.aberto_em, agora)}</span>
        </span>
      )}
    </button>
  );
}

export function Sala({ eu }: { eu: Eu }) {
  const router = useRouter();
  const agora = useAgora();
  const [sala, setSala] = useState<SalaT | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [area, setArea] = useState<string | null>(null);
  const [aAbrir, setAAbrir] = useState<string | null>(null);
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [copiaEm, setCopiaEm] = useState<number | null>(null);
  const ligado = useLigacao();
  const todosLocais = useSyncExternalStore(ouvirLocais, pedidosLocais, () => SEM_LOCAIS);
  // As contas pagas neste aparelho sem internet já não ocupam a mesa (a cópia da sala ainda as mostra abertas).
  const locais = todosLocais.filter((l) => !l.paga);
  const pagos = new Set(todosLocais.flatMap((l) => (l.paga ? [l.id, ...(l.pedido ? [l.pedido] : [])] : [])));

  const euRef = useRef(eu);
  useEffect(() => {
    euRef.current = eu;
  }, [eu]);
  const carregar = useCallback(async () => {
    try {
      // Sem internet, a última sala guardada neste aparelho (com a hora da cópia).
      const r = await comCopia(CHAVES.sala, api.sala);
      // Chamou, conta pedida, pedido pelo QR, prontos: toca alto (só com a sala verdadeira, não com a cópia).
      if (r.copiaEm === null) observarSala(r.dados, euRef.current);
      setSala(r.dados);
      setCopiaEm(r.copiaEm);
      setErro(null);
    } catch (err) {
      setErro(mensagem(err));
    }
    // As reservas de hoje só marcam as mesas: se falharem, a sala continua a servir.
    api.reservas().then((r) => setReservas(r.reservas)).catch(() => {});
  }, []);
  // A aplicação guarda a sala em memória quando se vai a uma mesa, e este efeito volta a correr quando se regressa:
  // limpa a mesa que estava «a abrir» (senão as mesas ficavam desligadas e o clique não fazia nada) e relê a sala.
  useEffect(() => {
    const t = setTimeout(() => {
      setAAbrir(null);
      void carregar();
    }, 0);
    return () => clearTimeout(t);
  }, [carregar]);
  useAoVivo(eu.company_id, carregar);
  // A ligação voltou: a sala verdadeira (com o que os outros aparelhos fizeram).
  useEffect(() => {
    if (!ligado || copiaEm === null) return;
    const t = setTimeout(() => void carregar(), 1500);
    return () => clearTimeout(t);
  }, [ligado, copiaEm, carregar]);

  /** Sem internet: a mesa (ou a venda ao balcão) abre neste aparelho, e fica só nele até a ligação voltar. */
  async function abrirSemRede(mesa: MesaSala | null) {
    setAAbrir(mesa?.id ?? "balcao");
    const existente = mesa?.pedido && !pagos.has(mesa.pedido.id) ? mesa.pedido.id : null;
    const l = await abrirLocal({ mesa: mesa?.id ?? null, mesa_nome: mesa?.nome ?? null, existente });
    ir(router, `/mesa?l=${l.id}`);
  }

  async function abrir(fn: () => Promise<string>, chave: string) {
    setAAbrir(chave);
    try {
      router.push(`/mesa?p=${await fn()}`);
    } catch (err) {
      setErro(mensagem(err));
      setAAbrir(null);
    }
  }

  if (!sala && !erro) return <Carregar />;
  if (!sala) {
    return (
      <div className="card p-5" role="alert">
        <p className="text-[15px]">{erro}</p>
        <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={carregar}>Tentar de novo</button>
      </div>
    );
  }

  const areas = pagos.size === 0 ? sala.areas : sala.areas.map((a) => ({ ...a, mesas: a.mesas.map((m) => (m.pedido && pagos.has(m.pedido.id) ? { ...m, pedido: null } : m)) }));
  const balcaoBoss = sala.balcao.filter((p) => !pagos.has(p.id));
  const actual = areas.find((a) => a.id === area) ?? areas[0];
  const ocupadas = areas.flatMap((a) => a.mesas).filter((m) => m.pedido).length;
  const semMesas = areas.every((a) => a.mesas.length === 0);
  const balcaoLocal = locais.filter((l) => l.tipo === "balcao");
  // Contas abertas há mais de 12 horas (de outro serviço): ficaram esquecidas e prendem artigos por servir.
  const esquecidas = [...areas.flatMap((a) => a.mesas.flatMap((m) => (m.pedido ? [m.pedido] : []))), ...balcaoBoss]
    .filter((p) => contaEsquecida(p.aberto_em, agora))
    .sort((x, y) => x.aberto_em.localeCompare(y.aberto_em));
  const localDe = (m: MesaSala) => locais.find((l) => l.mesa === m.id || (m.pedido && l.pedido === m.pedido.id));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="h-title">Sala</h1>
          <p className="text-sm text-muted">{ocupadas === 1 ? "1 mesa ocupada" : `${ocupadas} mesas ocupadas`}</p>
        </div>
        <button type="button" className="btn btn-strong" disabled={aAbrir !== null || eu.modulo === "suspenso"} onClick={() => (ligado ? abrir(api.abrirBalcao, "balcao") : abrirSemRede(null))}>
          <Plus size={18} aria-hidden />
          Venda ao balcão
        </button>
      </div>

      {erro && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{erro}</p>}

      {copiaEm !== null && (
        <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
          A mostrar a sala guardada às {hora(new Date(copiaEm).toISOString())}. O que os outros aparelhos fizeram depois só aparece quando a ligação voltar.
        </p>
      )}

      {esquecidas.length > 0 && (
        <section aria-label="Contas esquecidas" className="rounded-xl border border-danger bg-danger-soft px-4 py-3" role="alert">
          <p className="text-sm font-bold text-danger">
            {esquecidas.length === 1 ? "Há 1 conta aberta desde outro dia." : `Há ${esquecidas.length} contas abertas desde outro dia.`} Sirva ou anule o que falta e feche-as.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {esquecidas.map((p) => (
              <button key={p.id} type="button" onClick={() => ir(router, `/mesa?p=${p.id}`)} className="btn btn-ghost btn-sm bg-surface">
                {nomeDoPedido(p)} · desde {dia(p.aberto_em)}
              </button>
            ))}
          </div>
        </section>
      )}

      {balcaoLocal.length > 0 && (
        <section aria-label="Vendas ao balcão feitas neste aparelho sem internet">
          <h2 className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">Balcão neste aparelho</h2>
          <div className="flex flex-wrap gap-2">
            {balcaoLocal.map((l) => (
              <button key={l.id} type="button" onClick={() => ir(router, `/mesa?l=${l.id}`)} className="card flex items-center gap-3 border-accent px-4 py-3 text-left">
                <CloudOff size={15} aria-hidden className="text-accent-text" />
                <span className="font-display font-bold">{nomeLocal(l)}</span>
                <span className="text-sm text-muted">{kz(totalLocal(l))}{l.por_enviar.length > 0 ? " · por enviar" : ""}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {balcaoBoss.length > 0 && (
        <section aria-label="Pedidos de balcão em curso">
          <h2 className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">Balcão em curso</h2>
          <div className="flex flex-wrap gap-2">
            {balcaoBoss.map((p) => (
              <button key={p.id} type="button" onClick={() => ir(router, `/mesa?p=${p.id}`)} className="card flex items-center gap-3 px-4 py-3 text-left hover:border-muted">
                <span className="font-display font-bold">{nomeDoPedido(p)}</span>
                <span className={`text-sm ${contaEsquecida(p.aberto_em, agora) ? "font-bold text-danger" : "text-muted"}`}>
                  {kz(p.total)} · {contaEsquecida(p.aberto_em, agora) ? `desde ${dia(p.aberto_em)}` : ha(p.aberto_em, agora)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {semMesas ? (
        <div className="card p-6 text-center">
          <h2 className="h-title">Ainda não há mesas</h2>
          <p className="mt-2 text-[15px] text-muted">
            {eu.papel === "gerente" ? "Crie as salas e as mesas em Gestão › Mesas." : "Peça ao gerente para criar as mesas em Gestão."}
          </p>
          {eu.papel === "gerente" && <button type="button" className="btn btn-primary mt-4" onClick={() => router.push("/gestao")}>Ir para a Gestão</button>}
        </div>
      ) : (
        <>
          {areas.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto" role="tablist" aria-label="Salas">
              {areas.map((a) => (
                <button key={a.id} type="button" role="tab" aria-selected={a.id === actual?.id} onClick={() => setArea(a.id)} className={`tab ${a.id === actual?.id ? "tab-on" : ""}`}>
                  {a.nome}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
            {actual?.mesas.map((m) => (
              <CartaoMesa
                key={m.id}
                mesa={m}
                agora={agora}
                ocupado={aAbrir !== null}
                reserva={m.pedido ? undefined : reservaDaMesa(m.id, reservas, agora)}
                local={localDe(m)}
                onAbrir={() => {
                  const l = localDe(m);
                  if (l) return ir(router, l.pedido && l.id === l.pedido ? `/mesa?p=${l.pedido}` : `/mesa?l=${l.id}`);
                  if (m.pedido) return ir(router, `/mesa?p=${m.pedido.id}`);
                  return ligado ? abrir(() => api.abrirMesa(m.id), m.id) : abrirSemRede(m);
                }}
              />
            ))}
          </div>
          {actual && actual.mesas.length === 0 && <p className="text-sm text-muted">Esta sala ainda não tem mesas.</p>}
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legenda">
            <li className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-line bg-surface" aria-hidden />Livre</li>
            <li className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-accent/50 bg-accent-soft" aria-hidden />Ocupada</li>
            <li className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-strong" aria-hidden />Conta pedida</li>
          </ul>
        </>
      )}
    </div>
  );
}

export function PaginaSala() {
  return <Moldura papeis={["gerente", "empregado"]}>{(eu) => <Sala eu={eu} />}</Moldura>;
}
