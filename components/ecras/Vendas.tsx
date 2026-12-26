"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { api, mensagem } from "@/lib/api";
import { useAoVivo } from "@/lib/aoVivo";
import { FORMA, hora, kz, nomeDoPedido } from "@/lib/formato";
import type { ContaDeHoje, Eu } from "@/lib/tipos";
import { BotaoTalao } from "@/components/BotaoTalao";
import { Aviso, Carregar, Moldura } from "@/components/Moldura";

/** Sem acentos e em minúsculas, para procurar «joao» e achar «João». */
function simples(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function formas(c: ContaDeHoje): string {
  if (c.formas.length === 0) return "";
  if (c.formas.length === 1) return FORMA[c.formas[0].forma] ?? c.formas[0].forma;
  return c.formas.map((f) => `${FORMA[f.forma] ?? f.forma} ${kz(f.valor)}`).join(" + ");
}

type Filtro = "todas" | "por_imprimir";

function Linha({ c, largura, onImpresso }: { c: ContaDeHoje; largura: 58 | 80; onImpresso: () => void }) {
  const detalhe = [c.numero, c.cliente ? `${c.cliente}${c.nif ? ` · NIF ${c.nif}` : ""}` : null, formas(c)].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <Link href={`/mesa?p=${c.pedido_id}`} className="min-w-0 basis-full sm:basis-auto sm:flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className={`font-display text-[15px] font-bold ${c.anulada ? "text-muted line-through" : ""}`}>{nomeDoPedido(c.pedido)}</span>
          <span className="text-xs text-muted">{hora(c.criado_em)}</span>
        </span>
        {detalhe && <span className="block text-xs text-muted sm:truncate">{detalhe}</span>}
        <span className="mt-1 flex flex-wrap gap-1.5">
          {c.anulada && <span className="pill bg-danger-soft text-danger">Anulada</span>}
          {!c.anulada && c.agt_estado === "rejected" && <span className="pill bg-danger-soft text-danger">Recusada pela AGT</span>}
          {!c.anulada && (c.impressoes > 0
            ? <span className="pill">{c.impressoes === 1 ? "Talão impresso" : `Talão impresso ${c.impressoes} vezes`}</span>
            : <span className="pill bg-accent-soft text-accent-text">Talão por imprimir</span>)}
        </span>
      </Link>
      <span className="ml-auto flex shrink-0 items-center gap-3">
        <span className={`font-display text-[15px] font-extrabold ${c.anulada ? "text-muted line-through" : ""}`}>{kz(c.total)}</span>
        {!c.anulada && <span><BotaoTalao factura={c.id} largura={largura} className="btn btn-ghost btn-sm" texto="Talão" onImpresso={onImpresso} /></span>}
      </span>
    </li>
  );
}

export function Vendas({ eu }: { eu: Eu }) {
  const [dados, setDados] = useState<{ dia: string; contas: ContaDeHoje[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [procura, setProcura] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const largura = eu.restaurante?.largura_talao ?? 80;

  const carregar = useCallback(() => {
    api.contasDeHoje().then((d) => { setDados(d); setErro(null); }).catch((err) => setErro(mensagem(err)));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 0);
    return () => clearTimeout(t);
  }, [carregar]);
  // Uma conta fechada num tablet aparece aqui logo (muda o pedido), e de 20 em 20 segundos por segurança.
  useAoVivo(eu.company_id, carregar);

  const contas = useMemo(() => dados?.contas ?? [], [dados]);
  const validas = contas.filter((c) => !c.anulada);
  const total = validas.reduce((s, c) => s + Number(c.total || 0), 0);
  const porImprimir = validas.filter((c) => c.impressoes === 0).length;
  const visiveis = useMemo(() => {
    const q = simples(procura.trim());
    return contas.filter((c) => {
      if (filtro === "por_imprimir" && (c.anulada || c.impressoes > 0)) return false;
      if (!q) return true;
      return [nomeDoPedido(c.pedido), c.numero ?? "", c.cliente ?? "", c.nif ?? ""].some((t) => simples(t).includes(q));
    });
  }, [contas, procura, filtro]);

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="h-title">Vendas de hoje</h1>
        <p className="mt-1 text-sm text-muted">
          Todas as contas fechadas hoje{eu.casa ? ` em ${eu.casa.nome}` : ""}, por toda a equipa, em qualquer aparelho. Toque em «Talão» para o imprimir na impressora deste aparelho.
        </p>
      </div>
      {erro && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{erro}</p>}
      {!dados ? (!erro && <Carregar />) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="card p-4"><p className="text-xs font-bold tracking-wider text-muted uppercase">Total vendido</p><p className="mt-1 font-display text-xl font-extrabold sm:text-2xl">{kz(total)}</p></div>
            <div className="card p-4"><p className="text-xs font-bold tracking-wider text-muted uppercase">Contas fechadas</p><p className="mt-1 font-display text-2xl font-extrabold">{validas.length}</p></div>
            <div className="card col-span-2 p-4 sm:col-span-1"><p className="text-xs font-bold tracking-wider text-muted uppercase">Talões por imprimir</p><p className={`mt-1 font-display text-2xl font-extrabold ${porImprimir > 0 ? "text-accent-text" : ""}`}>{porImprimir}</p></div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="relative min-w-52 flex-1">
              <label className="sr-only" htmlFor="v-procura">Procurar</label>
              <Search size={18} aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
              <input id="v-procura" className="field pl-10" type="search" placeholder="Mesa, número da factura ou cliente" value={procura} onChange={(e) => setProcura(e.target.value)} />
            </div>
            <div className="flex gap-1.5" role="tablist" aria-label="Mostrar">
              <button type="button" role="tab" aria-selected={filtro === "todas"} className={`tab ${filtro === "todas" ? "tab-on" : ""}`} onClick={() => setFiltro("todas")}>Todas</button>
              <button type="button" role="tab" aria-selected={filtro === "por_imprimir"} className={`tab ${filtro === "por_imprimir" ? "tab-on" : ""}`} onClick={() => setFiltro("por_imprimir")}>Por imprimir{porImprimir > 0 ? ` (${porImprimir})` : ""}</button>
            </div>
          </div>
          {contas.length === 0 ? (
            <div className="card p-6 text-center text-[15px] text-muted">Ainda não se fechou nenhuma conta hoje.</div>
          ) : visiveis.length === 0 ? (
            <div className="card p-6 text-center text-[15px] text-muted">{filtro === "por_imprimir" && !procura.trim() ? "Todos os talões de hoje já foram impressos." : "Nenhuma conta corresponde à procura."}</div>
          ) : (
            <ul className="card divide-y divide-divider px-4">
              {visiveis.map((c) => <Linha key={c.id} c={c} largura={largura} onImpresso={carregar} />)}
            </ul>
          )}
          <p className="text-xs text-muted">As contas postas na conta do quarto não aparecem aqui: factura-as o hotel.{eu.papel === "gerente" ? " O fecho do dia completo está em Gestão › Fecho do dia." : ""}</p>
        </>
      )}
    </div>
  );
}

export function PaginaVendas() {
  return (
    <Moldura papeis={["gerente", "empregado"]}>
      {(eu) => eu.papel === "gerente" || eu.caixa
        ? <Vendas eu={eu} />
        : <Aviso titulo="Só para a caixa" texto="As vendas de hoje vêem-se na caixa principal. Peça ao gerente o papel «Caixa» em Gestão › Equipa, ou peça a quem está na caixa para imprimir o talão." />}
    </Moldura>
  );
}
