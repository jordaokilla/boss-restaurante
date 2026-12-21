"use client";
import { useEffect, useRef } from "react";
import { Delete } from "lucide-react";

const TECLAS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

/**
 * Os quatro algarismos do PIN, sempre escondidos (bolinhas). `abanar` muda quando o PIN foi recusado: as bolinhas
 * abanam e ficam vermelhas.
 */
export function PontosDoPin({ n, total = 4, erro = false, abanar = 0 }: { n: number; total?: number; erro?: boolean; abanar?: number }) {
  return (
    <div key={abanar} className={`flex justify-center gap-4 ${abanar ? "pin-abanar" : ""}`} aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`h-4 w-4 rounded-full border-2 transition ${
            erro ? "border-danger bg-danger" : i < n ? "border-ink bg-ink" : "border-muted bg-transparent"
          }`}
        />
      ))}
    </div>
  );
}

/**
 * Teclado numérico grande para o PIN (dedos, tablet e telemóvel). Também aceita o teclado físico (algarismos,
 * Apagar). Ao chegar aos `total` algarismos chama `onCompleto`.
 */
export function PinTeclado({
  valor,
  onMudar,
  onCompleto,
  desligado = false,
  total = 4,
}: {
  valor: string;
  onMudar: (v: string) => void;
  onCompleto?: (v: string) => void;
  desligado?: boolean;
  total?: number;
}) {
  const ref = useRef({ valor, desligado, onMudar, onCompleto, total });
  useEffect(() => {
    ref.current = { valor, desligado, onMudar, onCompleto, total };
  });

  const carregar = (tecla: string) => {
    const r = ref.current;
    if (r.desligado) return;
    if (tecla === "apagar") return r.onMudar(r.valor.slice(0, -1));
    if (tecla === "limpar") return r.onMudar("");
    if (r.valor.length >= r.total) return;
    const novo = r.valor + tecla;
    r.onMudar(novo);
    if (novo.length === r.total) r.onCompleto?.(novo);
  };

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.isContentEditable)) return;
      if (/^[0-9]$/.test(e.key)) carregar(e.key);
      else if (e.key === "Backspace") carregar("apagar");
      else if (e.key === "Escape" || e.key === "Delete") carregar("limpar");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  const classe =
    "flex min-h-16 items-center justify-center rounded-2xl border border-line bg-surface font-display text-[26px] font-bold text-ink transition select-none active:scale-95 active:bg-divider disabled:opacity-40 sm:min-h-[72px]";
  return (
    <div className="grid grid-cols-3 gap-3" role="group" aria-label="Teclado do PIN">
      {TECLAS.map((t) => (
        <button key={t} type="button" className={classe} disabled={desligado} onClick={() => carregar(t)}>{t}</button>
      ))}
      <button type="button" className={`${classe} text-sm font-semibold text-muted`} disabled={desligado || !valor} onClick={() => carregar("limpar")}>
        Limpar
      </button>
      <button type="button" className={classe} disabled={desligado} onClick={() => carregar("0")}>0</button>
      <button type="button" className={classe} disabled={desligado || !valor} onClick={() => carregar("apagar")} aria-label="Apagar o último algarismo">
        <Delete size={26} aria-hidden />
      </button>
    </div>
  );
}

/** Círculo com as iniciais da pessoa. */
export function Iniciais({ texto, grande = false }: { texto: string; grande?: boolean }) {
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-accent-soft font-display font-bold text-accent-text ${
        grande ? "h-20 w-20 text-2xl" : "h-14 w-14 text-lg"
      }`}
    >
      {texto}
    </span>
  );
}
