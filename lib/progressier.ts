"use client";
import type { Eu } from "./tipos";

/**
 * Liga o aparelho à pessoa no Progressier (notificações push), sem dados pessoais: o identificador interno da conta
 * no BOSS (nunca o email) e etiquetas para escolher a quem vai cada notificação (o restaurante, a empresa, a casa e o
 * papel). As etiquetas substituem sempre a lista inteira, para um papel antigo não ficar no aparelho.
 * Ao sair, o aparelho fica só com «sem-sessao», para deixar de receber as notificações da equipa.
 */
type Progressier = { add: (dados: { id?: string; tags?: string | string[] }) => unknown };
declare global {
  interface Window {
    progressier?: Progressier;
  }
}

export function etiquetasDe(eu: Eu): string[] {
  return [
    "restaurante",
    `empresa:${eu.company_id}`,
    `casa:${eu.casa?.id ?? "empresa"}`,
    `papel:${eu.papel}`,
  ];
}

/** Espera pelo script do Progressier (carrega depois da página) e chama-o; desiste ao fim de 20 segundos. */
export function comProgressier(fazer: (p: Progressier) => unknown): () => void {
  let fim = false;
  let tentativas = 0;
  const tentar = () => {
    if (fim) return;
    const p = typeof window !== "undefined" ? window.progressier : undefined;
    if (p && typeof p.add === "function") {
      try {
        void Promise.resolve(fazer(p)).catch(() => {});
      } catch {
        // O Progressier não pode impedir a aplicação de funcionar.
      }
      return;
    }
    if (++tentativas < 40) setTimeout(tentar, 500);
  };
  tentar();
  return () => {
    fim = true;
  };
}
