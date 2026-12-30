"use client";
import { useCallback, useEffect, useState } from "react";
import { api, mensagem } from "@/lib/api";
import { hora, kz } from "@/lib/formato";
import type { Caixa as CaixaT, EstadoCaixa, Eu } from "@/lib/tipos";
import { Carregar, Moldura } from "@/components/Moldura";
import { BotaoFechoCaixa } from "@/components/BotaoFechoCaixa";

function Erro({ texto }: { texto: string | null }) {
  return texto ? <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{texto}</p> : null;
}

/** Valor escrito pela pessoa («20 000», «1500,50») em número; nulo se não for um valor. */
export function valor(texto: string): number | null {
  const limpo = texto.replace(/\s/g, "").replace(/\./g, "").replace(",", ".");
  if (!limpo || !/^\d+(\.\d{1,2})?$/.test(limpo)) return null;
  return Number(limpo);
}

/** «hoje às 08h00», «29/11 às 23h10». */
export function quando(iso: string | null | undefined): string {
  if (!iso) return "";
  const dia = (d: Date) => new Intl.DateTimeFormat("pt-AO", { day: "2-digit", month: "2-digit", timeZone: "Africa/Luanda" }).format(d);
  const d = new Date(iso);
  return `${dia(d) === dia(new Date()) ? "hoje" : dia(d)} às ${hora(iso)}`;
}

/** A diferença entre o contado e o esperado, em palavras e com a cor certa. */
export function Diferenca({ valor: v, grande = false }: { valor: number; grande?: boolean }) {
  const texto = v === 0 ? "Certo" : v < 0 ? `Falta ${kz(-v)}` : `Sobra ${kz(v)}`;
  const cor = v === 0 ? "text-success" : v < 0 ? "text-danger" : "text-accent-text";
  return <span className={`font-display font-extrabold ${grande ? "text-2xl" : "text-[15px]"} ${cor}`}>{texto}</span>;
}

function Linha({ nome, valor: v, forte = false }: { nome: string; valor: string; forte?: boolean }) {
  return (
    <li className={`flex justify-between gap-3 py-3 text-[15px] ${forte ? "font-semibold" : ""}`}>
      <span className={forte ? "" : "text-muted"}>{nome}</span>
      <span className="font-semibold">{v}</span>
    </li>
  );
}

/** O resultado de um fecho: esperado, contado e diferença. */
export function ResumoFecho({ c }: { c: CaixaT }) {
  return (
    <ul className="divide-y divide-divider">
      <Linha nome="Fundo" valor={kz(c.fundo)} />
      <Linha nome="Recebido em numerário" valor={kz(c.numerario)} />
      <Linha nome="Saídas da gaveta" valor={c.saidas_total ? `− ${kz(c.saidas_total)}` : kz(0)} />
      <Linha nome="Esperado na gaveta" valor={kz(c.esperado)} forte />
      <Linha nome="Contado" valor={kz(c.contado)} forte />
    </ul>
  );
}

function Abrir({ ultima, onFeito }: { ultima: CaixaT | null; onFeito: (e: EstadoCaixa) => void }) {
  const [fundo, setFundo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const v = valor(fundo);
  // A base só envia a diferença a quem gere. Sem ela não se diz «Certo» nem se mostra a nota do fecho, que a pode revelar.
  const diferenca = ultima?.diferenca ?? null;
  return (
    <div className="space-y-4">
      <section className="card p-5">
        <h2 className="font-display text-lg font-bold">A caixa está fechada</h2>
        <p className="mt-1 text-sm text-muted">Antes do serviço, conte o dinheiro para trocos que fica na gaveta e escreva-o aqui. Se começa sem dinheiro, escreva 0.</p>
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (v === null) return setErro("Escreva o fundo de caixa em kwanzas (0 se começa sem dinheiro).");
            setOcupado(true);
            setErro(null);
            api.caixaAbrir(v).then(onFeito).catch((err) => setErro(mensagem(err))).finally(() => setOcupado(false));
          }}
        >
          <div className="w-44">
            <label className="field-label" htmlFor="c-fundo">Fundo de caixa (Kz)</label>
            <input id="c-fundo" className="field" inputMode="decimal" autoComplete="off" placeholder="20 000" value={fundo} onChange={(e) => setFundo(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={ocupado || !fundo.trim()}>Abrir a caixa</button>
        </form>
        <div className="mt-3"><Erro texto={erro} /></div>
      </section>
      {ultima && (
        <section className="card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-base font-bold">Último fecho</h2>
            {diferenca !== null && <Diferenca valor={diferenca} />}
          </div>
          <p className="mt-1 text-sm text-muted">{quando(ultima.fechada_em)}{ultima.fechada_por ? `, por ${ultima.fechada_por}` : ""}.{diferenca !== null && ultima.nota ? ` «${ultima.nota}»` : ""}</p>
        </section>
      )}
    </div>
  );
}

function Aberta({ estado, onMudou, onFechada }: { estado: EstadoCaixa; onMudou: (e: EstadoCaixa) => void; onFechada: (c: CaixaT) => void }) {
  const c = estado.aberta as CaixaT;
  const [saida, setSaida] = useState({ valor: "", motivo: "" });
  const [contado, setContado] = useState("");
  const [nota, setNota] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [erroFecho, setErroFecho] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const vSaida = valor(saida.valor);
  const vContado = valor(contado);

  return (
    <div className="space-y-4">
      <section className="card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-bold">Caixa aberta</h2>
          <span className="pill">Desde {quando(c.aberta_em)}</span>
        </div>
        <p className="mt-1 text-sm text-muted">Aberta{c.aberta_por ? ` por ${c.aberta_por}` : ""} com {kz(c.fundo)} de fundo.</p>
        {estado.gere && c.esperado !== undefined && (
          <ul className="mt-3 divide-y divide-divider border-t border-divider">
            <Linha nome="Recebido em numerário" valor={kz(c.numerario)} />
            <Linha nome="Saídas da gaveta" valor={c.saidas_total ? `− ${kz(c.saidas_total)}` : kz(0)} />
            <Linha nome="Esperado na gaveta agora" valor={kz(c.esperado)} forte />
          </ul>
        )}
        {estado.gere && <p className="mt-2 text-xs text-muted">Só quem gere vê o esperado. Quem fecha conta o dinheiro sem o ver.</p>}
      </section>

      <section className="card p-5">
        <h2 className="font-display text-base font-bold">Saídas da gaveta</h2>
        <p className="mt-1 text-sm text-muted">Dinheiro tirado da gaveta durante o serviço: gelo, pão, um fornecedor.</p>
        {c.saidas.length > 0 && (
          <ul className="mt-3 divide-y divide-divider border-t border-divider">
            {c.saidas.map((s) => (
              <li key={s.id} className="flex justify-between gap-3 py-2.5 text-[15px]">
                <span className="min-w-0"><span className="block truncate">{s.motivo}</span><span className="block text-xs text-muted">{hora(s.quando)}{s.por ? ` · ${s.por}` : ""}</span></span>
                <span className="shrink-0 font-semibold">{kz(s.valor)}</span>
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (vSaida === null || vSaida <= 0) return setErro("Escreva o valor que saiu da gaveta.");
            if (!saida.motivo.trim()) return setErro("Diga para que foi o dinheiro.");
            setOcupado(true);
            setErro(null);
            api.caixaSaida(vSaida, saida.motivo)
              .then((e2) => { onMudou(e2); setSaida({ valor: "", motivo: "" }); })
              .catch((err) => setErro(mensagem(err)))
              .finally(() => setOcupado(false));
          }}
        >
          <div className="w-32">
            <label className="field-label" htmlFor="c-saida">Valor (Kz)</label>
            <input id="c-saida" className="field" inputMode="decimal" autoComplete="off" value={saida.valor} onChange={(e) => setSaida({ ...saida, valor: e.target.value })} />
          </div>
          <div className="min-w-44 flex-1">
            <label className="field-label" htmlFor="c-motivo">Para quê</label>
            <input id="c-motivo" className="field" maxLength={200} placeholder="Gelo e carvão" value={saida.motivo} onChange={(e) => setSaida({ ...saida, motivo: e.target.value })} />
          </div>
          <button type="submit" className="btn btn-ghost" disabled={ocupado || !saida.valor.trim() || !saida.motivo.trim()}>Registar saída</button>
        </form>
        <div className="mt-3"><Erro texto={erro} /></div>
      </section>

      <section className="card p-5">
        <h2 className="font-display text-base font-bold">Fechar a caixa</h2>
        <p className="mt-1 text-sm text-muted">No fim do serviço, conte todo o dinheiro da gaveta (com o fundo) e escreva o total. O valor esperado e a diferença aparecem depois de fechar.</p>
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (vContado === null) return setErroFecho("Escreva quanto dinheiro contou na gaveta.");
            if (!confirmar) return setConfirmar(true);
            setOcupado(true);
            setErroFecho(null);
            api.caixaFechar(vContado, nota).then(onFechada).catch((err) => { setErroFecho(mensagem(err)); setConfirmar(false); }).finally(() => setOcupado(false));
          }}
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-44">
              <label className="field-label" htmlFor="c-contado">Dinheiro contado (Kz)</label>
              <input id="c-contado" className="field" inputMode="decimal" autoComplete="off" value={contado} onChange={(e) => { setContado(e.target.value); setConfirmar(false); }} />
            </div>
            <div className="min-w-44 flex-1">
              <label className="field-label" htmlFor="c-nota">Nota <span className="font-normal text-muted">(opcional)</span></label>
              <input id="c-nota" className="field" maxLength={500} placeholder="Faltou troco numa mesa" value={nota} onChange={(e) => setNota(e.target.value)} />
            </div>
          </div>
          {confirmar && vContado !== null && (
            <p className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium" role="status">
              Contou {kz(vContado)} na gaveta? Depois de fechar, a contagem não se muda.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={`btn ${confirmar ? "btn-strong" : "btn-primary"}`} disabled={ocupado || !contado.trim()}>
              {confirmar ? "Sim, fechar a caixa" : "Fechar a caixa"}
            </button>
            {confirmar && <button type="button" className="btn btn-ghost" disabled={ocupado} onClick={() => setConfirmar(false)}>Corrigir</button>}
          </div>
          <Erro texto={erroFecho} />
        </form>
      </section>
    </div>
  );
}

function Fechada({ c, largura, onContinuar }: { c: CaixaT; largura: 58 | 80; onContinuar: () => void }) {
  return (
    <section className="card p-5">
      <p className="text-xs font-bold tracking-wider text-muted uppercase">Caixa fechada</p>
      <div className="mt-1"><Diferenca valor={c.diferenca ?? 0} grande /></div>
      <p className="mt-1 text-sm text-muted">{quando(c.fechada_em)}{c.fechada_por ? `, por ${c.fechada_por}` : ""}.{c.nota ? ` «${c.nota}»` : ""}</p>
      <div className="mt-3 border-t border-divider"><ResumoFecho c={c} /></div>
      <p className="mt-3 text-sm text-muted">O resumo traz a abertura e o fecho, o total vendido, os pedidos, as formas de pagamento, a gaveta, as anulações e as contas por pagar.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <BotaoFechoCaixa caixa={c.id} largura={largura} logo />
        <button type="button" className="btn btn-ghost" onClick={onContinuar}>Concluído</button>
      </div>
    </section>
  );
}

export function Caixa({ eu }: { eu: Eu }) {
  const [estado, setEstado] = useState<EstadoCaixa | null>(null);
  const [fecho, setFecho] = useState<CaixaT | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(() => {
    api.caixa().then((e) => { setEstado(e); setErro(null); }).catch((err) => setErro(mensagem(err)));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 0);
    return () => clearTimeout(t);
  }, [carregar]);

  return (
    <div className="max-w-xl space-y-4">
      <div>
        <h1 className="h-title">Caixa</h1>
        <p className="mt-1 text-sm text-muted">O dinheiro da gaveta{eu.casa ? ` de ${eu.casa.nome}` : ""}: abre-se com o fundo, regista-se o que sai e conta-se no fim. As vendas em Multicaixa e transferência não entram aqui.</p>
      </div>
      {estado && !estado.gere && !estado.pode_caixa && (estado.quem_pode?.length ?? 0) > 0 && (
        <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted" role="status">
          A caixa principal está com {estado.quem_pode!.join(", ")}. É lá que se imprime o talão de uma mesa fechada num aparelho sem impressora.
        </p>
      )}
      {fecho ? (
        <Fechada c={fecho} largura={eu.restaurante?.largura_talao ?? 80} onContinuar={() => { setFecho(null); carregar(); }} />
      ) : !estado ? (
        erro ? <Erro texto={erro} /> : <Carregar />
      ) : estado.aberta ? (
        <Aberta estado={estado} onMudou={setEstado} onFechada={setFecho} />
      ) : (
        <Abrir ultima={estado.ultima} onFeito={setEstado} />
      )}
    </div>
  );
}

export function PaginaCaixa() {
  return <Moldura papeis={["gerente", "empregado"]}>{(eu) => <Caixa eu={eu} />}</Moldura>;
}
