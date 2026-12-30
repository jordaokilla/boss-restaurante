"use client";

import { useEffect, useState } from "react";
import { BedDouble } from "lucide-react";
import { api, mensagem } from "@/lib/api";
import type { Eu, HotelDosQuartos as Estado } from "@/lib/tipos";
import { Erro } from "@/components/Interruptor";

/**
 * Gestão › Definições: a que hotel vão as contas do quarto deste restaurante (restaurante.hotel_dos_quartos).
 * Cada restaurante liga-se a um só hotel da empresa: o do mesmo estabelecimento, senão o escolhido aqui, senão o único
 * hotel com quartos. Só aparece a empresas com hotel; só quem gere a empresa escolhe (a base confere-o outra vez).
 * `hoteis` só traz hotéis com quartos activos: o hotel ligado pode não estar lá (ainda ou já sem quartos). A quem gere
 * só a casa, a base manda só o hotel ligado e, quando falta escolher, `por_escolher`.
 */
export function HotelDosQuartos({ eu }: { eu: Eu }) {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let vivo = true;
    // Sem hotel, sem permissão ou numa base antiga: a secção simplesmente não aparece.
    api.hotelDosQuartos().then((e) => vivo && setEstado(e)).catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);

  // Só restaurante, ou o BOSS Hotel desligado: a base devolve a lista vazia e nada ligado.
  if (!estado || (estado.hoteis.length === 0 && !estado.ligado && !estado.por_escolher)) return null;

  const gere = eu.gere_empresa;
  const nome = (h: Estado["hoteis"][number]) => (h.casa && h.casa !== h.nome ? `${h.nome} (${h.casa})` : h.nome);
  const ligado = estado.hoteis.find((h) => h.id === estado.ligado) ?? null;
  // O hotel ligado não tem quartos activos: a equipa não vê quartos e «Conta do quarto» não aparece.
  const semQuartos = !!estado.ligado && !ligado;
  // Escolhe-se quando há mais de um hotel e nenhum no mesmo estabelecimento; com uma escolha feita, pode tirar-se.
  const escolhe = estado.como !== "mesma_casa" && (estado.hoteis.length > 1 || estado.como === "escolhido");
  // Uma escolha antiga que o hotel do mesmo estabelecimento tapa: voltaria a valer se esse hotel deixasse de existir.
  const escolhaAntiga = estado.como === "mesma_casa" && !!estado.escolhido && estado.escolhido !== estado.ligado;

  let texto: string;
  if (estado.como === "mesma_casa")
    texto = ligado
      ? `As contas que a equipa põe no quarto vão para ${nome(ligado)}, o hotel deste estabelecimento.`
      : "As contas que a equipa põe no quarto vão para o hotel deste estabelecimento, que ainda não tem quartos activos.";
  else if (estado.como === "escolhido")
    texto = ligado ? `As contas que a equipa põe no quarto vão para ${nome(ligado)}.` : "O hotel escolhido já não tem quartos activos.";
  else if (estado.como === "unico" && ligado) texto = `As contas que a equipa põe no quarto vão para ${nome(ligado)}, o único hotel da empresa com quartos.`;
  else
    texto = gere
      ? "A empresa tem mais de um hotel. Escolha para qual vão as contas que a equipa põe no quarto."
      : "A empresa tem mais de um hotel. Falta quem gere a empresa escolher para qual vão as contas que a equipa põe no quarto.";

  let aviso: string | null = null;
  if (!estado.ligado) aviso = `Enquanto ${gere ? "não escolher" : "ninguém escolher"}, «Conta do quarto» não aparece no fecho das mesas.`;
  else if (semQuartos)
    aviso =
      estado.como === "escolhido" && gere
        ? "Enquanto não tiver quartos, «Conta do quarto» não aparece no fecho das mesas. Escolha outro hotel ou tire a escolha."
        : "Enquanto não tiver quartos, «Conta do quarto» não aparece no fecho das mesas.";

  async function escolher(hotel: string | null) {
    if (ocupado || !gere) return;
    setOcupado(true);
    setErro(null);
    try {
      setEstado(await api.escolherHotelDosQuartos(hotel));
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="card space-y-3 p-4">
      <div>
        <p className="flex items-center gap-2 text-[15px] font-semibold"><BedDouble size={18} aria-hidden />Conta do quarto</p>
        <p className="mt-0.5 text-sm text-muted">
          {texto} A equipa só vê os quartos com hóspede desse hotel; o hotel factura no check-out.
        </p>
      </div>
      {aviso && <p className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-text">{aviso}</p>}
      {escolhe && (
        <fieldset disabled={!gere} aria-busy={ocupado}>
          <legend className="field-label">Hotel deste restaurante</legend>
          <div className="grid gap-2">
            {estado.hoteis.map((h) => (
              <label
                key={h.id}
                className={`flex min-h-12 items-center justify-between gap-3 rounded-xl border px-4 py-2 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${estado.escolhido === h.id ? "border-strong bg-strong text-on-strong" : "border-line bg-surface"} ${gere ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}
              >
                <input type="radio" name="hotel-dos-quartos" className="sr-only" checked={estado.escolhido === h.id} onChange={() => escolher(h.id)} />
                <span className="font-semibold">{h.nome}{h.casa && h.casa !== h.nome ? <span className="font-normal"> · {h.casa}</span> : null}</span>
                <span className="shrink-0">{h.quartos === 1 ? "1 quarto" : `${h.quartos} quartos`}</span>
              </label>
            ))}
          </div>
          {estado.escolhido && gere && (
            <button type="button" className="btn btn-ghost btn-sm mt-2" disabled={ocupado} onClick={() => escolher(null)}>Tirar a escolha</button>
          )}
        </fieldset>
      )}
      {escolhaAntiga && gere && (
        <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => escolher(null)}>Tirar a escolha antiga</button>
      )}
      {(escolhe || estado.por_escolher) && !gere && <p className="text-sm text-muted">Só o proprietário ou um administrador da empresa escolhe o hotel.</p>}
      <Erro texto={erro} />
    </div>
  );
}
