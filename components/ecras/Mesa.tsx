"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ArrowLeft, MessageSquarePlus, Minus, Plus, Smartphone } from "lucide-react";
import { SEM_LIGACAO, api, mensagem } from "@/lib/api";
import { useAgora, useAoVivo } from "@/lib/aoVivo";
import { ESTADO_LINHA, FORMA, contaEsquecida, dia, hora, kz, nomeDoPedido, notaDoArtigo, quantidade, quando, textoEnviar } from "@/lib/formato";
import type { AnulacaoPedida, Categoria, Estacao, Eu, Linha, Pedido } from "@/lib/tipos";
import { Carregar, Moldura } from "@/components/Moldura";
import { Folha } from "@/components/Folha";
import { BotaoTalao } from "@/components/BotaoTalao";
import { BotaoConta, BotaoNaCaixa } from "@/components/ImprimirNaCaixa";
import { Miniatura } from "@/components/Miniatura";
import { CHAVES, comCopia, ouvirLocais, pedidoLocal } from "@/lib/semRede";
import { useLigacao } from "@/lib/sem-rede/react";
import { MesaSemRede } from "./MesaSemRede";

const COR_ESTADO: Record<Linha["estado"], string> = {
  por_confirmar: "text-accent-text",
  por_enviar: "text-accent-text",
  enviado: "text-muted",
  a_preparar: "text-muted",
  pronto: "text-success",
  servido: "text-muted",
  anulado: "text-danger",
};

function EditarLinha({ linha, gerente, caixa, estacoes, pedida, onFeito, onFechar }: { linha: Linha; gerente: boolean; caixa: boolean; estacoes: Estacao[]; pedida: AnulacaoPedida | null; onFeito: () => void; onFechar: () => void }) {
  const agora = useAgora();
  // Por enviar: a quantidade do artigo. Já enviado: quantas unidades anular (todas, por omissão).
  const [qtd, setQtd] = useState(linha.quantidade);
  const [nota, setNota] = useState(linha.nota ?? "");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function correr(fn: () => Promise<unknown>) {
    setOcupado(true);
    setErro(null);
    try {
      await fn();
      onFeito();
      onFechar();
    } catch (err) {
      setErro(mensagem(err));
      setOcupado(false);
    }
  }

  if (linha.estado === "por_enviar") {
    return (
      <div className="space-y-4">
        <div>
          <span className="field-label" id="q-rotulo">Quantidade</span>
          <div className="inline-flex items-center rounded-xl border border-line" role="group" aria-labelledby="q-rotulo">
            <button type="button" className="flex h-12 w-12 items-center justify-center disabled:opacity-30" onClick={() => setQtd((q) => Math.max(1, q - 1))} disabled={qtd <= 1} aria-label="Menos um"><Minus size={18} /></button>
            <output className="w-12 text-center font-display text-lg font-bold">{quantidade(qtd)}</output>
            <button type="button" className="flex h-12 w-12 items-center justify-center" onClick={() => setQtd((q) => Math.min(99, q + 1))} aria-label="Mais um"><Plus size={18} /></button>
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="l-nota">{notaDoArtigo(linha.estacao_id, estacoes).rotulo}</label>
          <input id="l-nota" className="field" placeholder={notaDoArtigo(linha.estacao_id, estacoes).exemplo} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={200} />
        </div>
        {erro && <p className="text-sm font-medium text-danger" role="alert">{erro}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn btn-danger" disabled={ocupado} onClick={() => correr(() => api.alterarLinha(linha.id, 0))}>Tirar do pedido</button>
          <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => correr(() => api.alterarLinha(linha.id, qtd, nota))}>Guardar</button>
        </div>
      </div>
    );
  }

  // Depois de enviado, só o gerente anula. O empregado pede a anulação, com o motivo, e o gerente ou o caixa (chefe de sala)
  // aprova; o pedido do caixa vai só para o gerente. Até alguém aprovar, o artigo continua na conta (é assim que se fecha a
  // porta a «servir, anular e cobrar na mesma»).
  const anulavel = linha.estado !== "por_confirmar" && linha.facturada === 0;
  const maximo = linha.quantidade;
  const porEntregar = (linha.estado === "enviado" || linha.estado === "a_preparar" || linha.estado === "pronto") && linha.facturada < linha.quantidade;
  return (
    <div className="space-y-4">
      <p className="text-[15px] text-muted">
        {quantidade(linha.quantidade)} × {linha.nome} {linha.estado === "por_confirmar" ? "foi pedido pelo cliente" : linha.estado === "servido" ? "já foi servido" : linha.estado === "pronto" ? "está pronto" : linha.estado === "a_preparar" ? "está a ser preparado" : "já foi enviado"}.
        {anulavel && !gerente && !pedida && (caixa ? " Para o anular, peça ao gerente: o artigo fica na conta até ele aprovar." : " Para o anular, peça ao gerente ou ao caixa: o artigo fica na conta até um deles aprovar.")}
      </p>
      {(linha.pronto_em || linha.servido_em) && (
        <ul className="space-y-0.5 text-sm text-muted">
          {linha.pronto_em && <li>Pronto {quando(linha.pronto_em, agora)}{linha.pronto_por_nome ? `, marcado por ${linha.pronto_por_nome}` : ""}.</li>}
          {linha.servido_em && <li>Servido {quando(linha.servido_em, agora)}{linha.servido_por_nome ? `, marcado por ${linha.servido_por_nome}` : ""}.</li>}
        </ul>
      )}
      {porEntregar && (
        <button type="button" className="btn btn-strong w-full" disabled={ocupado} onClick={() => correr(() => api.avancar([linha.id], "servido"))}>
          Já foi à mesa: marcar como servido
        </button>
      )}
      {pedida && (
        <div className="rounded-xl border border-line bg-accent-soft px-4 py-3 text-sm" role="status">
          <p className="font-semibold text-accent-text">Anulação pedida{pedida.por ? ` por ${pedida.por}` : ""} às {hora(pedida.em)}</p>
          <p className="mt-0.5 text-ink">{quantidade(pedida.quantidade)} × {pedida.nome} · {pedida.motivo}</p>
          {podeDecidir(pedida, gerente, caixa) ? (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => correr(() => decidir(pedida.id, false))}>Recusar</button>
              <button type="button" className="btn btn-danger btn-sm" disabled={ocupado} onClick={() => correr(() => decidir(pedida.id, true))}>Aprovar e anular</button>
            </div>
          ) : (
            <p className="mt-1 text-muted">{aEsperaDe(pedida)}</p>
          )}
        </div>
      )}
      {anulavel && !pedida && (
        <>
          {maximo > 1 && (
            <div>
              <span className="field-label" id="a-rotulo">Quantas unidades anular</span>
              <div className="inline-flex items-center rounded-xl border border-line" role="group" aria-labelledby="a-rotulo">
                <button type="button" className="flex h-12 w-12 items-center justify-center disabled:opacity-30" onClick={() => setQtd((q) => Math.max(1, q - 1))} disabled={qtd <= 1} aria-label="Menos uma"><Minus size={18} /></button>
                <output className="w-12 text-center font-display text-lg font-bold">{quantidade(qtd)}</output>
                <button type="button" className="flex h-12 w-12 items-center justify-center disabled:opacity-30" onClick={() => setQtd((q) => Math.min(maximo, q + 1))} disabled={qtd >= maximo} aria-label="Mais uma"><Plus size={18} /></button>
              </div>
            </div>
          )}
          <div>
            <label className="field-label" htmlFor="l-motivo">Motivo da anulação</label>
            <input id="l-motivo" className="field" placeholder="Cliente desistiu, erro no pedido…" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={200} />
            <p className="hint">{gerente ? "Fica registado com o seu nome." : caixa ? "O pedido segue para o gerente com o seu nome." : "O pedido segue para o gerente ou o caixa com o seu nome."}{gerente && linha.estado !== "enviado" ? " A estação recebe o aviso de que foi anulado." : ""}</p>
          </div>
          {erro && <p className="text-sm font-medium text-danger" role="alert">{erro}</p>}
          <button
            type="button"
            className="btn btn-danger w-full"
            disabled={ocupado || motivo.trim().length < 3}
            onClick={() => correr(() => (gerente ? api.anularLinha(linha.id, motivo, qtd) : api.anulacaoPedir(linha.id, motivo, qtd)))}
          >
            {gerente ? (qtd < maximo ? `Anular ${quantidade(qtd)} de ${quantidade(maximo)}` : "Anular este artigo") : caixa ? "Pedir ao gerente para anular" : "Pedir para anular"}
          </button>
        </>
      )}
      {pedida && erro && <p className="text-sm font-medium text-danger" role="alert">{erro}</p>}
    </div>
  );
}

/** O gerente decide todos os pedidos; o caixa (chefe de sala) só os dos empregados, nunca os seus nem os de outro caixa. */
function podeDecidir(a: AnulacaoPedida, gerente: boolean, caixa: boolean): boolean {
  return gerente || (caixa && !a.so_gerente);
}

function aEsperaDe(a: AnulacaoPedida): string {
  return a.so_gerente ? "À espera do gerente." : "À espera do gerente ou do caixa.";
}

/** Aprova ou recusa um pedido de anulação; quando a conta já foi paga entretanto, diz o que fazer. */
async function decidir(id: string, aceitar: boolean): Promise<void> {
  const r = await api.anulacaoDecidir(id, aceitar);
  if (r.mensagem) throw new Error(r.mensagem);
}

/** Os pedidos de anulação desta conta: o gerente (e o caixa, nos dos empregados) decide aqui; os outros vêem que estão à espera. */
function AnulacoesPorDecidir({ pedidas, gerente, caixa, ocupado, correr }: { pedidas: AnulacaoPedida[]; gerente: boolean; caixa: boolean; ocupado: boolean; correr: (fn: () => Promise<unknown>) => void }) {
  if (pedidas.length === 0) return null;
  const decide = pedidas.some((a) => podeDecidir(a, gerente, caixa));
  return (
    <section className="rounded-2xl border border-line bg-accent-soft p-4" aria-label="Anulações por aprovar">
      <p className="font-display text-[15px] font-bold text-accent-text">
        {decide ? (pedidas.length === 1 ? "1 anulação por aprovar" : `${pedidas.length} anulações por aprovar`) : (pedidas.length === 1 ? "1 anulação à espera de aprovação" : `${pedidas.length} anulações à espera de aprovação`)}
      </p>
      <ul className="mt-2 divide-y divide-divider">
        {pedidas.map((a) => (
          <li key={a.id} className="py-2.5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="block font-medium">{quantidade(a.quantidade)} × {a.nome}</span>
                <span className="block text-muted">{a.motivo}{a.por ? ` · ${a.por}` : ""} · {hora(a.em)}</span>
              </span>
              <span className="shrink-0 text-muted">{kz(a.valor)}</span>
            </div>
            {podeDecidir(a, gerente, caixa) ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => correr(() => decidir(a.id, false))}>Recusar</button>
                <button type="button" className="btn btn-danger btn-sm" disabled={ocupado} onClick={() => correr(() => decidir(a.id, true))}>Aprovar e anular</button>
              </div>
            ) : (
              <p className="mt-1 text-xs text-muted">{aEsperaDe(a)}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A nota de um artigo que o cliente pediu pelo telemóvel, antes de o empregado confirmar: ele combina com o cliente à mesa
 * («mal ou bem passada?») e junta-o aqui. Só muda a nota; a quantidade e o preço ficam como o cliente pediu.
 */
function NotaAntesDeEnviar({ linha, estacoes, onFeito, onFechar }: { linha: Linha; estacoes: Estacao[]; onFeito: () => void; onFechar: () => void }) {
  const [nota, setNota] = useState(linha.nota ?? "");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const { rotulo, exemplo } = notaDoArtigo(linha.estacao_id, estacoes);
  const mudou = nota.trim() !== (linha.nota ?? "").trim();

  async function guardar() {
    setOcupado(true);
    setErro(null);
    try {
      await api.notaLinha(linha.id, nota);
      onFeito();
      onFechar();
    } catch (err) {
      setErro(mensagem(err));
      setOcupado(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (mudou) void guardar(); }}>
      <p className="text-[15px] text-muted">{quantidade(linha.quantidade)} × {linha.nome}, pedido pelo cliente.</p>
      <div>
        <label className="field-label" htmlFor="n-nota">{rotulo}</label>
        <input id="n-nota" className="field" placeholder={exemplo} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={200} autoComplete="off" autoFocus />
        <p className="hint">{linha.nota ? "Esta é a nota que o cliente escreveu. Junte o que combinou com ele ou corrija-a." : "Escreva o que combinou com o cliente."} Segue com o artigo quando confirmar o pedido.</p>
      </div>
      {erro && <p className="text-sm font-medium text-danger" role="alert">{erro}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn btn-ghost" disabled={ocupado} onClick={onFechar}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={ocupado || !mudou}>{ocupado ? "A guardar…" : "Guardar nota"}</button>
      </div>
    </form>
  );
}

/** As facturas de um pedido com contas separadas, cada uma com o seu talão. */
function FacturasDoPedido({ pedido, largura }: { pedido: Pedido; largura: 58 | 80 }) {
  return (
    <ul className="mt-3 divide-y divide-divider rounded-xl border border-line px-3.5">
      {pedido.facturas.map((f) => (
        <li key={f.id} className="flex items-center justify-between gap-3 py-2.5">
          <span className="min-w-0 text-sm"><span className="font-mono">{f.numero}</span> · {kz(f.total)}</span>
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            <BotaoTalao factura={f.id} largura={largura} className="btn btn-ghost btn-sm" texto="Talão" />
            <BotaoNaCaixa pedido={pedido.id} factura={f.id} texto="Na caixa" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Mesa({ eu }: { eu: Eu }) {
  const id = useSearchParams().get("p") ?? "";
  const router = useRouter();
  const agora = useAgora();
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [menu, setMenu] = useState<Categoria[] | null>(null);
  const [categoria, setCategoria] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aEditar, setAEditar] = useState<Linha | null>(null);
  const [aRecusar, setARecusar] = useState(false);
  const [aNotar, setANotar] = useState<Linha | null>(null);
  const largura = eu.restaurante?.largura_talao ?? 80;

  const carregar = useCallback(async () => {
    if (!id) return;
    try {
      // Guarda a cópia do pedido, para a mesa se ver neste aparelho se a internet cair.
      setPedido((await comCopia(CHAVES.pedido(id), () => api.pedido(id))).dados);
      // Uma falha momentânea (por exemplo, numa actualização ao vivo) não deixa a faixa vermelha para sempre.
      setErro((e) => (e === SEM_LIGACAO ? null : e));
    } catch (err) {
      setErro(mensagem(err));
    }
  }, [id]);
  useEffect(() => {
    const t = setTimeout(() => {
      carregar();
      comCopia(CHAVES.menu, api.menu).then((r) => setMenu(r.dados)).catch((err) => setErro(mensagem(err)));
    }, 0);
    return () => clearTimeout(t);
  }, [carregar]);
  useAoVivo(eu.company_id, carregar);

  const correr = useCallback(async (fn: () => Promise<unknown>) => {
    setOcupado(true);
    setErro(null);
    try {
      await fn();
      await carregar();
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }, [carregar]);

  const linhas = useMemo(() => pedido?.linhas ?? [], [pedido]);
  const doCliente = linhas.filter((l) => l.estado === "por_confirmar");
  const activas = linhas.filter((l) => l.estado !== "por_confirmar" && l.estado !== "anulado");
  const prontas = linhas.filter((l) => l.estado === "pronto");
  // Enviados e ainda não servidos nem pagos: numa mesa, a conta só fecha depois de irem todos à mesa (ou de se anularem).
  const porEntregar = linhas.filter((l) => (l.estado === "enviado" || l.estado === "a_preparar" || l.estado === "pronto") && l.facturada < l.quantidade);
  const naoProntas = porEntregar.filter((l) => l.estado !== "pronto");
  const anuladas = linhas.filter((l) => l.estado === "anulado" && l.origem === "equipa");
  const pedidas = pedido?.anulacoes ?? [];

  if (!id) return <p className="text-muted">Pedido em falta.</p>;
  if (!pedido && erro) {
    return (
      <div className="card p-5" role="alert">
        <p>{erro}</p>
        <Link href="/sala" className="btn btn-ghost btn-sm mt-3">Voltar à sala</Link>
      </div>
    );
  }
  if (!pedido) return <Carregar />;

  const emCurso = pedido.estado === "aberto" || pedido.estado === "conta_pedida";
  const vazio = linhas.every((l) => l.estado === "anulado" || l.estado === "por_enviar" || l.estado === "por_confirmar");
  const cat = menu?.find((c) => c.id === categoria) ?? menu?.[0];
  // Só se reserva o lugar da fotografia quando algum artigo da categoria a tem; sem fotos, os botões ficam como antes.
  const comFotos = !!cat?.itens.some((a) => a.foto);
  const faltaEntregar = pedido.tipo === "mesa" ? porEntregar.length : 0;
  // Com artigos por entregar a Conta abre na mesma: aí só as facturas separadas (do que já foi servido) ficam disponíveis.
  const podeFechar = pedido.total > 0 && pedido.por_enviar === 0 && pedido.por_confirmar === 0;
  const podePedirConta = pedido.total > 0 && pedido.por_enviar === 0 && pedido.por_confirmar === 0;

  return (
    <div className="space-y-4 pb-28">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Link href="/sala" className="btn btn-ghost btn-sm mt-0.5 px-2" aria-label="Voltar à sala"><ArrowLeft size={18} /></Link>
          <div>
            <h1 className="h-title">{nomeDoPedido(pedido)}</h1>
            <p className="text-sm text-muted">
              {pedido.pessoas ? `${pedido.pessoas} pessoas · ` : ""}aberta {quando(pedido.aberto_em, agora)}
            </p>
            {emCurso && contaEsquecida(pedido.aberto_em, agora) && (
              <p className="mt-1 rounded-lg bg-danger-soft px-2.5 py-1 text-sm font-bold text-danger" role="alert">
                Esta conta está aberta desde {dia(pedido.aberto_em)}. Sirva ou anule o que falta e feche-a.
              </p>
            )}
            {pedido.estado === "conta_pedida" && (
              <p className="mt-1 inline-block rounded-lg bg-accent-soft px-2.5 py-1 text-sm font-bold text-accent-text" role="status">O cliente pediu a conta</p>
            )}
            {emCurso && pedido.codigo_visita && (
              <div className="mt-1 text-sm">
                <p>
                  Código para o cliente pedir pelo telemóvel: <strong className="font-display text-base tracking-[0.2em]">{pedido.codigo_visita}</strong>
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-muted">
                  <span>{!pedido.telemoveis ? "Nenhum telemóvel entrou ainda." : pedido.telemoveis === 1 ? "1 telemóvel entrou nesta mesa." : `${pedido.telemoveis} telemóveis entraram nesta mesa.`}</span>
                  <button
                    type="button"
                    className="font-semibold text-ink underline underline-offset-2 disabled:opacity-50"
                    disabled={ocupado}
                    onClick={() => {
                      if (!window.confirm("Mudar o código desta mesa? Os telemóveis que entraram deixam de poder pedir. Dê o código novo só a quem está sentado nesta mesa.")) return;
                      void correr(() => api.codigoNovo(pedido.id));
                    }}
                  >
                    Mudar o código
                  </button>
                </p>
                {pedido.codigo_fechado && (
                  <p className="mt-1 rounded-lg bg-danger-soft px-3 py-2 font-medium text-danger" role="alert">
                    Alguém tentou entrar nesta mesa com códigos errados. Mude o código e dê o novo só a quem está sentado aqui.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
        <span className="pill text-sm">{kz(pedido.total)}</span>
      </div>

      {emCurso && pedido.total > 0 && (
        <div className="flex flex-wrap items-start gap-2" aria-label="Imprimir a conta antes de pagar">
          <BotaoConta eu={eu} pedido={pedido.id} />
          <BotaoNaCaixa pedido={pedido.id} texto="Imprimir a conta na caixa" />
        </div>
      )}

      {!emCurso && (
        <div className="card p-5">
          <p className="font-display font-bold">
            {pedido.estado !== "fechado" ? "Pedido anulado" : pedido.facturas.length === 1 ? `Conta fechada · ${pedido.facturas[0].numero}` : `Conta fechada · ${pedido.facturas.length} facturas`}
          </p>
          {pedido.estado === "fechado" && pedido.facturas.length === 1 && pedido.pagamentos.length > 0 && (
            <p className="mt-1 text-sm text-muted">
              {pedido.pagamentos.length === 1
                ? `Pago em ${FORMA[pedido.pagamentos[0].forma]}.`
                : `Dividida por ${pedido.pagamentos.length}: ${pedido.pagamentos.map((g) => `${FORMA[g.forma]} ${kz(g.valor)}`).join(" · ")}.`}
            </p>
          )}
          {pedido.estado === "fechado" && pedido.facturas.length > 1 && <FacturasDoPedido pedido={pedido} largura={largura} />}
          <div className="mt-3 flex flex-wrap items-start gap-2">
            {pedido.estado === "fechado" && pedido.facturas.length === 1 && <div><BotaoTalao factura={pedido.facturas[0].id} largura={largura} className="btn btn-primary btn-sm" /></div>}
            {pedido.estado === "fechado" && pedido.facturas.length === 1 && <BotaoNaCaixa pedido={pedido.id} factura={pedido.facturas[0].id} texto="Imprimir o talão na caixa" />}
            <Link href="/sala" className="btn btn-ghost btn-sm">Voltar à sala</Link>
          </div>
        </div>
      )}

      {emCurso && pedido.facturas.length > 0 && (
        <div className="card p-5">
          <p className="font-display font-bold">Já pago · {kz(pedido.pago)}</p>
          <p className="mt-1 text-sm text-muted">Falta pagar {kz(pedido.total)}.</p>
          <FacturasDoPedido pedido={pedido} largura={largura} />
        </div>
      )}

      {erro && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{erro}</p>}

      {emCurso && pedido.chamada_em && pedido.estado !== "conta_pedida" && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-strong px-4 py-3 text-on-strong">
          <p className="font-display text-[15px] font-bold">O cliente chamou o empregado</p>
          <button type="button" className="btn btn-primary btn-sm" disabled={ocupado} onClick={() => correr(() => api.atenderChamada(pedido.id))}>Já fui</button>
        </div>
      )}

      {emCurso && <AnulacoesPorDecidir pedidas={pedidas} gerente={eu.papel === "gerente"} caixa={eu.papel === "empregado" && !!eu.caixa} ocupado={ocupado} correr={correr} />}

      {emCurso && doCliente.length > 0 && (
        <section className="rounded-2xl bg-strong p-4 text-on-strong" aria-label="Pedido do cliente por confirmar">
          <p className="flex items-center gap-2 font-display text-[15px] font-bold"><Smartphone size={17} aria-hidden />Pedido do cliente por confirmar</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {doCliente.map((l) => (
              <li key={l.id} className="flex items-start justify-between gap-3">
                <span className="min-w-0 pt-2.5">{quantidade(l.quantidade)} × {l.nome}{l.nota && <span className="block text-xs break-words text-accent">{l.nota}</span>}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="opacity-80">{kz(l.preco * l.quantidade)}</span>
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-on-strong/30 px-3 text-xs font-semibold disabled:opacity-50"
                    disabled={ocupado}
                    onClick={() => setANotar(l)}
                    aria-label={`${l.nota ? "Mudar a nota de" : "Juntar uma nota a"} ${l.nome}`}
                  >
                    <MessageSquarePlus size={14} aria-hidden />Nota
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {aRecusar ? (
              <>
                <button type="button" className="btn btn-sm border border-white/25 bg-transparent" disabled={ocupado} onClick={() => setARecusar(false)}>Não, voltar</button>
                <button type="button" className="btn btn-sm bg-danger text-white" disabled={ocupado} onClick={() => { setARecusar(false); void correr(() => api.responderCliente(pedido.id, false)); }}>Sim, recusar o pedido</button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-sm border border-white/25 bg-transparent" disabled={ocupado} onClick={() => setARecusar(true)}>Recusar</button>
                <button type="button" className="btn btn-primary btn-sm" disabled={ocupado} onClick={() => correr(() => api.responderCliente(pedido.id, true))}>Confirmar e enviar</button>
              </>
            )}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
        {emCurso && pedido.estado === "aberto" && (
          <section aria-label="Menu" className="min-w-0 space-y-3">
            {!menu ? <Carregar texto="A carregar o menu…" /> : menu.length === 0 ? (
              <div className="card p-5 text-[15px] text-muted">O menu está vazio. {eu.papel === "gerente" ? "Monte-o em Gestão › Menu." : "Peça ao gerente para o montar."}</div>
            ) : (
              <>
                <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Categorias">
                  {menu.map((c) => (
                    <button key={c.id} type="button" role="tab" aria-selected={c.id === cat?.id} onClick={() => setCategoria(c.id)} className={`tab ${c.id === cat?.id ? "tab-on" : ""}`}>{c.nome}</button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {cat?.itens.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      disabled={ocupado || a.esgotado}
                      onClick={() => correr(() => api.adicionar(pedido.id, a.id, 1))}
                      className="card flex min-h-[72px] items-center gap-2.5 p-2.5 text-left transition hover:border-muted active:scale-[0.98] disabled:opacity-50"
                    >
                      <Miniatura src={a.foto} tamanho={44} reservar={comFotos} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm leading-tight font-semibold break-words">{a.nome}</span>
                        <span className="mt-1 block text-xs text-muted">{a.esgotado ? "Esgotado" : kz(a.preco)}</span>
                      </span>
                    </button>
                  ))}
                </div>
                {cat && cat.itens.length === 0 && <p className="text-sm text-muted">Esta categoria ainda não tem artigos.</p>}
              </>
            )}
          </section>
        )}

        <section aria-label="Pedido" className="min-w-0 space-y-3">
          {activas.length === 0 ? (
            emCurso && <p className="card p-5 text-[15px] text-muted">Ainda não há artigos neste pedido. Toque num artigo do menu para o acrescentar.</p>
          ) : (
            <ul className="card divide-y divide-divider px-4">
              {activas.map((l) => (
                <li key={l.id}>
                  <button type="button" disabled={!emCurso} onClick={() => setAEditar(l)} className="flex w-full items-start justify-between gap-3 py-3 text-left">
                    <span className="min-w-0">
                      <span className="block text-[15px] font-medium">{quantidade(l.quantidade)} × {l.nome}</span>
                      {l.nota && <span className="block text-xs text-muted">{l.nota}</span>}
                      {l.origem === "cliente" && <span className="block text-xs text-muted">Pedido pelo cliente</span>}
                      {emCurso && pedidas.some((a) => a.linha === l.id) && <span className="block text-xs font-semibold text-accent-text">Anulação pedida, à espera de aprovação</span>}
                      {emCurso && l.facturada > 0 && <span className="block text-xs font-semibold text-success">{l.facturada >= l.quantidade ? "Já pago" : `${quantidade(l.facturada)} de ${quantidade(l.quantidade)} já pagos`}</span>}
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={`block text-xs font-bold ${COR_ESTADO[l.estado]}`}>{ESTADO_LINHA[l.estado]}</span>
                      <span className="block text-xs text-muted">{kz(l.preco * l.quantidade)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {emCurso && prontas.length > 0 && (
            <button type="button" className="btn btn-ghost w-full" disabled={ocupado} onClick={() => correr(() => api.avancar(prontas.map((l) => l.id), "servido"))}>
              Marcar {prontas.length === 1 ? "1 artigo pronto como servido" : `${prontas.length} artigos prontos como servidos`}
            </button>
          )}
          {emCurso && faltaEntregar > 0 && (
            <div className="rounded-2xl border border-line bg-surface p-4" role="status">
              <p className="text-[15px] font-semibold">{faltaEntregar === 1 ? "Falta entregar 1 artigo" : `Faltam entregar ${faltaEntregar} artigos`}</p>
              <p className="mt-1 text-sm text-muted">
                A conta inteira só fecha depois de tudo servido; nas facturas separadas, quem já foi servido pode pagar já. Se o cliente já não quer algum artigo, toque nele {eu.papel === "gerente" ? "e anule-o" : eu.caixa ? "e peça ao gerente para o anular" : "e peça a anulação ao gerente ou ao caixa"}.
              </p>
              {naoProntas.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm mt-3 w-full"
                  disabled={ocupado}
                  onClick={() => {
                    const nomes = naoProntas.map((l) => `${quantidade(l.quantidade - l.facturada)} × ${l.nome}`).join("\n");
                    if (!window.confirm(`A estação ainda não marcou estes artigos como prontos:\n\n${nomes}\n\nJá foram todos à mesa?`)) return;
                    void correr(() => api.avancar(porEntregar.map((l) => l.id), "servido"));
                  }}
                >
                  Já foi tudo à mesa: marcar {faltaEntregar === 1 ? "como servido" : `os ${faltaEntregar} como servidos`}
                </button>
              )}
            </div>
          )}
          {anuladas.length > 0 && (
            <details className="text-sm text-muted">
              <summary className="cursor-pointer">{anuladas.length === 1 ? "1 artigo anulado" : `${anuladas.length} artigos anulados`}</summary>
              <ul className="mt-2 space-y-1">
                {anuladas.map((l) => <li key={l.id}>{quantidade(l.quantidade)} × {l.nome} · {l.anulado_motivo}</li>)}
              </ul>
            </details>
          )}
          {emCurso && vazio && pedido.por_confirmar === 0 && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => correr(async () => { await api.cancelarPedido(pedido.id); router.push("/sala"); })}>
              {pedido.tipo === "mesa" ? "Fechar a mesa sem consumo" : "Cancelar esta venda"}
            </button>
          )}
        </section>
      </div>

      {emCurso && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur">
          <div className="container-x grid grid-cols-2 gap-2 py-3">
            {pedido.por_enviar > 0 ? (
              <>
                <span className="self-center text-sm text-muted">{pedido.por_enviar === 1 ? "1 artigo por enviar" : `${pedido.por_enviar} artigos por enviar`}</span>
                <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => correr(() => api.enviar(pedido.id))}>{textoEnviar(linhas.filter((l) => l.estado === "por_enviar").map((l) => l.estacao_id), eu.estacoes)}</button>
              </>
            ) : (
              <>
                {pedido.estado === "aberto" && pedido.tipo === "mesa" ? (
                  <button type="button" className="btn btn-ghost" disabled={ocupado || !podePedirConta} onClick={() => correr(() => api.pedirConta(pedido.id))}>Pedir conta</button>
                ) : <span />}
                <button type="button" className="btn btn-strong" disabled={ocupado || !podeFechar} onClick={() => router.push(`/conta?p=${pedido.id}`)}>Fechar conta · {kz(pedido.total)}</button>
              </>
            )}
          </div>
        </div>
      )}

      <Folha aberta={!!aNotar} titulo={aNotar ? aNotar.nome : ""} onFechar={() => setANotar(null)}>
        {aNotar && <NotaAntesDeEnviar key={aNotar.id} linha={aNotar} estacoes={eu.estacoes} onFeito={carregar} onFechar={() => setANotar(null)} />}
      </Folha>

      <Folha aberta={!!aEditar} titulo={aEditar ? aEditar.nome : ""} onFechar={() => setAEditar(null)}>
        {aEditar && <EditarLinha key={aEditar.id} linha={aEditar} gerente={eu.papel === "gerente"} caixa={eu.papel === "empregado" && !!eu.caixa} estacoes={eu.estacoes} pedida={pedidas.find((a) => a.linha === aEditar.id) ?? null} onFeito={carregar} onFechar={() => setAEditar(null)} />}
      </Folha>
    </div>
  );
}

/**
 * Um ecrã novo por pedido: a aplicação guarda as páginas por onde se passou com o estado delas, e sem a chave a conta
 * de outra mesa abria com o resultado da anterior («Conta fechada») em vez do pagamento.
 */
export function PaginaMesa() {
  const params = useSearchParams();
  const chave = params.get("l") ?? params.get("p") ?? "";
  return <Moldura papeis={["gerente", "empregado"]}>{(eu) => <EcraMesa key={chave} eu={eu} />}</Moldura>;
}

/**
 * Sem internet, ou num pedido aberto neste aparelho sem internet (/mesa?l=…), ou com artigos ainda por enviar feitos
 * sem internet: a mesa trabalha no aparelho (MesaSemRede). Com ligação e nada pendente, o ecrã de sempre.
 */
function EcraMesa({ eu }: { eu: Eu }) {
  const params = useSearchParams();
  const local = params.get("l");
  const pedido = params.get("p");
  const ligado = useLigacao();
  const doAparelho = useSyncExternalStore(ouvirLocais, () => pedidoLocal(local ?? pedido), () => null);
  if (local || !ligado || (doAparelho && doAparelho.por_enviar.length > 0)) return <MesaSemRede eu={eu} local={local} pedido={pedido} />;
  return <Mesa eu={eu} />;
}
