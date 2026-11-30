"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Phone, Plus } from "lucide-react";
import { api, mensagem } from "@/lib/api";
import { useAgora } from "@/lib/aoVivo";
import { hora } from "@/lib/formato";
import type { Eu, MesaSala, Reserva } from "@/lib/tipos";
import { Carregar, Moldura } from "@/components/Moldura";
import { Folha } from "@/components/Folha";

/** Dia de hoje em Luanda (AAAA-MM-DD). */
export function hojeEmLuanda(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda" }).format(new Date());
}
const somarDias = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Dia e hora escritos no ecrã, em Luanda (UTC+1, sem hora de Verão). */
const momento = (dia: string, h: string) => `${dia}T${h}:00+01:00`;
const diaDe = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda" }).format(new Date(iso));
const horaDe = (iso: string) => hora(iso).replace("h", ":");

function tituloDoDia(dia: string): string {
  const hoje = hojeEmLuanda();
  const nome = new Intl.DateTimeFormat("pt-AO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${dia}T12:00:00Z`));
  if (dia === hoje) return `Hoje, ${nome}`;
  if (dia === somarDias(hoje, 1)) return `Amanhã, ${nome}`;
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

const ESTADO: Record<Reserva["estado"], { nome: string; cls: string }> = {
  marcada: { nome: "Marcada", cls: "bg-accent-soft text-accent-text" },
  sentada: { nome: "Sentou-se", cls: "bg-success-soft text-success" },
  cancelada: { nome: "Cancelada", cls: "bg-divider text-muted" },
  faltou: { nome: "Faltou", cls: "bg-danger-soft text-danger" },
};

function Erro({ texto }: { texto: string | null }) {
  return texto ? <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{texto}</p> : null;
}

type Formulario = { id: string | null; nome: string; telefone: string; pessoas: string; dia: string; hora: string; mesa: string; nota: string };

function FormReserva({ inicial, mesas, onGuardada }: { inicial: Formulario; mesas: MesaSala[]; onGuardada: (r: Reserva) => void }) {
  const [f, setF] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const mudar = (campo: keyof Formulario) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [campo]: e.target.value });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setOcupado(true);
        setErro(null);
        api.reservaGuardar({ id: f.id, nome: f.nome, telefone: f.telefone, pessoas: Number.parseInt(f.pessoas, 10) || 0, quando: momento(f.dia, f.hora), mesa: f.mesa || null, nota: f.nota })
          .then(onGuardada)
          .catch((err) => setErro(mensagem(err)))
          .finally(() => setOcupado(false));
      }}
    >
      <div>
        <label className="field-label" htmlFor="r-nome">Nome</label>
        <input id="r-nome" className="field" maxLength={120} autoComplete="off" value={f.nome} onChange={mudar("nome")} required />
      </div>
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <div>
          <label className="field-label" htmlFor="r-tel">Telefone</label>
          <input id="r-tel" className="field" type="tel" inputMode="tel" autoComplete="off" placeholder="923 000 000" value={f.telefone} onChange={mudar("telefone")} />
        </div>
        <div>
          <label className="field-label" htmlFor="r-pessoas">Pessoas</label>
          <input id="r-pessoas" className="field" type="number" min={1} max={99} value={f.pessoas} onChange={mudar("pessoas")} required />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="field-label" htmlFor="r-dia">Dia</label>
          <input id="r-dia" className="field" type="date" value={f.dia} onChange={mudar("dia")} required />
        </div>
        <div>
          <label className="field-label" htmlFor="r-hora">Hora</label>
          <input id="r-hora" className="field" type="time" step={900} value={f.hora} onChange={mudar("hora")} required />
        </div>
      </div>
      <div>
        <label className="field-label" htmlFor="r-mesa">Mesa</label>
        <select id="r-mesa" className="field" value={f.mesa} onChange={mudar("mesa")}>
          <option value="">Escolher mais tarde</option>
          {mesas.map((m) => <option key={m.id} value={m.id}>Mesa {m.nome} · {m.lugares} lugares</option>)}
        </select>
        <p className="hint">A mesa fica guardada durante 2 horas a partir da hora da reserva.</p>
      </div>
      <div>
        <label className="field-label" htmlFor="r-nota">Nota <span className="font-normal text-muted">(opcional)</span></label>
        <textarea id="r-nota" className="field" rows={2} maxLength={500} placeholder="Aniversário, cadeira de bebé, esplanada…" value={f.nota} onChange={mudar("nota")} />
      </div>
      <Erro texto={erro} />
      <button type="submit" className="btn btn-primary w-full" disabled={ocupado || !f.nome.trim() || !f.dia || !f.hora}>
        {ocupado ? "A guardar…" : f.id ? "Guardar alterações" : "Marcar a reserva"}
      </button>
    </form>
  );
}

function CartaoReserva({ r, onEditar, onSentar, onEstado, ocupado }: {
  r: Reserva; ocupado: boolean;
  onEditar: () => void; onSentar: () => void; onEstado: (e: "cancelada" | "faltou") => void;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const marcada = r.estado === "marcada";
  return (
    <li className={`card p-4 ${marcada ? "" : "opacity-75"}`}>
      <div className="flex items-start gap-3">
        <span className="w-14 shrink-0 font-display text-xl leading-tight font-extrabold">{horaDe(r.quando)}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate text-[15px] font-semibold">{r.nome}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ESTADO[r.estado].cls}`}>{ESTADO[r.estado].nome}</span>
          </span>
          <span className="block text-sm text-muted">
            {r.pessoas === 1 ? "1 pessoa" : `${r.pessoas} pessoas`} · {r.mesa ? `Mesa ${r.mesa.nome}` : "Sem mesa"}
          </span>
          {r.nota && <span className="mt-1 block text-sm">{r.nota}</span>}
          {r.aviso && marcada && <span className="mt-1 block text-xs font-medium text-accent-text">{r.aviso}</span>}
        </span>
      </div>
      {marcada && (
        confirmar ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-divider p-2.5">
            <span className="flex-1 text-sm font-medium">Cancelar esta reserva?</span>
            <button type="button" className="btn btn-danger btn-sm" disabled={ocupado} onClick={() => onEstado("cancelada")}>Sim, cancelar</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => setConfirmar(false)}>Não</button>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-strong btn-sm" disabled={ocupado} onClick={onSentar}>Sentar</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={onEditar}>Mudar</button>
            {r.telefone && (
              <a href={`tel:${r.telefone.replace(/\s/g, "")}`} className="btn btn-ghost btn-sm" aria-label={`Ligar a ${r.nome}`}>
                <Phone size={14} aria-hidden />Ligar
              </a>
            )}
            <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => onEstado("faltou")}>Faltou</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => setConfirmar(true)}>Cancelar</button>
          </div>
        )
      )}
    </li>
  );
}

export function Reservas({ eu }: { eu: Eu }) {
  const router = useRouter();
  const [dia, setDia] = useState(hojeEmLuanda);
  const [lista, setLista] = useState<Reserva[] | null>(null);
  const [mesas, setMesas] = useState<MesaSala[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [form, setForm] = useState<Formulario | null>(null);
  const [aSentar, setASentar] = useState<Reserva | null>(null);
  // As reservas de hoje, para saber que mesas estão guardadas quando alguém se senta agora.
  const [deHoje, setDeHoje] = useState<Reserva[]>([]);
  const agora = useAgora();

  const carregar = useCallback(async (d: string) => {
    try {
      const hoje = hojeEmLuanda();
      const [r, s, h] = await Promise.all([api.reservas(d), api.sala(), d === hoje ? null : api.reservas(hoje)]);
      setLista(r.reservas);
      setDeHoje((h ?? r).reservas);
      setMesas(s.areas.flatMap((a) => a.mesas));
      setErro(null);
    } catch (err) {
      setErro(mensagem(err));
    }
  }, []);
  // Também corre quando se volta a este ecrã (a aplicação guarda-o em memória): larga o «ocupado» e relê o dia.
  useEffect(() => {
    const t = setTimeout(() => {
      setOcupado(false);
      void carregar(dia);
    }, 0);
    return () => clearTimeout(t);
  }, [carregar, dia]);

  async function correr(fn: () => Promise<unknown>) {
    setOcupado(true);
    setErro(null);
    try {
      await fn();
      await carregar(dia);
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }

  async function sentar(r: Reserva, mesa?: string) {
    setOcupado(true);
    setErro(null);
    try {
      const pedido = await api.reservaSentar(r.id, mesa ?? null);
      router.push(`/mesa?p=${pedido}`);
    } catch (err) {
      setErro(mensagem(err));
      setOcupado(false);
    }
  }

  const novo = (): Formulario => ({ id: null, nome: "", telefone: "", pessoas: "2", dia, hora: "20:00", mesa: "", nota: "" });
  const marcadas = (lista ?? []).filter((r) => r.estado === "marcada");
  const pessoas = marcadas.reduce((t, r) => t + r.pessoas, 0);
  const livres = mesas.filter((m) => !m.pedido);
  /** A outra reserva marcada que guarda a mesa entre agora e o fim desta (a base também o confere ao sentar). */
  const guardadaPara = (mesa: string, r: Reserva) => {
    const fim = agora + r.duracao * 60000;
    return deHoje.find((x) => {
      if (x.id === r.id || x.estado !== "marcada" || x.mesa?.id !== mesa) return false;
      const ini = new Date(x.quando).getTime();
      return ini < fim && ini + x.duracao * 60000 > agora;
    });
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="h-title">Reservas</h1>
          <p className="text-sm text-muted">{eu.casa ? `${eu.casa.nome} · ` : ""}Marcadas pela equipa, por telefone ou ao balcão.</p>
        </div>
        <button type="button" className="btn btn-primary" disabled={eu.modulo === "suspenso"} onClick={() => { setAviso(null); setForm(novo()); }}>
          <Plus size={18} aria-hidden />Nova reserva
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button type="button" className="btn btn-ghost btn-sm px-2.5" aria-label="Dia anterior" onClick={() => setDia(somarDias(dia, -1))}><ChevronLeft size={18} aria-hidden /></button>
        <label className="sr-only" htmlFor="r-ver-dia">Dia</label>
        <input id="r-ver-dia" className="field max-w-44" type="date" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} />
        <button type="button" className="btn btn-ghost btn-sm px-2.5" aria-label="Dia seguinte" onClick={() => setDia(somarDias(dia, 1))}><ChevronRight size={18} aria-hidden /></button>
        {dia !== hojeEmLuanda() && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDia(hojeEmLuanda())}>Hoje</button>}
      </div>
      <div>
        <h2 className="font-display text-base font-bold">{tituloDoDia(dia)}</h2>
        {lista && <p className="text-sm text-muted">{marcadas.length === 0 ? "Sem reservas marcadas." : `${marcadas.length === 1 ? "1 reserva marcada" : `${marcadas.length} reservas marcadas`} · ${pessoas === 1 ? "1 pessoa" : `${pessoas} pessoas`}`}</p>}
      </div>

      <Erro texto={erro} />
      {aviso && <p className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-text" role="status">{aviso}</p>}

      {!lista ? (!erro && <Carregar />) : lista.length === 0 ? (
        <div className="card p-6 text-center">
          <p className="text-[15px] text-muted">Ainda não há reservas para este dia.</p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {lista.map((r) => (
            <CartaoReserva
              key={r.id}
              r={r}
              ocupado={ocupado}
              onEditar={() => {
                setAviso(null);
                setForm({ id: r.id, nome: r.nome, telefone: r.telefone ?? "", pessoas: String(r.pessoas), dia: diaDe(r.quando), hora: horaDe(r.quando), mesa: r.mesa?.id ?? "", nota: r.nota ?? "" });
              }}
              onSentar={() => (r.mesa ? sentar(r) : setASentar(r))}
              onEstado={(e) => correr(() => api.reservaEstado(r.id, e))}
            />
          ))}
        </ul>
      )}

      <Folha aberta={!!form} titulo={form?.id ? "Mudar a reserva" : "Nova reserva"} onFechar={() => setForm(null)}>
        {form && (
          <FormReserva
            key={form.id ?? "nova"}
            inicial={form}
            mesas={mesas}
            onGuardada={(r) => {
              setForm(null);
              setAviso(r.aviso);
              const d = diaDe(r.quando);
              if (d !== dia) setDia(d);
              else void carregar(dia);
            }}
          />
        )}
      </Folha>

      <Folha aberta={!!aSentar} titulo="Em que mesa se senta?" onFechar={() => setASentar(null)}>
        {aSentar && (
          <div className="space-y-3">
            <p className="text-sm text-muted">{aSentar.nome} · {aSentar.pessoas === 1 ? "1 pessoa" : `${aSentar.pessoas} pessoas`}. Escolha uma mesa livre.</p>
            {livres.length === 0 ? <p className="text-[15px]">Não há mesas livres agora.</p> : (
              <div className="grid grid-cols-3 gap-2">
                {livres.map((m) => {
                  const outra = guardadaPara(m.id, aSentar);
                  return (
                    <button key={m.id} type="button" disabled={ocupado || !!outra} className="card flex min-h-16 flex-col items-center justify-center p-2 hover:border-muted disabled:opacity-60"
                      onClick={() => { const r = aSentar; setASentar(null); void sentar(r, m.id); }}>
                      <span className="font-display text-lg font-bold">{m.nome}</span>
                      <span className={`text-xs ${outra ? "font-semibold text-accent-text" : "text-muted"}`}>{outra ? `Reservada ${hora(outra.quando)}` : `${m.lugares} lugares`}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Folha>
    </div>
  );
}

export function PaginaReservas() {
  return <Moldura papeis={["gerente", "empregado"]}>{(eu) => <Reservas eu={eu} />}</Moldura>;
}
