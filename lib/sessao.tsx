"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, eFalhaDeRede, mensagem, PEDIDO_ENVIADO, PIN_TERMINOU, pinApi } from "./api";
import { esquecerEu, euGuardado, prepararSemRede } from "./semRede";
import { estaLigado, ouvirLigacao } from "./sem-rede/ligacao";
import { definirBilhetePin, supabaseConta } from "./supabase";
import { BASE_DE_TESTES } from "./config";
import { porta } from "./segundoFactor";
import { bilheteExpirado, esperaAteRenovar } from "./pinRegras";
import { guardarSessaoPin, guardarTerminal, marcarErro, ouvirTerminal, pin, sessaoPinGuardada, terminalGuardado, type SessaoPin, type TerminalGuardado } from "./terminal";
import type { Eu } from "./tipos";

type Estado =
  | { fase: "a_carregar" }
  | { fase: "sem_sessao" }
  | { fase: "erro"; erro: string }
  /** A conta tem segundo factor: falta o código (aplicação autenticadora ou SMS). */
  | { fase: "codigo"; userId: string; factorId?: string; smsPhone?: string }
  /** A conta é obrigada a ter segundo factor e ainda não o activou (faz-se em app.boss.ao). */
  | { fase: "activar_factor" }
  /** `pin`: a pessoa entrou com o PIN neste aparelho (só o restaurante, só esta casa). Nulo: entrou com a palavra-passe. */
  | { fase: "pronto"; eu: Eu; pin: SessaoPin | null; semRede?: boolean };

interface Sessao {
  estado: Estado;
  recarregar: () => Promise<void>;
  /** Sai neste aparelho. Com o PIN, termina a sessão no servidor e volta à equipa; o aparelho continua activado. */
  sair: () => Promise<void>;
  /** Começa a sessão de quem acabou de escrever o PIN certo. */
  entrarComPin: (s: SessaoPin) => Promise<void>;
  /** Este aparelho está activado para a entrada com PIN (terminal da casa). */
  terminal: TerminalGuardado | null;
  /** Porque é que a última sessão do PIN acabou (para o ecrã da equipa). */
  avisoPin: string | null;
  limparAvisoPin: () => void;
}

const Ctx = createContext<Sessao | null>(null);

const TERMINOU = "A sessão terminou. Entre de novo com o PIN.";

export function SessaoProvider({ children }: { children: React.ReactNode }) {
  const [estado, setEstado] = useState<Estado>({ fase: "a_carregar" });
  const [avisoPin, setAvisoPin] = useState<string | null>(null);
  const terminal = useSyncExternalStore(ouvirTerminal, terminalGuardado, () => null);

  /** Acaba a sessão do PIN neste separador. `noServidor`: avisa a base primeiro (Sair, bloqueio automático). */
  const acabarPin = useCallback(async (aviso: string | null, noServidor: boolean) => {
    if (!sessaoPinGuardada()) return;
    if (noServidor) await pinApi.terminarSessao().catch(() => undefined);
    guardarSessaoPin(null);
    definirBilhetePin(null);
    setAvisoPin(aviso);
    setEstado({ fase: "sem_sessao" });
  }, []);

  const recarregar = useCallback(async () => {
    const s = sessaoPinGuardada();
    if (s) {
      if (bilheteExpirado(s.bilhete, Date.now())) return acabarPin(TERMINOU, false);
      definirBilhetePin(s.bilhete.access_token);
      try {
        // A base confere tudo de novo: terminal ligado, turno, pessoa ainda na equipa e na casa do terminal.
        if (!(await pinApi.sessaoActual())) return acabarPin(TERMINOU, false);
        const eu = await api.eu();
        if (!eu) return acabarPin(TERMINOU, false);
        prepararSemRede(eu);
        setEstado({ fase: "pronto", eu, pin: s });
      } catch (err) {
        if (!sessaoPinGuardada()) return;
        // Sem internet: a sessão do PIN continua com a última ficha desta pessoa, enquanto o bilhete valer.
        const guardado = eFalhaDeRede(err) ? euGuardado(s.pessoa.id) : null;
        if (guardado) {
          prepararSemRede(guardado);
          return setEstado({ fase: "pronto", eu: guardado, pin: s, semRede: true });
        }
        const m = mensagem(err);
        // O bilhete já não vale (restaurante._pin_pre_request): volta à equipa.
        if (/sessão terminou|sessão do PIN terminou/i.test(m)) return acabarPin(TERMINOU, false);
        setEstado({ fase: "erro", erro: m });
      }
      return;
    }
    const { data } = await supabaseConta().auth.getSession();
    if (!data.session) {
      // Sem internet, uma sessão expirada não se renova: abre com a última ficha guardada, se for da mesma pessoa.
      const guardado = typeof navigator !== "undefined" && !navigator.onLine ? euGuardado(utilizadorGuardado()) : null;
      if (guardado) {
        prepararSemRede(guardado);
        return setEstado({ fase: "pronto", eu: guardado, pin: null, semRede: true });
      }
      return setEstado({ fase: "sem_sessao" });
    }
    try {
      // A base de testes não tem o segundo factor do BOSS; em produção falha fechada.
      if (!BASE_DE_TESTES) {
        const p = await porta(data.session.user.id);
        if (p.tipo === "codigo") return setEstado({ fase: "codigo", userId: data.session.user.id, factorId: p.factorId, smsPhone: p.smsPhone });
        if (p.tipo === "activar") return setEstado({ fase: "activar_factor" });
      }
      const eu = await api.eu();
      if (eu) prepararSemRede(eu);
      setEstado(eu ? { fase: "pronto", eu, pin: null } : { fase: "sem_sessao" });
    } catch (err) {
      // Sem internet: a última ficha desta pessoa guardada no aparelho (só depois de ter entrado com o segundo factor).
      const guardado = eFalhaDeRede(err) ? euGuardado(data.session.user.id) : null;
      if (guardado) {
        prepararSemRede(guardado);
        return setEstado({ fase: "pronto", eu: guardado, pin: null, semRede: true });
      }
      setEstado({ fase: "erro", erro: mensagem(err) });
    }
  }, [acabarPin]);

  useEffect(() => {
    const primeiro = setTimeout(recarregar, 0);
    const { data } = supabaseConta().auth.onAuthStateChange((evento) => {
      if (evento === "SIGNED_IN" || evento === "SIGNED_OUT") setTimeout(recarregar, 0);
    });
    return () => {
      clearTimeout(primeiro);
      data.subscription.unsubscribe();
    };
  }, [recarregar]);

  // Abriu sem internet: quando a ligação voltar, confirma a sessão e a ficha no servidor.
  const abriuSemRede = estado.fase === "pronto" && !!estado.semRede;
  useEffect(() => {
    if (!abriuSemRede) return;
    return ouvirLigacao((ligado) => { if (ligado) void recarregar(); });
  }, [abriuSemRede, recarregar]);

  const sair = useCallback(async () => {
    if (!estaLigado() && !window.confirm("Está sem internet: depois de sair, ninguém consegue entrar neste aparelho até a ligação voltar. Sair mesmo assim?")) return;
    if (sessaoPinGuardada()) return acabarPin(null, true);
    if (estado.fase === "pronto") esquecerEu(estado.eu.user_id);
    // Só neste aparelho: as sessões da pessoa noutros aparelhos continuam.
    await supabaseConta().auth.signOut({ scope: "local" });
    setEstado({ fase: "sem_sessao" });
  }, [acabarPin, estado]);

  const entrarComPin = useCallback(async (s: SessaoPin) => {
    // Uma conta com palavra-passe que tenha ficado aberta neste aparelho sai primeiro (só aqui).
    const { data } = await supabaseConta().auth.getSession();
    if (data.session) await supabaseConta().auth.signOut({ scope: "local" });
    marcarErro(s.pessoa.id, null);
    guardarSessaoPin(s);
    definirBilhetePin(s.bilhete.access_token);
    setAvisoPin(null);
    setEstado({ fase: "a_carregar" });
    await recarregar();
  }, [recarregar]);

  // ---- Com o PIN: renovar o bilhete, sair sozinho quando a pessoa pára, e depois de um pedido (se o terminal o pedir).
  const sessaoPin = estado.fase === "pronto" ? estado.pin : null;
  const bilhete = sessaoPin?.bilhete.access_token ?? null;
  const sessaoRef = useRef(sessaoPin);
  useEffect(() => {
    sessaoRef.current = sessaoPin;
  }, [sessaoPin]);

  useEffect(() => {
    if (!bilhete) return;
    let relogio: ReturnType<typeof setTimeout> | null = null;
    let parado = false;
    const tentar = async () => {
      const s = sessaoRef.current;
      const t = terminalGuardado();
      if (!s || !t || parado) return;
      try {
        const r = await pin.renovar(t, s.bilhete.access_token);
        if (parado) return;
        if (r.tipo === "sessao") {
          const nova: SessaoPin = { ...s, bilhete: r.bilhete };
          guardarSessaoPin(nova);
          definirBilhetePin(r.bilhete.access_token);
          setEstado((e) => (e.fase === "pronto" && e.pin ? { ...e, pin: nova } : e));
          return;
        }
        if (r.tipo === "terminal_invalido") {
          guardarTerminal(null);
          return void acabarPin("Este aparelho foi desligado da entrada com PIN. Peça ao gerente para o activar de novo.", false);
        }
        if (r.tipo === "terminada") return void acabarPin(TERMINOU, false);
      } catch {
        // sem rede: tenta de novo daqui a um minuto (o bilhete actual ainda vale)
      }
      if (bilheteExpirado(s.bilhete, Date.now())) return void acabarPin(TERMINOU, false);
      relogio = setTimeout(tentar, 60_000);
    };
    const s = sessaoRef.current;
    relogio = setTimeout(tentar, s ? esperaAteRenovar(s.bilhete, Date.now()) : 60_000);
    return () => {
      parado = true;
      if (relogio) clearTimeout(relogio);
    };
  }, [bilhete, acabarPin]);

  const temPin = !!sessaoPin;
  const minutos = sessaoPin?.bloqueio_minutos ?? 0;
  const aposPedido = sessaoPin?.bloquear_apos_pedido ?? false;
  useEffect(() => {
    if (!temPin) return;
    let ultimo = Date.now();
    const mexeu = () => {
      ultimo = Date.now();
    };
    const eventos = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
    eventos.forEach((e) => window.addEventListener(e, mexeu, { passive: true }));
    const relogio = setInterval(() => {
      const s = sessaoRef.current;
      if (!s) return;
      if (bilheteExpirado(s.bilhete, Date.now())) return void acabarPin(TERMINOU, false);
      if (minutos > 0 && Date.now() - ultimo > minutos * 60_000) {
        void acabarPin(`Saiu sozinho depois de ${minutos} ${minutos === 1 ? "minuto" : "minutos"} sem uso. Toque no seu nome para voltar.`, true);
      }
    }, 10_000);
    const terminou = () => void acabarPin("A sessão do PIN terminou no servidor. Entre de novo com o PIN.", false);
    let espera: ReturnType<typeof setTimeout> | null = null;
    const pedido = () => {
      if (!aposPedido) return;
      // Um momento para a pessoa ver que o pedido seguiu.
      espera = setTimeout(() => void acabarPin("Pedido enviado. A sessão fechou-se, como este aparelho pede.", true), 1500);
    };
    window.addEventListener(PIN_TERMINOU, terminou);
    window.addEventListener(PEDIDO_ENVIADO, pedido);
    return () => {
      eventos.forEach((e) => window.removeEventListener(e, mexeu));
      clearInterval(relogio);
      if (espera) clearTimeout(espera);
      window.removeEventListener(PIN_TERMINOU, terminou);
      window.removeEventListener(PEDIDO_ENVIADO, pedido);
    };
  }, [temPin, minutos, aposPedido, acabarPin]);

  const limparAvisoPin = useCallback(() => setAvisoPin(null), []);

  return (
    <Ctx.Provider value={{ estado, recarregar, sair, entrarComPin, terminal, avisoPin, limparAvisoPin }}>
      {children}
    </Ctx.Provider>
  );
}

/** O utilizador da sessão guardada no aparelho (sem a validar), para abrir sem internet. */
function utilizadorGuardado(): string | null {
  try {
    const s = JSON.parse(localStorage.getItem("boss-restaurante") ?? "null") as { user?: { id?: string } } | null;
    return s?.user?.id ?? null;
  } catch {
    return null;
  }
}

export function useSessao(): Sessao {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSessao fora do SessaoProvider");
  return v;
}
