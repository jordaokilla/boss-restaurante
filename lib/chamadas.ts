"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api } from "./api";
import { supabase } from "./supabase";
import type { ChamadaEquipa, ChamadasEquipa } from "./tipos";

/** Sem ninguém a responder ao fim deste tempo, uma chamada para uma pessoa passa a tocar em toda a sala. */
export const PASSA_A_TODOS_MS = 60_000;

/** «Bar: Bebidas prontas · Balcão 35» → as partes do aviso. */
export function ondeDaChamada(c: ChamadaEquipa): string | null {
  if (!c.pedido) return null;
  return c.pedido.tipo === "mesa" ? `Mesa ${c.pedido.mesa_nome ?? ""}`.trim() : `Balcão ${c.pedido.numero}`;
}

/** Já passou a todos: era para uma pessoa e ninguém respondeu no primeiro minuto. */
export function passouATodos(c: ChamadaEquipa, agora: number): boolean {
  return !c.para_todos && !c.vou && agora - new Date(c.chamado_em).getTime() >= PASSA_A_TODOS_MS;
}

/**
 * As chamadas da equipa desta casa, ao vivo: acorda com cada mudança (restaurante.sinais), quando o ecrã volta a ficar
 * visível e, por segurança, de 15 em 15 segundos (também para uma chamada passar a toda a sala ao fim de um minuto).
 * `estacao`: a estação de quem chama (cozinha ou bar), para ver as suas.
 */
export function useChamadas(companyId: string | null | undefined, estacao?: string | null) {
  const [dados, setDados] = useState<ChamadasEquipa | null>(null);
  // Um canal por ecrã que usa as chamadas (a sala e a caixa podem estar abertas ao mesmo tempo): o mesmo nome
  // reaproveitava o canal já ligado e partia a página.
  const instancia = useId();
  const estacaoRef = useRef(estacao ?? null);
  useEffect(() => {
    estacaoRef.current = estacao ?? null;
  }, [estacao]);

  const carregar = useCallback(async () => {
    try {
      setDados(await api.chamadasEquipa(estacaoRef.current));
    } catch {
      // Sem rede ou base ainda sem as chamadas: tenta outra vez na próxima volta.
    }
  }, []);

  useEffect(() => {
    if (!companyId) return;
    let espera: ReturnType<typeof setTimeout> | null = null;
    const pedir = () => {
      if (espera) return;
      espera = setTimeout(() => {
        espera = null;
        void carregar();
      }, 300);
    };
    const primeira = setTimeout(() => void carregar(), 0);
    const canal = supabase()
      .channel(`chamadas-${companyId}-${estacao ?? "sala"}-${instancia}`)
      .on("postgres_changes", { event: "INSERT", schema: "restaurante", table: "sinais", filter: `company_id=eq.${companyId}` }, pedir)
      .subscribe();
    const relogio = setInterval(() => document.visibilityState === "visible" && void carregar(), 15000);
    const visivel = () => document.visibilityState === "visible" && void carregar();
    document.addEventListener("visibilitychange", visivel);
    return () => {
      clearTimeout(primeira);
      if (espera) clearTimeout(espera);
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", visivel);
      supabase().removeChannel(canal);
    };
  }, [companyId, estacao, carregar, instancia]);

  return { dados, setDados, carregar };
}
