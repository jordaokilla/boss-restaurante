"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, CloudOff, Coffee, Search } from "lucide-react";
import { api, mensagem } from "@/lib/api";
import { useAoVivo } from "@/lib/aoVivo";
import { hora, kz, plural } from "@/lib/formato";
import { CHAVES, comCopia, picarPequenoAlmoco, type ArgsPaPicar } from "@/lib/semRede";
import { useFila, useLigacao } from "@/lib/sem-rede/react";
import type { Eu, PaQuarto, PaServido, PequenoAlmoco as Lista } from "@/lib/tipos";
import { Folha } from "@/components/Folha";
import { Aviso, Carregar, Moldura } from "@/components/Moldura";

type Ligada = Extract<Lista, { ligado: true }>;
type Filtro = "todos" | "por_servir" | "servidos";

/** Sem acentos e em minúsculas, para procurar «joao» e achar «João». */
function simples(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** A hora de agora em Luanda («08:05») está entre o início e o fim? */
function dentroDoHorario(inicio: string, fim: string): boolean {
  const agora = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Africa/Luanda" }).format(new Date());
  return agora >= inicio && agora <= fim;
}

/** Quantos estão incluídos neste quarto (0 se a reserva não inclui pequeno-almoço). */
const incluidos = (q: PaQuarto) => (q.incluido ? q.pessoas : 0);

const TIPO: Record<PaServido["tipo"], string> = { incluido: "Incluído", a_mais: "Pessoa a mais", sem_incluido: "Sem pequeno-almoço incluído" };

function Pontos({ total, feitos }: { total: number; feitos: number }) {
  if (total <= 0) return null;
  return (
    <span className="flex gap-1" aria-hidden>
      {Array.from({ length: Math.min(total, 8) }, (_, i) => (
        <span key={i} className={`size-2.5 rounded-full ${i < feitos ? "bg-success" : "border border-line bg-surface"}`} />
      ))}
    </span>
  );
}

function Cartao({ q, pendentes, onAbrir }: { q: PaQuarto; pendentes: number; onAbrir: () => void }) {
  const limite = incluidos(q);
  const feitos = q.servidos.length + pendentes;
  const completo = limite > 0 && feitos >= limite;
  const aMais = Math.max(0, feitos - limite);
  return (
    <li>
      <button type="button" onClick={onAbrir}
        className={`card flex h-full w-full flex-col gap-2 p-4 text-left transition hover:border-ink/30 ${completo ? "bg-success-soft" : ""}`}>
        <span className="flex items-start justify-between gap-2">
          <span className="font-display text-2xl font-extrabold leading-none">{q.quarto}</span>
          {completo && <Check size={20} aria-hidden className="text-success" />}
        </span>
        <span className="truncate text-sm text-muted">{q.hospede ?? "Hóspede"}</span>
        <span className="flex flex-wrap items-center gap-2">
          {limite > 0
            ? <span className="font-display text-[15px] font-bold">{Math.min(feitos, limite)} de {limite}</span>
            : <span className="pill bg-danger-soft text-danger">Sem pequeno-almoço</span>}
          <Pontos total={limite} feitos={feitos} />
        </span>
        <span className="flex flex-wrap gap-1.5">
          {aMais > 0 && <span className="pill bg-accent-soft text-accent-text">+{aMais} a mais</span>}
          {pendentes > 0 && <span className="pill">{pendentes} por enviar</span>}
          {q.ja_saiu ? <span className="pill">Já saiu</span> : q.sai_hoje && <span className="pill">Sai hoje</span>}
          {q.chegou_hoje && <span className="pill">Chegou hoje</span>}
        </span>
      </button>
    </li>
  );
}

function LinhaServido({ s, n, gerente, ligado, onDesfeito }: { s: PaServido; n: number; gerente: boolean; ligado: boolean; onDesfeito: (q: PaQuarto) => void }) {
  const [motivo, setMotivo] = useState<string | null>(null);
  const [aEnviar, setAEnviar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // O gerente explica porque desfaz o toque de outra pessoa, uma cobrança ou um toque com mais de 10 minutos.
  // (Vê-se ao tocar em «Desfazer»; se não pedir e a base exigir, a base diz «Indique o motivo» e o campo abre.)
  const pedeMotivo = (agora: number) => gerente && !(s.meu && !s.cobrado && agora - new Date(s.em).getTime() < 10 * 60 * 1000);
  const desfazer = async (m: string | null) => {
    setAEnviar(true);
    setErro(null);
    try {
      onDesfeito(await api.pequenoAlmocoDesfazer(s.id, m));
    } catch (e) {
      const t = mensagem(e);
      if (/motivo/i.test(t) && m === null) setMotivo("");
      else setErro(t);
      setAEnviar(false);
    }
  };
  const detalhe = [
    `${hora(s.feito_em ?? s.em)} · ${s.por}`,
    s.tipo !== "incluido" ? TIPO[s.tipo] : null,
    s.cobrado ? "na conta do quarto" : s.tipo !== "incluido" && s.autorizado ? "autorizado pelo gerente" : null,
    s.feito_em ? "sem internet" : null,
  ].filter(Boolean).join(" · ");
  return (
    <li className="py-3">
      <div className="flex items-center gap-3">
        <span className={`grid size-8 shrink-0 place-items-center rounded-full ${s.tipo === "incluido" ? "bg-success-soft text-success" : "bg-accent-soft text-accent-text"}`}>
          <Check size={16} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Pessoa {n}</span>
          <span className="block text-xs text-muted">{detalhe}</span>
        </span>
        {s.pode_desfazer && motivo === null && (
          <button type="button" className="btn btn-ghost btn-sm shrink-0" disabled={!ligado || aEnviar}
            title={ligado ? undefined : "Desfazer precisa de internet"}
            onClick={() => (pedeMotivo(Date.now()) ? setMotivo("") : void desfazer(null))}>
            Desfazer
          </button>
        )}
      </div>
      {motivo !== null && (
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void desfazer(motivo); }}>
          <label className="sr-only" htmlFor={`m-${s.id}`}>Motivo</label>
          <input id={`m-${s.id}`} className="field min-w-40 flex-1" placeholder="Motivo (ex.: quarto errado)" maxLength={300} value={motivo} autoFocus onChange={(e) => setMotivo(e.target.value)} />
          <button type="submit" className="btn btn-primary btn-sm" disabled={aEnviar || motivo.trim().length < 3}>Desfazer</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMotivo(null)}>Cancelar</button>
        </form>
      )}
      {erro && <p className="mt-2 text-sm font-medium text-danger" role="alert">{erro}</p>}
    </li>
  );
}

function FolhaQuarto({ q, lista, pendentes, ligado, onFechar, onMudou }: {
  q: PaQuarto; lista: Ligada; pendentes: number; ligado: boolean; onFechar: () => void; onMudou: (q: PaQuarto | null) => void;
}) {
  const [aEnviar, setAEnviar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [nota, setNota] = useState<string | null>(null);
  const limite = incluidos(q);
  const feitos = q.servidos.length + pendentes;
  const faltam = Math.max(0, limite - feitos);
  const podePicar = lista.no_horario || lista.gerente;

  const picar = async (quantos: number, extra: "servir" | "cobrar" | null) => {
    setAEnviar(true);
    setErro(null);
    setNota(null);
    try {
      const r = await picarPequenoAlmoco({ reserva: q.reserva_id, quarto: q.quarto, quantos, extra });
      if (r.guardado) setNota(`Sem internet: ${plural(quantos, "pessoa ficou picada", "pessoas ficaram picadas")} neste aparelho. Segue para o BOSS quando a ligação voltar.`);
      onMudou(r.quarto);
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setAEnviar(false);
    }
  };

  return (
    <Folha aberta titulo={`Quarto ${q.quarto}`} onFechar={onFechar}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          {q.hospede ?? "Hóspede"} · {plural(q.pessoas, "pessoa", "pessoas")}{q.criancas > 0 ? ` (${plural(q.criancas, "criança", "crianças")})` : ""}
          {q.ja_saiu ? " · já fez o check-out" : q.sai_hoje ? " · sai hoje" : ""}
        </p>
        {!q.incluido && (
          <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger">A reserva deste quarto não inclui pequeno-almoço.</p>
        )}

        {(q.servidos.length > 0 || pendentes > 0 || faltam > 0) && (
          <ul className="divide-y divide-divider">
            {q.servidos.map((s, i) => (
              <LinhaServido key={s.id} s={s} n={i + 1} gerente={lista.gerente} ligado={ligado} onDesfeito={(x) => onMudou(x)} />
            ))}
            {Array.from({ length: pendentes }, (_, i) => (
              <li key={`p${i}`} className="flex items-center gap-3 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-text"><CloudOff size={15} aria-hidden /></span>
                <span><span className="block text-[15px] font-semibold">Pessoa {q.servidos.length + i + 1}</span><span className="block text-xs text-muted">Picada neste aparelho, por enviar</span></span>
              </li>
            ))}
            {Array.from({ length: faltam }, (_, i) => (
              <li key={`f${i}`} className="flex items-center gap-3 py-3">
                <span className="size-8 shrink-0 rounded-full border-2 border-dashed border-line" aria-hidden />
                <span className="text-[15px] text-muted">Pessoa {feitos + i + 1} · por servir</span>
              </li>
            ))}
          </ul>
        )}

        {!podePicar && <p className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-text">Fora do horário do pequeno-almoço ({lista.inicio} – {lista.fim}). Só o gerente pica fora do horário.</p>}
        {erro && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{erro}</p>}
        {nota && <p className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-text" role="status">{nota}</p>}

        {podePicar && faltam > 0 && (
          <div className="flex flex-col gap-2">
            <button type="button" className="btn btn-primary w-full" disabled={aEnviar} onClick={() => void picar(1, null)}>Picar 1 pessoa</button>
            {faltam > 1 && <button type="button" className="btn btn-ghost w-full" disabled={aEnviar} onClick={() => void picar(faltam, null)}>Picar {faltam === 2 ? "as duas" : `as ${faltam}`} pessoas</button>}
          </div>
        )}

        {podePicar && faltam === 0 && (
          <div className="card space-y-2 p-4">
            <p className="font-display text-[15px] font-bold">{limite > 0 ? "Mais uma pessoa?" : "Servir este quarto?"}</p>
            {!ligado ? (
              <>
                <p className="text-sm text-muted">Sem internet não se cobra nem se autoriza. Se servir, fica marcado «a mais» para o gerente ver quando a ligação voltar.</p>
                <button type="button" className="btn btn-ghost w-full" disabled={aEnviar} onClick={() => void picar(1, null)}>Picar a mais</button>
              </>
            ) : lista.cobrar ? (
              <>
                {!q.ja_saiu && (
                  <button type="button" className="btn btn-primary w-full" disabled={aEnviar} onClick={() => void picar(1, "cobrar")}>
                    Cobrar na conta do quarto{lista.preco != null ? ` (${kz(lista.preco)})` : ""}
                  </button>
                )}
                {lista.gerente
                  ? <button type="button" className="btn btn-ghost w-full" disabled={aEnviar} onClick={() => void picar(1, "servir")}>Servir sem cobrar (autorizado por si)</button>
                  : <p className="text-sm text-muted">Para servir sem cobrar, chame o gerente do restaurante.</p>}
                {q.ja_saiu && <p className="text-sm text-muted">O hóspede já fez o check-out: não se cobra na conta do quarto.</p>}
              </>
            ) : (
              <>
                <p className="text-sm text-muted">Fica registado como {limite > 0 ? "pessoa a mais" : "sem pequeno-almoço incluído"}, com o seu nome, no relatório do hotel.</p>
                <button type="button" className="btn btn-ghost w-full" disabled={aEnviar} onClick={() => void picar(1, "servir")}>Servir mesmo assim</button>
              </>
            )}
          </div>
        )}
      </div>
    </Folha>
  );
}

export function PequenoAlmoco({ eu }: { eu: Eu }) {
  const ligado = useLigacao();
  const fila = useFila();
  const [listaBase, setLista] = useState<Lista | null>(null);
  const [copiaEm, setCopiaEm] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [procura, setProcura] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [aberto, setAberto] = useState<string | null>(null);

  const carregar = useCallback(() => {
    comCopia(CHAVES.pequenoAlmoco, () => api.pequenoAlmoco())
      .then((r) => { setLista(r.dados); setCopiaEm(r.copiaEm); setErro(null); })
      .catch((e) => setErro(mensagem(e)));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 0);
    return () => clearTimeout(t);
  }, [carregar]);
  useAoVivo(eu.company_id, carregar);
  // Quando os toques feitos sem internet chegam ao BOSS, a lista volta a ler-se.
  const porEnviarAgora = fila.filter((a) => a.tipo === "pa_picar" && (a.estado === "por_enviar" || a.estado === "a_enviar"));
  const nPorEnviar = porEnviarAgora.length;
  useEffect(() => {
    if (ligado && nPorEnviar === 0) {
      const t = setTimeout(carregar, 0);
      return () => clearTimeout(t);
    }
  }, [ligado, nPorEnviar, carregar]);

  const pendentes = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of porEnviarAgora) {
      const x = a.args as ArgsPaPicar;
      m.set(x.reserva, (m.get(x.reserva) ?? 0) + x.quantos);
    }
    return m;
  }, [porEnviarAgora]);

  const quartos = useMemo(() => (listaBase?.ligado ? listaBase.quartos : []), [listaBase]);
  const esperados = quartos.reduce((s, q) => s + incluidos(q), 0);
  const servidos = quartos.reduce((s, q) => s + Math.min(incluidos(q), q.servidos.length + (pendentes.get(q.reserva_id) ?? 0)), 0);
  const aMais = quartos.reduce((s, q) => s + Math.max(0, q.servidos.length + (pendentes.get(q.reserva_id) ?? 0) - incluidos(q)), 0);
  const quartosPorServir = quartos.filter((q) => incluidos(q) > 0 && q.servidos.length + (pendentes.get(q.reserva_id) ?? 0) === 0).length;

  const visiveis = useMemo(() => {
    const t = simples(procura.trim());
    return quartos.filter((q) => {
      const feitos = q.servidos.length + (pendentes.get(q.reserva_id) ?? 0);
      if (filtro === "por_servir" && !(incluidos(q) > feitos)) return false;
      if (filtro === "servidos" && feitos === 0) return false;
      return !t || simples(q.quarto).includes(t) || simples(q.hospede ?? "").includes(t);
    });
  }, [quartos, procura, filtro, pendentes]);

  const mudou = (q: PaQuarto | null) => {
    if (q) setLista((l) => (l?.ligado ? { ...l, quartos: l.quartos.map((x) => (x.reserva_id === q.reserva_id ? { ...x, ...q } : x)) } : l));
    else carregar();
  };

  // Sem internet, a lista guardada pode ser de antes do início: o horário vê-se pela hora deste aparelho.
  const lista = copiaEm && listaBase?.ligado ? { ...listaBase, no_horario: dentroDoHorario(listaBase.inicio, listaBase.fim) } : listaBase;
  if (!lista) return erro ? <Aviso titulo="Não foi possível carregar" texto={erro}><button type="button" className="btn btn-primary" onClick={carregar}>Tentar de novo</button></Aviso> : <Carregar />;
  if (!lista.ligado) {
    return <Aviso titulo="Pequeno-almoço desligado" texto="O pequeno-almoço dos hóspedes não está ligado para este restaurante. Liga-se no BOSS Hotel, em Gestão › Pequeno-almoço." />;
  }
  const quarto = aberto ? quartos.find((q) => q.reserva_id === aberto) ?? null : null;

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="h-title">Pequeno-almoço</h1>
        <p className="mt-1 text-sm text-muted">
          Hóspedes do {lista.hotel} que dormiram cá esta noite · {lista.inicio} – {lista.fim}. Toque no quarto para picar quem já tomou.
        </p>
      </div>
      {copiaEm && (
        <p className="flex items-start gap-2 rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-text" role="status">
          <CloudOff size={16} aria-hidden className="mt-0.5 shrink-0" />
          Sem internet: lista das {hora(new Date(copiaEm).toISOString())}. Os toques ficam neste aparelho e seguem quando a ligação voltar.
        </p>
      )}
      {!lista.no_horario && (
        <p className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-text">
          Fora do horário do pequeno-almoço.{lista.gerente ? " Como gerente, pode picar na mesma." : " Só o gerente pica fora do horário."}
        </p>
      )}
      {erro && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{erro}</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="card p-4"><p className="text-xs font-bold tracking-wider text-muted uppercase">Pessoas servidas</p><p className="mt-1 font-display text-2xl font-extrabold">{servidos} <span className="text-base font-bold text-muted">de {esperados}</span></p></div>
        <div className="card p-4"><p className="text-xs font-bold tracking-wider text-muted uppercase">Quartos por servir</p><p className="mt-1 font-display text-2xl font-extrabold">{quartosPorServir}</p></div>
        <div className="card col-span-2 p-4 sm:col-span-1"><p className="text-xs font-bold tracking-wider text-muted uppercase">A mais</p><p className={`mt-1 font-display text-2xl font-extrabold ${aMais > 0 ? "text-accent-text" : ""}`}>{aMais}</p></div>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="relative min-w-52 flex-1">
          <label className="sr-only" htmlFor="pa-procura">Procurar</label>
          <Search size={18} aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
          <input id="pa-procura" className="field pl-10" type="search" inputMode="search" placeholder="Número do quarto ou apelido" value={procura} onChange={(e) => setProcura(e.target.value)} />
        </div>
        <div className="flex gap-1.5" role="tablist" aria-label="Mostrar">
          {([["todos", "Todos"], ["por_servir", "Por servir"], ["servidos", "Servidos"]] as const).map(([k, nome]) => (
            <button key={k} type="button" role="tab" aria-selected={filtro === k} className={`tab ${filtro === k ? "tab-on" : ""}`} onClick={() => setFiltro(k)}>{nome}</button>
          ))}
        </div>
      </div>

      {quartos.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 p-8 text-center text-[15px] text-muted">
          <Coffee size={28} aria-hidden />
          Nenhum hóspede dormiu cá esta noite.
        </div>
      ) : visiveis.length === 0 ? (
        <div className="card p-6 text-center text-[15px] text-muted">{filtro === "por_servir" && !procura.trim() ? "Todos os quartos já foram servidos." : "Nenhum quarto corresponde à procura."}</div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {visiveis.map((q) => <Cartao key={q.reserva_id} q={q} pendentes={pendentes.get(q.reserva_id) ?? 0} onAbrir={() => setAberto(q.reserva_id)} />)}
        </ul>
      )}
      <p className="text-xs text-muted">Só aparece o apelido do hóspede. Quem chegou hoje não conta, a menos que o hotel o tenha ligado. Desfazer: até 10 minutos por quem picou; depois, só o gerente.</p>

      {quarto && (
        <FolhaQuarto key={quarto.reserva_id} q={quarto} lista={lista} pendentes={pendentes.get(quarto.reserva_id) ?? 0} ligado={ligado}
          onFechar={() => setAberto(null)} onMudou={mudou} />
      )}
    </div>
  );
}

export function PaginaPequenoAlmoco() {
  return (
    <Moldura papeis={["gerente", "empregado"]}>
      {(eu) => <PequenoAlmoco eu={eu} />}
    </Moldura>
  );
}
