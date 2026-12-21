"use client";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, KeyRound } from "lucide-react";
import { mensagem, pinApi } from "@/lib/api";
import { pinFraco } from "@/lib/pinRegras";
import type { EstadoDoMeuPin } from "@/lib/tipos";
import { Aviso, Carregar, Moldura } from "@/components/Moldura";
import { PinTeclado, PontosDoPin } from "@/components/PinTeclado";

type Passo = { fase: "ver" } | { fase: "primeiro" } | { fase: "repetir"; primeiro: string };

/**
 * O meu PIN: cada pessoa da equipa cria, muda ou apaga o seu PIN de 4 algarismos. Só com a palavra-passe (a base
 * recusa-o numa sessão aberta com o PIN). Mudar ou apagar termina as sessões abertas com o PIN antigo.
 */
function MeuPin() {
  const [estado, setEstado] = useState<EstadoDoMeuPin | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [passo, setPasso] = useState<Passo>({ fase: "ver" });
  const [codigo, setCodigo] = useState("");
  const [abanar, setAbanar] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [feito, setFeito] = useState<string | null>(null);
  const [aApagar, setAApagar] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setEstado(await pinApi.estado());
    } catch (err) {
      setErro(mensagem(err));
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 0);
    return () => clearTimeout(t);
  }, [carregar]);

  function recusar(texto: string) {
    setErro(texto);
    setCodigo("");
    setAbanar((n) => n + 1);
  }

  async function completo(valor: string) {
    if (passo.fase === "primeiro") {
      if (pinFraco(valor)) return recusar("Esse PIN é fácil de adivinhar. Escolha outro: nada de anos, datas, 0000, 1234 ou 1212.");
      setErro(null);
      setCodigo("");
      setPasso({ fase: "repetir", primeiro: valor });
      return;
    }
    if (passo.fase !== "repetir") return;
    if (valor !== passo.primeiro) {
      setPasso({ fase: "primeiro" });
      return recusar("Os dois PIN não são iguais. Comece de novo.");
    }
    setOcupado(true);
    try {
      const novo = await pinApi.criar(valor);
      setFeito(estado?.tem_pin ? "PIN mudado. As sessões abertas com o PIN antigo terminaram." : "PIN criado. Já pode entrar nos aparelhos da casa tocando no seu nome.");
      setEstado(novo);
      setPasso({ fase: "ver" });
      setCodigo("");
      setErro(null);
    } catch (err) {
      setPasso({ fase: "primeiro" });
      recusar(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }

  async function apagar() {
    setOcupado(true);
    setErro(null);
    try {
      await pinApi.apagar();
      setFeito("PIN apagado. Deixa de aparecer nos aparelhos da casa.");
      setAApagar(false);
      await carregar();
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }

  if (!estado) return erro ? <Aviso titulo="Não foi possível carregar" texto={erro} /> : <Carregar />;
  if (!estado.pode) {
    return (
      <Aviso
        titulo="Esta conta não usa PIN"
        texto={estado.motivo === "gere_empresa"
          ? "Quem gere a empresa ou um departamento no BOSS entra sempre com o email, a palavra-passe e o segundo factor."
          : "Só a equipa do restaurante pode ter PIN. Peça ao gerente para o pôr na equipa, em Gestão › Equipa."}
      />
    );
  }

  if (passo.fase !== "ver") {
    return (
      <div className="mx-auto w-full max-w-sm space-y-5">
        <div className="text-center">
          <h1 className="h-title">{passo.fase === "primeiro" ? (estado.tem_pin ? "Escolha o PIN novo" : "Escolha o seu PIN") : "Escreva o PIN de novo"}</h1>
          <p className="mt-1 text-[15px] text-muted">{passo.fase === "primeiro" ? "4 algarismos fáceis de lembrar e difíceis de adivinhar." : "Para confirmar que não houve engano."}</p>
        </div>
        <PontosDoPin n={codigo.length} erro={!!erro} abanar={abanar} />
        <div className="min-h-10 text-center">
          {erro && <p className="text-sm font-semibold text-danger" role="alert">{erro}</p>}
        </div>
        <PinTeclado valor={codigo} onMudar={(v) => { setCodigo(v); if (erro) setErro(null); }} onCompleto={completo} desligado={ocupado} />
        <button type="button" className="btn btn-ghost w-full" disabled={ocupado} onClick={() => { setPasso({ fase: "ver" }); setCodigo(""); setErro(null); }}>
          Cancelar
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-xl space-y-5">
      <h1 className="h-title">O meu PIN</h1>
      {feito && (
        <p className="flex items-start gap-2 rounded-xl bg-success-soft px-4 py-3 text-sm font-medium text-success" role="status">
          <CheckCircle2 size={18} aria-hidden className="mt-0.5 shrink-0" />
          {feito}
        </p>
      )}
      <section className="card space-y-4 p-5">
        <div className="flex items-start gap-3">
          <KeyRound size={22} aria-hidden className="mt-0.5 shrink-0 text-muted" />
          <div>
            <p className="text-[15px] font-semibold">{estado.tem_pin ? "Tem PIN" : "Ainda não tem PIN"}</p>
            <p className="mt-1 text-sm text-muted">
              Nos aparelhos da casa, toque no seu nome e escreva o PIN, em vez do email e da palavra-passe.
              Com o PIN só se trabalha no restaurante. Nunca diga o seu PIN a ninguém.
            </p>
          </div>
        </div>
        {erro && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{erro}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => { setFeito(null); setErro(null); setPasso({ fase: "primeiro" }); }}>
            {estado.tem_pin ? "Mudar o PIN" : "Criar o meu PIN"}
          </button>
          {estado.tem_pin && !aApagar && (
            <button type="button" className="btn btn-ghost" onClick={() => setAApagar(true)}>Apagar o meu PIN</button>
          )}
        </div>
        {aApagar && (
          <div className="rounded-xl border border-danger/40 bg-danger-soft p-4">
            <p className="text-sm font-semibold text-danger">Apagar o PIN?</p>
            <p className="mt-1 text-sm text-ink">Deixa de aparecer nos aparelhos da casa e as sessões abertas com o PIN terminam. Pode criar outro quando quiser.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn btn-danger btn-sm" disabled={ocupado} onClick={apagar}>{ocupado ? "A apagar…" : "Sim, apagar"}</button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => setAApagar(false)}>Não</button>
            </div>
          </div>
        )}
      </section>
      <p className="text-xs text-muted">Esqueceu-se do PIN? Crie um novo aqui. Se ficar bloqueado por erros, o gerente desbloqueia-o em Gestão › Equipa.</p>
    </div>
  );
}

export function PaginaMeuPin() {
  return <Moldura papeis={["gerente", "empregado", "cozinha", "bar"]}>{() => <MeuPin />}</Moldura>;
}
