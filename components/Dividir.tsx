"use client";
import { Minus, Plus } from "lucide-react";
import { FORMA, kz } from "@/lib/formato";
import { MAX_PARTES, MIN_PARTES, escreverValor, type Parte, type Reparticao } from "@/lib/partes";
import type { Forma } from "@/lib/tipos";

const FORMAS = Object.keys(FORMA) as Forma[];
export const parteNova = (): Parte => ({ valor: null, forma: null });

/** Divisão do pagamento: quantas pessoas pagam, quanto paga cada uma e como. */
export function Dividir({ partes, contas, onMudar }: { partes: Parte[]; contas: Reparticao; onMudar: (p: Parte[]) => void }) {
  const mudar = (i: number, parte: Partial<Parte>) => onMudar(partes.map((p, j) => (j === i ? { ...p, ...parte } : p)));
  const aMao = partes.some((p) => p.valor !== null && p.valor.trim() !== "");
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold" id="quantas">Quantas pessoas pagam</span>
        <div className="flex items-center gap-2" role="group" aria-labelledby="quantas">
          <button type="button" className="btn btn-ghost btn-sm px-2.5" aria-label="Menos uma pessoa" disabled={partes.length <= MIN_PARTES} onClick={() => onMudar(partes.slice(0, -1))}><Minus size={16} aria-hidden /></button>
          <span className="w-8 text-center font-display text-lg font-bold" aria-live="polite">{partes.length}</span>
          <button type="button" className="btn btn-ghost btn-sm px-2.5" aria-label="Mais uma pessoa" disabled={partes.length >= MAX_PARTES} onClick={() => onMudar([...partes, parteNova()])}><Plus size={16} aria-hidden /></button>
        </div>
      </div>
      <ul className="space-y-2">
        {partes.map((parte, i) => {
          const valor = contas.valores[i];
          return (
            <li key={i} className="card p-3.5">
              <div className="flex items-center justify-between gap-3">
                <label className="text-sm font-semibold" htmlFor={`parte-${i}`}>Pessoa {i + 1}</label>
                <div className="flex items-center gap-2">
                  <input
                    id={`parte-${i}`}
                    className="field min-h-10 w-32 py-1.5 text-right"
                    inputMode="decimal"
                    autoComplete="off"
                    value={parte.valor !== null ? parte.valor : valor != null ? escreverValor(valor) : ""}
                    onChange={(e) => mudar(i, { valor: e.target.value })}
                    onBlur={() => parte.valor !== null && parte.valor.trim() === "" && mudar(i, { valor: null })}
                  />
                  <span className="text-sm text-muted">Kz</span>
                </div>
              </div>
              <fieldset className="mt-2.5">
                <legend className="sr-only">Como paga a pessoa {i + 1}</legend>
                <div className="grid grid-cols-3 gap-2">
                  {FORMAS.map((f) => (
                    <label key={f} className={`flex min-h-10 cursor-pointer items-center justify-center rounded-lg border px-1 text-center text-[13px] font-semibold ${parte.forma === f ? "border-strong bg-strong text-on-strong" : "border-line bg-surface"}`}>
                      <input type="radio" name={`forma-${i}`} className="sr-only" checked={parte.forma === f} onChange={() => mudar(i, { forma: f })} />
                      {FORMA[f]}
                    </label>
                  ))}
                </div>
              </fieldset>
            </li>
          );
        })}
      </ul>
      {contas.problema === "invalido" && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">Há um valor que não é válido. Escreva só números, acima de zero.</p>}
      {contas.problema === "passa" && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">As partes passam o total da conta{contas.diferenca < 0 ? ` em ${kz(-contas.diferenca / 100)}` : ""}.</p>}
      {contas.problema === "falta" && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">Faltam {kz(contas.diferenca / 100)} por distribuir.</p>}
      {aMao && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onMudar(partes.map((p) => ({ ...p, valor: null })))}>Repartir por igual</button>}
    </div>
  );
}

