"use client";

/** Mensagem de erro de um ecrã da gestão. */
export function Erro({ texto }: { texto: string | null }) {
  return texto ? <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{texto}</p> : null;
}

/** Interruptor ligado/desligado (role="switch"). */
export function Interruptor({ ligado, onMudar, rotulo, desligado }: { ligado: boolean; onMudar: (v: boolean) => void; rotulo: string; desligado?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      aria-label={rotulo}
      disabled={desligado}
      onClick={() => onMudar(!ligado)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition disabled:opacity-50 ${ligado ? "border-accent bg-accent" : "border-line bg-divider"}`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-surface shadow transition ${ligado ? "translate-x-6" : "translate-x-1"}`} />
    </button>
  );
}
