"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, ChefHat, CupSoda, Wallet } from "lucide-react";
import { api, mensagem } from "@/lib/api";
import { useAgora } from "@/lib/aoVivo";
import { ondeDaChamada, passouATodos, useChamadas } from "@/lib/chamadas";
import { ha } from "@/lib/formato";
import { tocar } from "@/lib/som";
import type { ChamadaEquipa, Eu } from "@/lib/tipos";

type Visto = { tocado: string; todos: boolean };

/** «agora» ou «há 3 min». */
export function haquanto(iso: string, agora: number): string {
  const t = ha(iso, agora);
  return t === "agora" ? "agora" : `há ${t}`;
}

/** Para quem é, em palavras: «Para si», «Para a Maria», «Para toda a sala». */
function paraQuem(c: ChamadaEquipa, agora: number): string {
  if (c.para_mim) return "Para si";
  if (c.para_todos) return "Para toda a sala";
  if (passouATodos(c, agora)) return `Para ${c.para_nome ?? "um colega"} · ninguém respondeu`;
  return `Para ${c.para_nome ?? "um colega"}`;
}

/**
 * Na sala (empregado de mesa e gerente), em todos os ecrãs: a cozinha, o bar ou a caixa estão a chamar. Toca alto
 * para quem abriu a mesa ou o balcão (ou para toda a sala, se não houver essa pessoa, ou se ninguém responder num
 * minuto). Devolve a lista a mostrar na faixa da sala (a mesma das mesas que chamaram, em SomDosAvisos) e o «Vou já».
 */
export function useChamadasDaSala(eu: Eu) {
  const { dados, carregar } = useChamadas(eu.company_id);
  const agora = useAgora();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const vistos = useRef<Map<string, Visto> | null>(null);

  // Toca o que é novo para esta pessoa. Na primeira leitura não toca nada (só regista o que já lá estava).
  useEffect(() => {
    if (!dados) return;
    const ms = Date.now();
    const antes = vistos.current;
    const novo = new Map<string, Visto>();
    let toca = false;
    for (const c of dados.chamadas) {
      const todos = passouATodos(c, ms);
      novo.set(c.id, { tocado: c.tocado_em, todos });
      if (!antes || c.vou) continue;
      const a = antes.get(c.id);
      const paraMim = c.para_mim || c.para_todos;
      if (paraMim && (!a || a.tocado !== c.tocado_em)) toca = true;
      if (!paraMim && todos && (!a || !a.todos || a.tocado !== c.tocado_em)) toca = true;
    }
    vistos.current = novo;
    if (toca) tocar("equipa");
  }, [dados]);

  async function vou(c: ChamadaEquipa) {
    setOcupado(c.id);
    setErro(null);
    try {
      await api.chamadaVou(c.id);
      await carregar();
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(null);
    }
  }

  // Para outra pessoa: só aparece depois de passar a toda a sala ou de alguém responder.
  const lista = (dados?.chamadas ?? [])
    .filter((c) => c.para_mim || c.para_todos || c.vou || passouATodos(c, agora))
    .sort((a, b) => Number(!!a.vou) - Number(!!b.vou) || Number(b.para_mim) - Number(a.para_mim) || a.chamado_em.localeCompare(b.chamado_em));
  return { lista, vou, ocupado, erro, agora };
}

const ICONE = { cozinha: ChefHat, bar: CupSoda, caixa: Wallet } as const;

/** As chamadas da equipa como linhas da faixa escura da sala (com «Mesa 4 · Chamou o empregado · Abrir»). */
export function ItensDaEquipa({ estado }: { estado: ReturnType<typeof useChamadasDaSala> }) {
  const { lista, vou, ocupado, erro, agora } = estado;
  return (
    <>
      {lista.map((c) => {
        const onde = ondeDaChamada(c);
        const Icone = c.vou ? Check : ICONE[c.origem];
        const texto = (
          <>
            {/* Primeiro quem chama e onde ir (a mesa), que no telemóvel não pode ficar cortado; depois o porquê. */}
            <span className="block text-base leading-tight font-bold">{c.origem_nome} chama{onde ? ` · ${onde}` : ""}</span>
            <span className="block text-sm leading-tight">
              {c.motivo ? `${c.motivo} · ` : ""}
              <span className="opacity-75">
                {c.vou ? (c.vou.eu ? "Vai você" : `${c.vou.nome} vai já`) : `${paraQuem(c, agora)} · ${c.por} chamou ${haquanto(c.chamado_em, agora)}`}
              </span>
            </span>
          </>
        );
        return (
          <li key={c.id} className={`flex items-center gap-3 py-2 ${c.vou ? "opacity-70" : ""}`}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white ${c.vou ? "bg-success" : "bg-accent"}`} aria-hidden>
              <Icone size={16} />
            </span>
            {c.pedido ? (
              <Link href={`/mesa?p=${c.pedido.id}`} className="min-w-0 flex-1" onClick={() => { if (!c.vou) void vou(c); }}>
                {texto}
              </Link>
            ) : (
              <span className="min-w-0 flex-1">{texto}</span>
            )}
            {!c.vou && (
              <button type="button" className="btn btn-primary btn-sm shrink-0" disabled={ocupado === c.id} onClick={() => vou(c)}>
                {ocupado === c.id ? "A avisar…" : "Vou já"}
              </button>
            )}
          </li>
        );
      })}
      {erro && <li className="py-2 text-sm font-medium" role="alert">{erro}</li>}
    </>
  );
}
