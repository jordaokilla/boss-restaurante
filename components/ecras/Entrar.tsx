"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";
import { BASE_DE_TESTES } from "@/lib/config";
import { useSessao } from "@/lib/sessao";
import { supabaseConta } from "@/lib/supabase";
import { guardarTerminal } from "@/lib/terminal";
import { lembrarDispositivo } from "@/lib/segundoFactor";
import { Aviso, inicioDe } from "@/components/Moldura";
import { SegundoFactor } from "./SegundoFactor";
import { CampoSenha } from "@/components/CampoSenha";
import { BotaoTema } from "@/components/Tema";
import { Terminal } from "./Terminal";

export function Entrar() {
  const { estado, recarregar, sair, terminal } = useSessao();
  // Num aparelho activado para o PIN, a entrada mostra a equipa; o formulário fica a um toque.
  const [comSenha, setComSenha] = useState(false);
  const [desligado, setDesligado] = useState(false);
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // O Next guarda este ecrã escondido quando se navega para outro (cacheComponents, <Activity>) e mostra-o tal como
  // estava quando se volta. Sem isto, depois de sair, a pessoa seguinte encontrava o botão preso em «A entrar…», a
  // palavra-passe da anterior escrita e o formulário em vez da equipa do PIN. Ao esconder, volta tudo ao início.
  useLayoutEffect(() => () => {
    setOcupado(false);
    setEmail("");
    setSenha("");
    setErro(null);
    setComSenha(false);
    setDesligado(false);
  }, []);

  // Sair a meio (do código ou de um erro) volta ao formulário limpo.
  const voltar = () => {
    setOcupado(false);
    setSenha("");
    void sair();
  };

  const destino = estado.fase === "pronto" ? (estado.eu.activo ? inicioDe(estado.eu) : "/sala") : null;
  const activo = estado.fase === "pronto" && estado.eu.activo;
  useEffect(() => {
    if (!destino) return;
    // Veio de um ecrã (um aviso que abre a mesa 5): volta a ele. Só caminhos desta aplicação.
    const voltar = new URLSearchParams(window.location.search).get("voltar");
    const seguro = voltar && voltar.startsWith("/") && !voltar.startsWith("//") && !voltar.startsWith("/entrar") ? voltar : null;
    router.replace(activo && seguro ? seguro : destino);
  }, [destino, activo, router]);

  if (estado.fase === "codigo") {
    const userId = estado.userId;
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10">
        <SegundoFactor
          factorId={estado.factorId}
          smsPhone={estado.smsPhone}
          onSair={voltar}
          onFeito={async () => {
            await lembrarDispositivo(userId);
            await recarregar();
          }}
        />
      </div>
    );
  }
  if (estado.fase === "activar_factor") {
    return (
      <Aviso titulo="Active o segundo factor" texto="A sua conta tem acesso a dados da empresa inteira e tem de ter a confirmação por SMS ou por aplicação autenticadora. Active-a em app.boss.ao e volte a entrar aqui.">
        <a className="btn btn-primary" href="https://app.boss.ao">Abrir app.boss.ao</a>
        <button type="button" className="btn btn-ghost" onClick={voltar}>Sair</button>
      </Aviso>
    );
  }
  if (estado.fase === "erro") {
    return (
      <Aviso titulo="Não foi possível confirmar a sua sessão" texto="Verifique a ligação à Internet e tente novamente, ou saia e volte a entrar.">
        <button type="button" className="btn btn-primary" onClick={recarregar}>Tentar de novo</button>
        <button type="button" className="btn btn-ghost" onClick={voltar}>Sair</button>
      </Aviso>
    );
  }

  if (terminal && !comSenha && estado.fase !== "pronto") {
    return (
      <Terminal
        terminal={terminal}
        onSenha={() => setComSenha(true)}
        onDesligado={() => {
          guardarTerminal(null);
          setDesligado(true);
        }}
      />
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="fixed top-3 right-3 z-10"><BotaoTema /></div>
      <form
        className="card w-full max-w-sm space-y-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          setErro(null);
          setOcupado(true);
          // Como no BOSS: quem entra por nome de utilizador (sem email) tem um endereço interno.
          const quem = email.trim();
          const endereco = quem.includes("@") ? quem : `${quem.toLowerCase()}@interno.local`;
          const { error } = await supabaseConta().auth.signInWithPassword({ email: endereco, password: senha });
          if (error) {
            setErro(/invalid/i.test(error.message) ? "Email, nome de utilizador ou palavra-passe incorrectos." : "Não foi possível entrar. Tente de novo.");
            setOcupado(false);
          }
        }}
      >
        <div className="flex items-center gap-3">
          <Image src="/boss.png" alt="BOSS" width={96} height={96} className="h-11 w-11 rounded-xl" priority />
          <div>
            <h1 className="h-title leading-tight">BOSS Restaurante</h1>
            <p className="text-sm text-muted">Entre com a sua conta do BOSS.</p>
          </div>
        </div>
        {desligado && (
          <p className="rounded-lg bg-divider px-3 py-2 text-sm font-medium" role="status">
            Este aparelho deixou de estar activado para a entrada com PIN. O gerente pode activá-lo de novo em Gestão › Aparelhos.
          </p>
        )}
        {BASE_DE_TESTES && <p className="rounded-lg bg-divider px-3 py-2 text-xs text-muted">Base de testes: use as contas de teste, não a sua conta real do BOSS.</p>}
        <div>
          <label className="field-label" htmlFor="e-email">Email ou nome de utilizador</label>
          <input id="e-email" className="field" type="text" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label className="field-label" htmlFor="e-senha">Palavra-passe</label>
          <CampoSenha id="e-senha" value={senha} onChange={setSenha} required />
        </div>
        {erro && <p className="text-sm font-medium text-danger" role="alert">{erro}</p>}
        <button type="submit" className="btn btn-primary w-full" disabled={ocupado || estado.fase === "a_carregar"}>
          {ocupado ? "A entrar…" : "Entrar"}
        </button>
        <p className="text-xs text-muted">É a mesma conta que usa em app.boss.ao. Se se esqueceu da palavra-passe, recupere-a lá.</p>
        {terminal && (
          <button type="button" className="btn btn-ghost w-full" onClick={() => { setErro(null); setComSenha(false); }}>
            Voltar à entrada com PIN
          </button>
        )}
      </form>
    </div>
  );
}
