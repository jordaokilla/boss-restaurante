"use client";
// Gestão › Aparelhos (activar a entrada com PIN num aparelho da casa, ver e mudar os aparelhos, registo) e o estado do
// PIN de cada pessoa em Gestão › Equipa (bloqueada, desbloquear, apagar o PIN). Tudo pelas funções restaurante.terminal_*
// e restaurante.pin_* (migrações restaurante_pin* do appbossao). Numa sessão aberta com o PIN a base só deixa ver
// (`so_leitura`): os botões não aparecem.
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Lock, MonitorSmartphone, Store } from "lucide-react";
import { mensagem, pinApi } from "@/lib/api";
import { podeMudarDeCasa } from "@/lib/casas";
import { hora } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { guardarTerminal } from "@/lib/terminal";
import type { Eu, ListaDeTerminais, PessoaDoPin, ResultadoPin, TerminalDaCasa } from "@/lib/tipos";
import { Carregar } from "@/components/Moldura";
import { Folha } from "@/components/Folha";
import { Erro, Interruptor } from "@/components/Interruptor";
import { BotaoCasa } from "@/components/EscolherCasa";

/** «hoje às 14h35», «12/12 às 09h10». */
function quando(iso: string | null | undefined): string {
  if (!iso) return "";
  const dia = (d: Date) => new Intl.DateTimeFormat("pt-AO", { day: "2-digit", month: "2-digit", timeZone: "Africa/Luanda" }).format(d);
  const d = new Date(iso);
  return `${dia(d) === dia(new Date()) ? "hoje" : dia(d)} às ${hora(iso)}`;
}
const futuro = (iso: string | null | undefined) => !!iso && new Date(iso).getTime() > Date.now();

const RESULTADO: Record<ResultadoPin, string> = {
  entrou: "Entrou",
  pin_errado: "PIN errado",
  pessoa_bloqueada: "Tentou com a entrada bloqueada",
  terminal_bloqueado: "Aparelho bloqueado",
  recusado: "Recusado (sem PIN ou sem acesso a esta casa)",
  sessao_falhou: "A sessão não abriu",
  limite: "Demasiadas entradas seguidas",
};
const ACCAO: Record<string, string> = {
  criado: "criou o PIN",
  mudado: "mudou o PIN",
  apagado: "PIN apagado",
  terminal_desligado: "aparelho desligado",
  desbloqueado: "desbloqueou",
  terminal_desbloqueado: "aparelho desbloqueado",
};

/** A lista dos aparelhos e da equipa com PIN, para os dois separadores. */
export function usePinDaEquipa() {
  const [dados, setDados] = useState<ListaDeTerminais | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    try {
      setDados(await pinApi.terminais());
      setErro(null);
    } catch (err) {
      setErro(mensagem(err));
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 0);
    return () => clearTimeout(t);
  }, [carregar]);
  return { dados, erro, carregar };
}

// ------------------------------------------------------------------ Equipa: o PIN de cada pessoa

/**
 * Em Gestão › Equipa, debaixo do nome: se a pessoa tem PIN, se está bloqueada (e até quando), e os botões para a
 * desbloquear ou apagar o PIN. O gerente não escolhe o PIN de ninguém: apaga-o e a pessoa cria um novo com a
 * palavra-passe, em «O meu PIN».
 */
export function EstadoPinDaPessoa({ p, soLeitura, onMudou }: { p: PessoaDoPin; soLeitura: boolean; onMudou: () => Promise<void> }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aApagar, setAApagar] = useState(false);
  const bloqueada = futuro(p.bloqueado_ate);

  async function correr(fn: () => Promise<unknown>) {
    setOcupado(true);
    setErro(null);
    try {
      await fn();
      await onMudou();
      setAApagar(false);
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }

  const podeDesbloquear = bloqueada && !p.bloqueio_fixo && p.desbloqueios_hoje < 3;
  return (
    <div className="mt-1.5 w-full space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {bloqueada ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger">
            <Lock size={12} aria-hidden />
            PIN bloqueado até {quando(p.bloqueado_ate)}
            {p.bloqueada_em > 1 ? ` · em ${p.bloqueada_em} aparelhos` : ""}
          </span>
        ) : p.tem_pin ? (
          <span className="pill"><KeyRound size={12} aria-hidden />Tem PIN</span>
        ) : (
          <span className="pill">Sem PIN</span>
        )}
        {!soLeitura && podeDesbloquear && (
          <button type="button" className="btn btn-primary btn-sm" disabled={ocupado} onClick={() => correr(() => pinApi.desbloquear(p.user_id))}>
            {ocupado ? "A desbloquear…" : "Desbloquear"}
          </button>
        )}
        {!soLeitura && p.tem_pin && p.pode_apagar && !aApagar && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => setAApagar(true)}>Apagar o PIN</button>
        )}
      </div>
      {bloqueada && p.bloqueio_fixo && (
        <p className="text-xs text-muted">Chegou ao limite de erros do dia: só se desbloqueia criando um PIN novo com a palavra-passe.</p>
      )}
      {bloqueada && !p.bloqueio_fixo && p.desbloqueios_hoje >= 3 && (
        <p className="text-xs text-muted">Já foi desbloqueada 3 vezes hoje. Para voltar a entrar, cria um PIN novo com a palavra-passe.</p>
      )}
      {aApagar && (
        <div className="rounded-xl border border-danger/40 bg-danger-soft p-3">
          <p className="text-sm text-ink">
            Apagar o PIN de {p.nome}? Deixa de entrar com o PIN até criar um novo com a palavra-passe, em «O meu PIN». As sessões abertas com o PIN terminam.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn btn-danger btn-sm" disabled={ocupado} onClick={() => correr(() => pinApi.apagar(p.user_id))}>{ocupado ? "A apagar…" : "Sim, apagar"}</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => setAApagar(false)}>Não</button>
          </div>
        </div>
      )}
      {erro && <p className="text-xs font-medium text-danger" role="alert">{erro}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ Aparelhos

function EsteAparelho({ eu, dados, onMudou }: { eu: Eu; dados: ListaDeTerminais; onMudou: () => Promise<void> }) {
  const { terminal, sair } = useSessao();
  const [nome, setNome] = useState("Balcão");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [activado, setActivado] = useState(false);
  const [aDesactivar, setADesactivar] = useState(false);
  const casa = eu.casa?.nome ?? eu.restaurante?.nome ?? eu.empresa ?? "o restaurante";
  const daqui = terminal ? dados.terminais.find((t) => t.id === terminal.id && !t.revogado_em) ?? null : null;

  async function activar() {
    setOcupado(true);
    setErro(null);
    try {
      const r = await pinApi.registar(nome.trim());
      guardarTerminal({ segredo: r.segredo, id: r.id, nome: r.nome, casa: r.casa });
      setActivado(true);
      await onMudou();
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }

  async function desactivar() {
    if (!terminal) return;
    setOcupado(true);
    setErro(null);
    try {
      if (daqui) await pinApi.desligar(daqui.id);
      guardarTerminal(null);
      setADesactivar(false);
      setActivado(false);
      await onMudou();
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="card p-5">
      <div className="flex items-start gap-3">
        <MonitorSmartphone size={22} aria-hidden className="mt-0.5 shrink-0 text-muted" />
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-bold">Este aparelho</h2>
          {terminal ? (
            <>
              <p className="mt-1 text-sm text-muted">
                {daqui
                  ? <>Está activado para a entrada com PIN como <strong className="text-ink">«{daqui.nome}»</strong>, em {terminal.casa ?? casa}. Ao sair, mostra a equipa da casa para cada pessoa entrar com o seu PIN.</>
                  : <>Está activado para a entrada com PIN em <strong className="text-ink">{terminal.casa ?? "outra casa"}</strong>. Para o gerir, entre nesse estabelecimento.</>}
              </p>
              {activado && (
                <p className="mt-3 flex items-start gap-2 rounded-xl bg-success-soft px-3 py-2.5 text-sm font-medium text-success" role="status">
                  <CheckCircle2 size={18} aria-hidden className="mt-0.5 shrink-0" />
                  Pronto. Saia da sua conta para a equipa poder entrar com o PIN neste aparelho.
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary" onClick={sair}>Sair e mostrar a entrada com PIN</button>
                {!dados.so_leitura && !aDesactivar && (
                  <button type="button" className="btn btn-ghost" onClick={() => setADesactivar(true)}>Desactivar neste aparelho</button>
                )}
              </div>
              {aDesactivar && (
                <div className="mt-3 rounded-xl border border-danger/40 bg-danger-soft p-3">
                  <p className="text-sm text-ink">
                    {daqui
                      ? "O aparelho deixa de aceitar o PIN e quem estiver a trabalhar nele com o PIN sai logo. Para voltar a usá-lo, active-o de novo."
                      : "Este aparelho esquece a entrada com PIN. Desligue-o também na lista do outro estabelecimento."}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" className="btn btn-danger btn-sm" disabled={ocupado} onClick={desactivar}>{ocupado ? "A desactivar…" : "Sim, desactivar"}</button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => setADesactivar(false)}>Não</button>
                  </div>
                </div>
              )}
            </>
          ) : dados.so_leitura ? (
            <p className="mt-1 text-sm text-muted">Para activar a entrada com PIN neste aparelho, entre com o email e a palavra-passe.</p>
          ) : (
            <form
              className="mt-1 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (nome.trim()) void activar();
              }}
            >
              <p className="text-sm text-muted">
                Num tablet ou telemóvel que fica na casa, a equipa entra a tocar no nome e a escrever um PIN de 4 algarismos, sem email nem palavra-passe.
                Com o PIN só se trabalha no restaurante, só nesta casa, e a pessoa sai sozinha quando deixa o aparelho parado.
              </p>
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-divider px-3 py-2.5 text-sm">
                <Store size={16} aria-hidden className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1">Estabelecimento: <strong>{casa}</strong></span>
                {podeMudarDeCasa(eu) && <BotaoCasa eu={eu} />}
              </div>
              <div>
                <label className="field-label" htmlFor="ap-nome">Nome deste aparelho</label>
                <input id="ap-nome" className="field" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} placeholder="Por exemplo «Balcão» ou «Tablet da sala»" />
                <p className="hint">Aparece no registo das entradas. Pode ter até 8 aparelhos ligados por estabelecimento.</p>
              </div>
              <Erro texto={erro} />
              <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={ocupado || !nome.trim()}>
                <KeyRound size={18} aria-hidden />
                {ocupado ? "A activar…" : "Activar a entrada por PIN neste aparelho"}
              </button>
            </form>
          )}
          {terminal && <Erro texto={erro} />}
        </div>
      </div>
    </section>
  );
}

function MudarAparelho({ t, onFechar, onMudou }: { t: TerminalDaCasa; onFechar: () => void; onMudou: () => Promise<void> }) {
  const [nome, setNome] = useState(t.nome);
  const [minutos, setMinutos] = useState(String(t.bloqueio_minutos));
  const [aposPedido, setAposPedido] = useState(t.bloquear_apos_pedido);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const n = Number.parseInt(minutos, 10);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setOcupado(true);
        setErro(null);
        try {
          await pinApi.mudar(t.id, nome.trim(), n, aposPedido);
          await onMudou();
          onFechar();
        } catch (err) {
          setErro(mensagem(err));
        } finally {
          setOcupado(false);
        }
      }}
    >
      <div>
        <label className="field-label" htmlFor="m-nome">Nome</label>
        <input id="m-nome" className="field" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} />
      </div>
      <div>
        <label className="field-label" htmlFor="m-min">Sair sozinho ao fim de (minutos sem uso)</label>
        <input id="m-min" className="field w-32" type="number" inputMode="numeric" min={1} max={60} value={minutos} onChange={(e) => setMinutos(e.target.value)} />
        <p className="hint">Entre 1 e 60. A pessoa volta a entrar com o PIN.</p>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-[15px] font-semibold">Sair depois de cada pedido</span>
          <span className="mt-0.5 block text-sm text-muted">Quando alguém envia um pedido para a cozinha ou o bar, o aparelho volta à equipa.</span>
        </span>
        <Interruptor ligado={aposPedido} rotulo="Sair depois de cada pedido" onMudar={setAposPedido} desligado={ocupado} />
      </div>
      <Erro texto={erro} />
      <button type="submit" className="btn btn-primary w-full" disabled={ocupado || !nome.trim() || !(n >= 1 && n <= 60)}>{ocupado ? "A guardar…" : "Guardar"}</button>
    </form>
  );
}

function ListaDeAparelhos({ dados, onMudou }: { dados: ListaDeTerminais; onMudou: () => Promise<void> }) {
  const { terminal } = useSessao();
  const [mudar, setMudar] = useState<TerminalDaCasa | null>(null);
  const [desligar, setDesligar] = useState<TerminalDaCasa | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const ligados = dados.terminais.filter((t) => !t.revogado_em);
  const desligados = dados.terminais.filter((t) => t.revogado_em);

  async function correr(fn: () => Promise<unknown>) {
    setOcupado(true);
    setErro(null);
    try {
      await fn();
      await onMudou();
      return true;
    } catch (err) {
      setErro(mensagem(err));
      return false;
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="font-display text-base font-bold">Aparelhos desta casa</h2>
      <Erro texto={erro} />
      {ligados.length === 0 ? (
        <p className="card p-4 text-sm text-muted">Ainda nenhum aparelho tem a entrada com PIN. Active este aparelho acima, ou entre como gerente no tablet da casa e active-o lá.</p>
      ) : (
        <ul className="card divide-y divide-divider px-4">
          {ligados.map((t) => {
            const bloqueado = futuro(t.bloqueado_ate);
            return (
              <li key={t.id} className="flex flex-wrap items-start justify-between gap-3 py-3.5">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[15px] font-semibold">{t.nome}</span>
                    {terminal?.id === t.id && <span className="pill">Este aparelho</span>}
                    {bloqueado && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger">
                        <Lock size={12} aria-hidden />Bloqueado até {quando(t.bloqueado_ate)}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {t.ultimo_uso_em ? `Último uso ${quando(t.ultimo_uso_em)}` : "Ainda não usado"}
                    {t.criado_por ? ` · activado por ${t.criado_por}` : ""}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    Sai sozinho ao fim de {t.bloqueio_minutos} min sem uso{t.bloquear_apos_pedido ? " e depois de cada pedido" : ""}
                  </span>
                  {bloqueado && t.bloqueio_fixo && <span className="mt-0.5 block text-xs text-muted">Chegou ao limite de erros do dia. Se continuar, desligue-o e active-o de novo.</span>}
                </span>
                {!dados.so_leitura && (
                  <span className="flex flex-wrap gap-2">
                    {bloqueado && !t.bloqueio_fixo && t.desbloqueios_hoje < 3 && (
                      <button type="button" className="btn btn-primary btn-sm" disabled={ocupado} onClick={() => correr(() => pinApi.desbloquearTerminal(t.id))}>Desbloquear</button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => setMudar(t)}>Mudar</button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => setDesligar(t)}>Desligar</button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {desligados.length > 0 && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer py-1 font-medium">
            {desligados.length === 1 ? "1 aparelho desligado" : `${desligados.length} aparelhos desligados`} nos últimos 30 dias
          </summary>
          <ul className="mt-1 max-h-60 space-y-0.5 overflow-y-auto">
            {desligados.map((t) => <li key={t.id}>{t.nome} · desligado {quando(t.revogado_em)}</li>)}
          </ul>
        </details>
      )}
      <Folha aberta={!!mudar} titulo={mudar ? `Aparelho «${mudar.nome}»` : ""} onFechar={() => setMudar(null)}>
        {mudar && <MudarAparelho t={mudar} onFechar={() => setMudar(null)} onMudou={onMudou} />}
      </Folha>
      <Folha aberta={!!desligar} titulo="Desligar o aparelho?" onFechar={() => setDesligar(null)}>
        {desligar && (
          <div className="space-y-4">
            <p className="text-[15px]">
              «{desligar.nome}» deixa logo de aceitar o PIN e quem estiver a trabalhar nele com o PIN sai. Para o voltar a usar, um gerente tem de o activar de novo nesse aparelho.
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                className="btn btn-danger"
                disabled={ocupado}
                onClick={async () => {
                  if (await correr(() => pinApi.desligar(desligar.id))) {
                    if (terminal?.id === desligar.id) guardarTerminal(null);
                    setDesligar(null);
                  }
                }}
              >
                {ocupado ? "A desligar…" : "Sim, desligar"}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setDesligar(null)}>Não</button>
            </div>
          </div>
        )}
      </Folha>
    </section>
  );
}

function Registo({ dados }: { dados: ListaDeTerminais }) {
  return (
    <details className="card p-4">
      <summary className="cursor-pointer font-display text-base font-bold">Registo das entradas e alterações</summary>
      <div className="mt-3 grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Entradas com PIN</h3>
          {dados.tentativas.length === 0 ? <p className="mt-1 text-sm text-muted">Ainda nada.</p> : (
            <ul className="mt-1 divide-y divide-divider text-sm">
              {dados.tentativas.map((a, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-x-3 py-2">
                  <span className={a.resultado === "entrou" ? "" : "font-medium text-danger"}>
                    {a.pessoa ?? "Pessoa desconhecida"} · {RESULTADO[a.resultado] ?? a.resultado}
                    {a.repeticoes > 1 ? ` (${a.repeticoes} vezes)` : ""}
                  </span>
                  <span className="text-xs text-muted">{a.terminal} · {quando(a.quando)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="text-sm font-semibold">PIN e aparelhos</h3>
          {dados.alteracoes.length + dados.desbloqueios.length === 0 ? <p className="mt-1 text-sm text-muted">Ainda nada.</p> : (
            <ul className="mt-1 divide-y divide-divider text-sm">
              {[...dados.alteracoes, ...dados.desbloqueios]
                .sort((a, b) => b.quando.localeCompare(a.quando))
                .map((g, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-x-3 py-2">
                    <span>
                      {g.accao === "terminal_desligado" || g.accao === "terminal_desbloqueado"
                        ? `«${g.terminal ?? "Aparelho"}» · ${ACCAO[g.accao]}`
                        : g.accao === "desbloqueado"
                          ? `${g.por ?? "Alguém"} desbloqueou ${g.pessoa ?? "uma pessoa"}`
                          : g.accao === "apagado" && g.por && g.por !== g.pessoa
                            ? `${g.por} apagou o PIN de ${g.pessoa ?? "uma pessoa"}`
                            : `${g.pessoa ?? "Uma pessoa"} ${ACCAO[g.accao] ?? g.accao}`}
                      {g.por && (g.accao === "terminal_desligado" || g.accao === "terminal_desbloqueado") ? ` por ${g.por}` : ""}
                    </span>
                    <span className="text-xs text-muted">{quando(g.quando)}</span>
                  </li>
                ))}
            </ul>
          )}
        </div>
      </div>
    </details>
  );
}

/** Gestão › Aparelhos. */
export function Aparelhos({ eu }: { eu: Eu }) {
  const { dados, erro, carregar } = usePinDaEquipa();
  if (!dados) return erro ? <Erro texto={erro} /> : <Carregar />;
  const bloqueados = dados.equipa.filter((p) => futuro(p.bloqueado_ate));
  return (
    <div className="max-w-3xl space-y-5">
      {dados.so_leitura && (
        <p className="rounded-xl bg-divider px-4 py-3 text-sm font-medium" role="status">
          Entrou com o PIN: aqui só se vê. Para activar, mudar ou desligar aparelhos e para desbloquear pessoas, entre com o email e a palavra-passe.
        </p>
      )}
      <EsteAparelho eu={eu} dados={dados} onMudou={carregar} />
      {bloqueados.length > 0 && (
        <p className="flex items-start gap-2 rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="status">
          <Lock size={16} aria-hidden className="mt-0.5 shrink-0" />
          {bloqueados.length === 1 ? `${bloqueados[0].nome} tem o PIN bloqueado.` : `${bloqueados.length} pessoas têm o PIN bloqueado.`} Desbloqueie em Gestão › Equipa.
        </p>
      )}
      <ListaDeAparelhos dados={dados} onMudou={carregar} />
      <Registo dados={dados} />
    </div>
  );
}
