"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { BellRing, Receipt, Volume2, X } from "lucide-react";
import { api } from "@/lib/api";
import { useAgora, useAoVivo } from "@/lib/aoVivo";
import {
  chamadaAtendida,
  chamadasNoServidor,
  chamadasPorAtender,
  enderecoDa,
  observarSala,
  ouvirChamadas,
} from "@/lib/avisosDaSala";
import { ha } from "@/lib/formato";
import { destravarSom, manterEcraAceso, ouvirSom, prepararSom, somLigado, tocar } from "@/lib/som";
import type { Eu } from "@/lib/tipos";
import { ItensDaEquipa, useChamadasDaSala } from "./ChamadasDaEquipa";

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
 * «A mesa 4 pediu a conta · Abrir»: em todos os ecrãs da sala, as mesas que chamaram ou pediram a conta e que
 * ninguém abriu ainda neste aparelho. Toca outra vez de 20 em 20 segundos (até 3 minutos) enquanto ninguém abrir.
 * Abrir a mesa (por aqui, pela sala ou pela notificação) tira-a da faixa. Por baixo, na mesma faixa, as chamadas da
 * cozinha, do bar e da caixa (components/ChamadasDaEquipa.tsx).
 */
function FaixaDeChamadas({ eu }: { eu: Eu }) {
  // Na mesma faixa: a cozinha, o bar e a caixa a chamar o empregado (com «Vou já»).
  const equipa = useChamadasDaSala(eu);
  const chamadas = useSyncExternalStore(ouvirChamadas, chamadasPorAtender, chamadasNoServidor);
  const caminho = usePathname();
  const aberto = useSearchParams().get("p");
  const agora = useAgora();
  useEffect(() => {
    if (aberto && (caminho === "/mesa" || caminho === "/conta")) chamadaAtendida(aberto);
  }, [caminho, aberto, chamadas]);
  if (chamadas.length === 0 && equipa.lista.length === 0 && !equipa.erro) return null;
  return (
    <div className="border-b border-line bg-strong text-on-strong print:hidden" role="alert" aria-live="assertive">
      <ul className="container-x" aria-label="Avisos da sala">
        {[...chamadas].reverse().map((c) => {
          const Icone = c.tipo === "conta" ? Receipt : BellRing;
          return (
            <li key={c.pedido} className="flex items-center gap-3 py-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-danger text-white" aria-hidden>
                <Icone size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base leading-tight font-bold">{c.onde}</span>
                <span className="block truncate text-sm leading-tight">
                  {c.tipo === "conta" ? "Pediu a conta" : "Chamou o empregado"}
                  <span className="opacity-75"> · {agora - c.desde < 60000 ? "agora" : `há ${ha(new Date(c.desde).toISOString(), agora)}`}</span>
                </span>
              </span>
              <Link href={enderecoDa(c)} className="btn btn-primary btn-sm shrink-0" onClick={() => chamadaAtendida(c.pedido)}>
                Abrir
                <span className="sr-only">{c.tipo === "conta" ? ` a conta da ${c.onde}` : ` a ${c.onde}`}</span>
              </Link>
              <button type="button" className="btn btn-sm shrink-0 bg-transparent text-on-strong" aria-label={`Já vi: ${c.onde}`} onClick={() => chamadaAtendida(c.pedido)}>
                <X size={16} aria-hidden />
              </button>
            </li>
          );
        })}
        <ItensDaEquipa estado={equipa} />
      </ul>
    </div>
  );
}

/**
 * Som dos avisos da equipa: destrava o som no primeiro toque, mostra a faixa «Ligar o som» enquanto o navegador não
 * deixa tocar, mantém o ecrã aceso nos aparelhos que ficam na casa, vigia a sala nos outros ecrãs e mostra as mesas
 * que chamaram ou pediram a conta, com o atalho para as abrir.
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
      {sala && <FaixaDeChamadas eu={eu} />}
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
