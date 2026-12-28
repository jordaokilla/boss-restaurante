"use client";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { Volume2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAoVivo } from "@/lib/aoVivo";
import { observarSala } from "@/lib/avisosDaSala";
import { destravarSom, manterEcraAceso, ouvirSom, prepararSom, somLigado, tocar } from "@/lib/som";
import type { Eu } from "@/lib/tipos";

/** Fora do ecrã da sala (numa mesa, na caixa, nas reservas…), quem é da sala continua a ouvir os avisos das mesas. */
function VigiaDaSala({ eu }: { eu: Eu }) {
  const euRef = useRef(eu);
  useEffect(() => {
    euRef.current = eu;
  }, [eu]);
  const ler = useCallback(async () => {
    try {
      observarSala(await api.sala(), euRef.current);
    } catch {
      // Sem rede: tenta outra vez na próxima volta.
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void ler(), 0);
    return () => clearTimeout(t);
  }, [ler]);
  useAoVivo(eu.company_id, ler);
  return null;
}

/**
 * Som dos avisos da equipa: destrava o som no primeiro toque, mostra a faixa «Ligar o som» enquanto o navegador não
 * deixa tocar, mantém o ecrã aceso nos aparelhos que ficam na casa e vigia a sala nos outros ecrãs.
 */
export function SomDosAvisos({ eu, comPin }: { eu: Eu; comPin: boolean }) {
  const caminho = usePathname();
  const ligado = useSyncExternalStore(ouvirSom, somLigado, () => true);
  const sala = eu.papel === "gerente" || eu.papel === "empregado";
  const estacao = eu.papel === "cozinha" || eu.papel === "bar";
  useEffect(() => prepararSom(), []);
  // O tablet da sala (entrada com PIN), a cozinha e o bar ficam ligados à corrente: o ecrã não se apaga.
  useEffect(() => (comPin || estacao ? manterEcraAceso() : undefined), [comPin, estacao]);

  return (
    <>
      {sala && caminho !== "/sala" && <VigiaDaSala eu={eu} />}
      {!ligado && (
        <div className="border-b border-line bg-danger-soft print:hidden" role="alert">
          <div className="container-x flex items-center gap-3 py-2.5">
            <Volume2 size={18} aria-hidden className="shrink-0 text-danger" />
            <p className="flex-1 text-sm font-medium text-danger">
              O som dos avisos está desligado. Toque em «Ligar o som» e ponha o volume do aparelho no máximo.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-sm shrink-0"
              onClick={() => {
                destravarSom();
                tocar(estacao ? "pedido" : "chamar");
              }}
            >
              Ligar o som
            </button>
          </div>
        </div>
      )}
    </>
  );
}
