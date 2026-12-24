"use client";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Lock, LogIn, RefreshCw, WifiOff } from "lucide-react";
import { useSessao } from "@/lib/sessao";
import { errosDe, marcarErro, pin, type TerminalGuardado } from "@/lib/terminal";
import { fraseDoBloqueio, fraseDoErro, iniciais, type PessoaComPin, type TerminalInfo } from "@/lib/pinRegras";
import { bilheteLocal, conferirPinLocal, equipaGuardada, ERROS_SEM_REDE, guardarEquipa, guardarPinNaMemoria, lembrarPin, temChaveSemRede } from "@/lib/pinSemRede";
import { euGuardado } from "@/lib/semRede";
import { marcarLigado, marcarSemRede, ouvirLigacao } from "@/lib/sem-rede/ligacao";
import { BASE_DE_TESTES } from "@/lib/config";
import { BotaoTema } from "@/components/Tema";
import { Iniciais, PinTeclado, PontosDoPin } from "@/components/PinTeclado";

type Lista = { info: TerminalInfo; pessoas: PessoaComPin[] };
type Mensagem = { texto: string; tipo: "erro" | "bloqueado" | "info" };

const SEM_EQUIPA_GUARDADA = "Sem internet, e este aparelho ainda não guardou a equipa. Volte a tentar quando a ligação voltar; a partir daí, a equipa fica guardada para os dias sem internet.";
const SEM_CHAVE = "Sem internet, e o seu PIN ainda não ficou guardado neste aparelho. Para poder entrar sem internet, entre aqui uma vez com internet.";

/**
 * Entrada no aparelho da casa (terminal activado pelo gerente): a equipa da casa com PIN; a pessoa toca no nome e
 * escreve o PIN. Quem gere a empresa, ou quem ainda não tem PIN, entra com o email e a palavra-passe (`onSenha`).
 */
export function Terminal({ terminal, onSenha, onDesligado }: { terminal: TerminalGuardado; onSenha: () => void; onDesligado: () => void }) {
  const { entrarComPin, avisoPin, limparAvisoPin } = useSessao();
  const [lista, setLista] = useState<Lista | null>(null);
  /** A lista veio do aparelho (sem internet): a entrada confere o PIN aqui. */
  const [semRede, setSemRede] = useState(false);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [pessoa, setPessoa] = useState<PessoaComPin | null>(null);
  const [codigo, setCodigo] = useState("");
  const [msg, setMsg] = useState<Mensagem | null>(null);
  const [abanar, setAbanar] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  // Fim do bloqueio de cada pessoa neste aparelho (a base é que decide; isto só desliga o teclado até lá).
  const [bloqueios, setBloqueios] = useState<Record<string, string>>({});
  const [agora, setAgora] = useState(() => Date.now());

  // A lista actual sem tornar `carregar` dependente dela (senão o efeito abaixo voltava a correr a cada leitura).
  const listaRef = useRef<Lista | null>(null);
  useEffect(() => {
    listaRef.current = lista;
  }, [lista]);

  const carregar = useCallback(async () => {
    try {
      const r = await pin.nomes(terminal);
      marcarLigado();
      if (r.tipo === "terminal_invalido") return onDesligado();
      if (r.tipo === "nomes") {
        guardarEquipa(terminal, r.terminal, r.pessoas);
        setLista({ info: r.terminal, pessoas: r.pessoas });
        setSemRede(false);
        setErroLista(null);
      } else if (r.tipo === "erro") setErroLista(r.erro);
    } catch (err) {
      // Sem internet: a equipa da última vez, para quem já entrou neste aparelho poder entrar com o PIN.
      marcarSemRede();
      const g = equipaGuardada(terminal);
      if (g) {
        setLista({ info: g.info, pessoas: g.pessoas });
        setSemRede(true);
        setErroLista(null);
      } else if (listaRef.current) setSemRede(true);
      else setErroLista(err instanceof Error && /Sem ligação/.test(err.message) ? SEM_EQUIPA_GUARDADA : "Sem ligação ao servidor.");
    }
  }, [terminal, onDesligado]);

  useEffect(() => {
    const primeiro = setTimeout(carregar, 0);
    // A equipa muda (PIN novos, pessoas que saem): de minuto a minuto e quando o ecrã volta a aparecer.
    const relogio = setInterval(() => document.visibilityState === "visible" && carregar(), 60_000);
    const visivel = () => document.visibilityState === "visible" && carregar();
    document.addEventListener("visibilitychange", visivel);
    const hora = setInterval(() => setAgora(Date.now()), 5_000);
    const ligacao = ouvirLigacao((ligado) => { if (ligado) void carregar(); });
    return () => {
      ligacao();
      clearTimeout(primeiro);
      clearInterval(relogio);
      clearInterval(hora);
      document.removeEventListener("visibilitychange", visivel);
    };
  }, [carregar]);

  /** Pode entrar sem internet: tem a chave do PIN e a ficha guardadas neste aparelho. */
  const entraSemRede = (p: PessoaComPin) => temChaveSemRede(terminal, p.id) && !!euGuardado(p.id);

  const bloqueadoAte = pessoa ? bloqueios[pessoa.id] ?? null : null;
  const bloqueado = !!bloqueadoAte && new Date(bloqueadoAte).getTime() > agora;

  function escolher(p: PessoaComPin | null) {
    setPessoa(p);
    setCodigo("");
    setMsg(p && semRede && !entraSemRede(p) ? { texto: SEM_CHAVE, tipo: "erro" } : null);
    limparAvisoPin();
  }

  /** Sem internet: confere o PIN no aparelho e abre a sessão local (lib/pinSemRede.ts). */
  async function entrarSemRede(p: PessoaComPin, info: TerminalInfo, valor: string) {
    if (!entraSemRede(p)) {
      setCodigo("");
      setMsg({ texto: SEM_CHAVE, tipo: "erro" });
      return;
    }
    const r = await conferirPinLocal(terminal, p.id, valor);
    if (r.tipo === "ok") {
      setMsg({ texto: "A entrar sem internet…", tipo: "info" });
      guardarPinNaMemoria(p.id, valor);
      await entrarComPin({
        bilhete: bilheteLocal(),
        pessoa: p,
        terminal: info.id,
        bloqueio_minutos: info.bloqueio_minutos,
        bloquear_apos_pedido: info.bloquear_apos_pedido,
        local: true,
        desde: Date.now(),
      });
      return;
    }
    setCodigo("");
    setAbanar((n) => n + 1);
    if (r.tipo === "bloqueado") {
      const ate = new Date(r.ate).toISOString();
      setBloqueios((b) => ({ ...b, [p.id]: ate }));
      setMsg({ texto: fraseDoBloqueio(ate, Date.now()), tipo: "bloqueado" });
    } else if (r.tipo === "errado") {
      const faltam = ERROS_SEM_REDE - r.erros;
      setMsg({ texto: `PIN errado. ${faltam === 1 ? "Falta 1 tentativa" : `Faltam ${faltam} tentativas`} antes de este aparelho o bloquear.`, tipo: "erro" });
    } else setMsg({ texto: SEM_CHAVE, tipo: "erro" });
  }

  async function entrar(valor: string) {
    if (!pessoa || !lista || ocupado) return;
    setOcupado(true);
    setMsg(null);
    try {
      if (semRede) return await entrarSemRede(pessoa, lista.info, valor);
      let r;
      try {
        r = await pin.entrar(terminal, pessoa.id, valor);
      } catch (err) {
        // A internet caiu agora mesmo: tenta no aparelho.
        marcarSemRede();
        if (entraSemRede(pessoa)) {
          setSemRede(true);
          return await entrarSemRede(pessoa, lista.info, valor);
        }
        throw err;
      }
      if (r.tipo === "sessao") {
        setMsg({ texto: "A entrar…", tipo: "info" });
        // Para os dias sem internet: a chave do PIN neste aparelho, e o PIN só na memória (confirmar a sessão depois).
        await lembrarPin(terminal, pessoa.id, valor).catch(() => undefined);
        guardarPinNaMemoria(pessoa.id, valor);
        await entrarComPin({
          bilhete: r.bilhete,
          pessoa,
          terminal: lista.info.id,
          bloqueio_minutos: lista.info.bloqueio_minutos,
          bloquear_apos_pedido: lista.info.bloquear_apos_pedido,
        });
        return;
      }
      setCodigo("");
      if (r.tipo === "terminal_invalido") return onDesligado();
      if (r.tipo === "bloqueado") {
        marcarErro(pessoa.id, null);
        const ate = r.ate ?? new Date(Date.now() + 5 * 60_000).toISOString();
        setBloqueios((b) => ({ ...b, [pessoa.id]: ate }));
        setMsg({ texto: fraseDoBloqueio(r.ate, Date.now()), tipo: "bloqueado" });
        setAbanar((n) => n + 1);
      } else if (r.tipo === "erro" && r.generico) {
        const n = errosDe(pessoa.id) + 1;
        marcarErro(pessoa.id, n);
        setMsg({ texto: fraseDoErro(n), tipo: "erro" });
        setAbanar((n) => n + 1);
      } else {
        setMsg({ texto: r.tipo === "erro" ? r.erro : "Não foi possível entrar. Tente de novo.", tipo: "erro" });
      }
    } catch (err) {
      setCodigo("");
      const texto = err instanceof Error ? err.message : "Sem ligação ao servidor.";
      setMsg({ texto: /Sem ligação/.test(texto) ? SEM_CHAVE : texto, tipo: "erro" });
    } finally {
      setOcupado(false);
    }
  }

  const cabecalho = (
    <header className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-2.5">
        <Image src="/boss.png" alt="BOSS" width={96} height={96} className="h-9 w-9 rounded-lg" priority />
        <span className="min-w-0">
          <span className="block truncate font-display text-[15px] leading-tight font-bold">{lista?.info.casa ?? "BOSS Restaurante"}</span>
          <span className="block truncate text-xs leading-tight text-muted">{lista ? `Aparelho «${lista.info.nome}» · entrada com PIN` : "Entrada com PIN"}</span>
        </span>
      </div>
      <BotaoTema />
    </header>
  );

  const faixa = BASE_DE_TESTES && (
    <p className="bg-strong px-4 py-1 text-center text-xs font-semibold text-on-strong">Base de testes · use as contas de teste</p>
  );

  // ---- Teclado do PIN de uma pessoa
  if (pessoa) {
    const nomeCurto = pessoa.nome.replace(/\(.*?\)/g, "").trim();
    return (
      <div className="flex min-h-screen flex-col">
        {faixa}
        {cabecalho}
        <main className="flex flex-1 items-center justify-center px-4 py-6">
          <div className="w-full max-w-sm">
            <div className="flex flex-col items-center text-center">
              <Iniciais texto={iniciais(pessoa.nome)} grande />
              <h1 className="mt-3 h-title">{nomeCurto}</h1>
              <p className="mt-1 text-[15px] text-muted">{bloqueado ? "Entrada bloqueada" : "Escreva o seu PIN"}</p>
            </div>
            <div className="mt-6">
              <PontosDoPin n={codigo.length} erro={msg?.tipo === "erro" || msg?.tipo === "bloqueado"} abanar={abanar} />
            </div>
            <p className="sr-only" aria-live="polite">{codigo.length} de 4 algarismos</p>
            <div className="mt-4 min-h-12 text-center" role={msg && msg.tipo !== "info" ? "alert" : "status"}>
              {msg && (
                <p className={`inline-flex items-start gap-1.5 text-sm font-semibold ${msg.tipo === "info" ? "text-muted" : "text-danger"}`}>
                  {msg.tipo === "bloqueado" && <Lock size={16} aria-hidden className="mt-0.5 shrink-0" />}
                  <span>{msg.texto}</span>
                </p>
              )}
            </div>
            <div className="mt-2">
              <PinTeclado valor={codigo} onMudar={(v) => { setCodigo(v); if (msg?.tipo === "erro") setMsg(null); }} onCompleto={entrar} desligado={ocupado || bloqueado} />
            </div>
            <button type="button" className="btn btn-ghost mt-5 w-full" onClick={() => escolher(null)} disabled={ocupado && msg?.tipo === "info"}>
              <ArrowLeft size={18} aria-hidden />
              Não sou eu: voltar à equipa
            </button>
          </div>
        </main>
      </div>
    );
  }

  // ---- A equipa da casa
  return (
    <div className="flex min-h-screen flex-col">
      {faixa}
      {cabecalho}
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6">
        <h1 className="font-display text-2xl font-bold tracking-tight">Quem vai entrar?</h1>
        <p className="mt-1 text-[15px] text-muted">Toque no seu nome e escreva o seu PIN.</p>
        {semRede && lista && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-divider px-4 py-3 text-sm" role="status">
            <WifiOff size={18} aria-hidden className="mt-0.5 shrink-0" />
            <p>
              <span className="font-semibold">Sem internet.</span> Entra quem já entrou neste aparelho com o PIN, com internet, nos últimos 3 dias. Os pedidos ficam guardados e seguem quando a ligação voltar; a conta fecha-se e a factura sai com internet.
            </p>
          </div>
        )}
        {avisoPin && (
          <p className="mt-4 rounded-xl bg-divider px-4 py-3 text-sm font-medium" role="status">{avisoPin}</p>
        )}
        {!lista ? (
          erroLista ? (
            <div className="card mt-6 p-5 text-center">
              <p className="text-sm font-medium text-danger" role="alert">{erroLista}</p>
              <button type="button" className="btn btn-ghost mt-4" onClick={carregar}><RefreshCw size={16} aria-hidden />Tentar de novo</button>
            </div>
          ) : (
            <p className="mt-10 text-center text-sm text-muted" role="status">A carregar a equipa…</p>
          )
        ) : lista.pessoas.length === 0 ? (
          <div className="card mt-6 p-5">
            <p className="text-[15px] font-semibold">Ainda ninguém tem PIN nesta casa.</p>
            <p className="mt-1 text-sm text-muted">
              Cada pessoa cria o seu PIN: entra com o email e a palavra-passe, toca em «O meu PIN» no cabeçalho e escolhe 4 algarismos. Depois aparece aqui.
            </p>
          </div>
        ) : (
          <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {lista.pessoas.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => escolher(p)}
                  className="card flex h-full min-h-36 w-full flex-col items-center justify-center gap-2.5 p-4 text-center transition hover:border-muted active:scale-[0.98]"
                >
                  <Iniciais texto={iniciais(p.nome)} />
                  <span className="line-clamp-2 text-[15px] leading-snug font-semibold">{p.nome}</span>
                  {bloqueios[p.id] && new Date(bloqueios[p.id]).getTime() > agora ? (
                    <span className="pill"><Lock size={12} aria-hidden />PIN bloqueado</span>
                  ) : semRede && !entraSemRede(p) ? (
                    <span className="pill"><WifiOff size={12} aria-hidden />Precisa de internet</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
        {erroLista && lista && <p className="mt-4 text-sm text-danger" role="alert">{erroLista}</p>}
        <div className="mt-8 border-t border-line pt-5">
          <button type="button" className="btn btn-ghost w-full sm:w-auto" onClick={onSenha}>
            <LogIn size={18} aria-hidden />
            Entrar com email e palavra-passe
          </button>
          <p className="hint max-w-xl">
            Para o gerente, para quem gere a empresa e para quem ainda não tem PIN. Quem não está na lista entra assim e cria o seu PIN em «O meu PIN».
          </p>
        </div>
      </main>
    </div>
  );
}
