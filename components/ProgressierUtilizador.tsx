"use client";
import { useEffect, useRef } from "react";
import { PROGRESSIER } from "@/lib/config";
import { comProgressier, etiquetasDe } from "@/lib/progressier";
import { useSessao } from "@/lib/sessao";

/** Diz ao Progressier quem está a usar este aparelho (ver lib/progressier.ts). Só em produção, com o Progressier ligado. */
export function ProgressierUtilizador() {
  const { estado } = useSessao();
  const ultimo = useRef<string | null>(null);
  const eu = estado.fase === "pronto" ? estado.eu : null;
  // Aparelho partilhado (entrada com PIN): não fica ligado a uma pessoa, só às etiquetas da casa e do papel.
  const comPin = estado.fase === "pronto" && !!estado.pin;
  const chave = eu?.papel && eu.company_id
    ? `${comPin ? "terminal" : eu.user_id}|${[...etiquetasDe(eu), ...(comPin ? ["terminal"] : [])].join(",")}`
    : estado.fase === "sem_sessao" ? "sem-sessao" : null;

  useEffect(() => {
    if (!PROGRESSIER || !chave || chave === ultimo.current) return;
    // Sem sessão: só depois de ter havido uma pessoa neste aparelho (não marca quem nunca entrou).
    if (chave === "sem-sessao" && ultimo.current === null) return;
    ultimo.current = chave;
    if (chave === "sem-sessao") return comProgressier((p) => p.add({ tags: ["sem-sessao"] }));
    const [id] = chave.split("|");
    const etiquetas = chave.split("|")[1].split(",");
    return comProgressier(async (p) => {
      if (id !== "terminal") await p.add({ id });
      await p.add({ tags: etiquetas });
    });
  }, [chave]);

  return null;
}
