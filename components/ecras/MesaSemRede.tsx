"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, CheckCircle2, CloudOff, Minus, Plus, Printer, Wallet } from "lucide-react";
import { api, mensagem } from "@/lib/api";
import { ESTADO_LINHA, FORMA, hora, kz, nomeDoPedido, notaDoArtigo, quantidade, textoEnviar } from "@/lib/formato";
import {
  CHAVES, abrirLocal, adicionarLocal, alterarLocal, cancelarLocal, comCopia, enviarLocal, ir, nomeLocal, ouvirLocais,
  pedidoLocal, porChegar, reimprimir, type LinhaLocal, type PedidoLocal,
} from "@/lib/semRede";
import { useLigacao } from "@/lib/sem-rede/react";
import type { Categoria, Eu, Pedido } from "@/lib/tipos";
import { Carregar } from "@/components/Moldura";
import { Folha } from "@/components/Folha";
import { Miniatura } from "@/components/Miniatura";
import { CobrarSemRede, imprimirFacturaSemInternet } from "./CobrarSemRede";

const totalDe = (linhas: LinhaLocal[]) => linhas.reduce((s, x) => s + x.preco * x.quantidade, 0);

function EditarLinhaLocal({ linha, estacoes, onGuardar, onFechar }: { linha: LinhaLocal; estacoes: Eu["estacoes"]; onGuardar: (q: number, nota: string | null) => Promise<void>; onFechar: () => void }) {
  const [qtd, setQtd] = useState(linha.quantidade);
  const [nota, setNota] = useState(linha.nota ?? "");
  const guardar = async (q: number) => {
    await onGuardar(q, nota);
    onFechar();
  };
  return (
    <div className="space-y-4">
      <div>
        <span className="field-label" id="ql-rotulo">Quantidade</span>
        <div className="inline-flex items-center rounded-xl border border-line" role="group" aria-labelledby="ql-rotulo">
          <button type="button" className="flex h-12 w-12 items-center justify-center disabled:opacity-30" onClick={() => setQtd((q) => Math.max(1, q - 1))} disabled={qtd <= 1} aria-label="Menos um"><Minus size={18} /></button>
          <output className="w-12 text-center font-display text-lg font-bold">{quantidade(qtd)}</output>
          <button type="button" className="flex h-12 w-12 items-center justify-center" onClick={() => setQtd((q) => Math.min(99, q + 1))} aria-label="Mais um"><Plus size={18} /></button>
        </div>
      </div>
      <div>
        <label className="field-label" htmlFor="ll-nota">{notaDoArtigo(linha.estacao_id, estacoes).rotulo}</label>
        <input id="ll-nota" className="field" placeholder={notaDoArtigo(linha.estacao_id, estacoes).exemplo} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={200} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn btn-danger" onClick={() => guardar(0)}>Tirar do pedido</button>
        <button type="button" className="btn btn-primary" onClick={() => guardar(qtd)}>Guardar</button>
      </div>
    </div>
  );
}

/**
 * A mesa (ou a venda ao balcão) sem internet, neste aparelho: o menu e o pedido vêm da cópia guardada, os artigos
 * juntam-se no aparelho e «Enviar» (à cozinha, ao bar ou o pedido) imprime o talão e guarda o envio, que segue para o BOSS quando a
 * ligação voltar. «Cobrar» emite a Factura-Recibo neste aparelho (contingência), que segue para o BOSS
 * quando a ligação voltar; a mesa fica livre.
 *
 * `local`: o pedido aberto neste aparelho (/mesa?l=…). `pedido`: um pedido do BOSS que já estava aberto (/mesa?p=…).
 */
export function MesaSemRede({ eu, local: localId, pedido: pedidoId }: { eu: Eu; local: string | null; pedido: string | null }) {
  const router = useRouter();
  const ligado = useLigacao();
  const local = useSyncExternalStore(ouvirLocais, () => pedidoLocal(localId ?? pedidoId), () => null);
  const [menu, setMenu] = useState<Categoria[] | null>(null);
  const [menuErro, setMenuErro] = useState<string | null>(null);
  const [doBoss, setDoBoss] = useState<{ pedido: Pedido; copiaEm: number | null } | null>(null);
  const [categoria, setCategoria] = useState<string | null>(null);
  const [aEditar, setAEditar] = useState<LinhaLocal | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [aCobrar, setACobrar] = useState(false);
  const [aImprimir, setAImprimir] = useState(false);
  // Lembra que a conta foi paga aqui, para depois de a factura chegar ao BOSS (e o pedido sair do aparelho).
  const [foiPaga, setFoiPaga] = useState(false);
  if (local?.paga && !foiPaga) setFoiPaga(true);
  const idDoBoss = local?.pedido ?? pedidoId;
  const ultimoDoBoss = useRef<string | null>(idDoBoss);
  useEffect(() => {
    if (idDoBoss) ultimoDoBoss.current = idDoBoss;
  }, [idDoBoss]);

  useEffect(() => {
    let vivo = true;
    comCopia(CHAVES.menu, api.menu).then((r) => vivo && setMenu(r.dados)).catch((e) => vivo && setMenuErro(mensagem(e)));
    return () => { vivo = false; };
  }, []);
  useEffect(() => {
    if (!idDoBoss) return;
    let vivo = true;
    comCopia(CHAVES.pedido(idDoBoss), () => api.pedido(idDoBoss)).then((r) => vivo && setDoBoss({ pedido: r.dados, copiaEm: r.copiaEm })).catch(() => undefined);
    return () => { vivo = false; };
  }, [idDoBoss, ligado]);

  // Tudo o que se fez neste aparelho já chegou ao BOSS: o pedido passa a abrir-se como os outros.
  const sumiu = !local && !!localId;
  useEffect(() => {
    if (!sumiu || !ligado) return;
    router.replace(!foiPaga && ultimoDoBoss.current ? `/mesa?p=${ultimoDoBoss.current}` : "/sala");
  }, [sumiu, ligado, router, foiPaga]);
  // Com ligação e nada por enviar num pedido do BOSS, volta ao ecrã de sempre.
  useEffect(() => {
    if (ligado && !localId && pedidoId && (!local || (local.por_enviar.length === 0 && !local.paga))) router.replace(`/mesa?p=${pedidoId}`);
  }, [ligado, localId, pedidoId, local, router]);

  if (sumiu) {
    return (
      <div className="card p-5">
        <p className="font-display font-bold">{foiPaga ? "Esta conta já foi paga e a factura já está no BOSS." : "Este pedido já chegou ao BOSS."}</p>
        <p className="mt-1 text-sm text-muted">{foiPaga ? "Pode voltar a imprimir o talão em Facturas, no BOSS." : "Abra-o na sala para fechar a conta."}</p>
        <Link href="/sala" className="btn btn-ghost btn-sm mt-3">Voltar à sala</Link>
      </div>
    );
  }
  if (!local && !doBoss) return <Carregar />;

  if (local?.paga) {
    const f = local.paga.factura;
    const reimprimirFactura = async () => {
      setAImprimir(true);
      const e = await imprimirFacturaSemInternet(eu, f);
      setAImprimir(false);
      setAviso(e ? { tipo: "erro", texto: `O talão não saiu (${e}).` } : null);
    };
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <div className="card p-5 text-center">
          <CheckCircle2 size={40} className="mx-auto text-success" aria-hidden />
          <h1 className="h-title mt-2">Conta paga</h1>
          <p className="mt-1 text-[15px] text-muted">{nomeLocal(local)} · {f.full_number} · {kz(f.total)}</p>
          <p className="text-sm text-muted">{f.pagamentos.length === 1 ? FORMA[f.pagamentos[0].forma] : `Dividida por ${f.pagamentos.length}`}{f.cliente ? ` · ${f.cliente.nome} (NIF ${f.cliente.nif})` : ""}</p>
        </div>
        {f.pagamentos.length > 1 && (
          <ul className="card divide-y divide-divider px-4 text-sm">
            {f.pagamentos.map((g, i) => (
              <li key={i} className="flex justify-between gap-3 py-2.5"><span>Pessoa {i + 1} · {FORMA[g.forma]}</span><span className="font-medium">{kz(g.valor)}</span></li>
            ))}
          </ul>
        )}
        <p className="flex gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
          <CloudOff size={16} aria-hidden className="mt-0.5 shrink-0" />
          <span>{local.paga.chegou ? "A factura já chegou ao BOSS." : "Factura emitida neste aparelho sem internet. Segue para o BOSS quando a ligação voltar."}{local.tipo === "mesa" ? " A mesa já está livre." : ""}</span>
        </p>
        {aviso && (
          <p className={`rounded-xl px-4 py-3 text-sm font-medium ${aviso.tipo === "erro" ? "bg-danger-soft text-danger" : "bg-success-soft text-success"}`} role={aviso.tipo === "erro" ? "alert" : "status"}>{aviso.texto}</p>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" className="btn btn-ghost" disabled={aImprimir} onClick={reimprimirFactura}>
            <Printer size={18} aria-hidden />
            {aImprimir ? "A imprimir…" : "Imprimir outra vez"}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => ir(router, "/sala")}>Voltar à sala</button>
        </div>
      </div>
    );
  }

  const titulo = local ? nomeLocal(local) : doBoss ? nomeDoPedido(doBoss.pedido) : "";
  const linhasBoss = (doBoss?.pedido.linhas ?? []).filter((x) => x.estado !== "anulado" && x.estado !== "por_confirmar");
  const enviados = local?.enviados ?? [];
  const porEnviar = local?.por_enviar ?? [];
  // O que já chegou ao BOSS conta pelo pedido de lá; daqui só o que ainda não chegou.
  const total = (doBoss?.pedido.total ?? 0) + enviados.filter(porChegar).reduce((s, e) => s + totalDe(e.linhas), 0) + totalDe(porEnviar);
  const cat = menu?.find((c) => c.id === categoria) ?? menu?.[0];
  const comFotos = !!cat?.itens.some((a) => a.foto);
  const fechado = doBoss && doBoss.pedido.estado !== "aberto" && doBoss.pedido.estado !== "conta_pedida";

  async function garantirLocal(): Promise<PedidoLocal> {
    if (local) return local;
    const p = doBoss!.pedido;
    return abrirLocal({ mesa: p.mesa_id, mesa_nome: p.mesa_nome, existente: p.id, pessoas: p.pessoas });
  }

  async function juntar(a: Categoria["itens"][number], estacao: string | null) {
    setAviso(null);
    const l = await garantirLocal();
    await adicionarLocal(l.id, a, estacao);
  }

  async function enviar() {
    if (!local) return;
    setOcupado(true);
    setAviso(null);
    try {
      const r = await enviarLocal(local.id, eu);
      // As duas mensagens contam: o talão que não saiu e o que o BOSS respondeu (uma recusa não pode ficar escondida).
      const partes: string[] = [];
      if (r.erroImpressao) partes.push(`O talão não saiu (${r.erroImpressao}). Toque em «Imprimir outra vez» no envio, ou diga o pedido à cozinha ou ao bar.`);
      if (r.resposta?.estado === "recusado") partes.push(r.resposta.mensagem ?? "O BOSS recusou estes artigos. Lance-os à mão.");
      else if (r.resposta?.mensagem) partes.push(r.resposta.mensagem);
      if (partes.length === 0) partes.push(r.resposta ? "Talão impresso e pedido no BOSS." : "Talão impresso. O pedido segue para o BOSS quando a ligação voltar.");
      const mal = !!r.erroImpressao || r.resposta?.estado === "recusado" || r.resposta?.estado === "aviso";
      setAviso({ tipo: mal ? "erro" : "ok", texto: partes.join(" ") });
    } catch (e) {
      setAviso({ tipo: "erro", texto: mensagem(e) });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="space-y-4 pb-28">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Link href="/sala" className="btn btn-ghost btn-sm mt-0.5 px-2" aria-label="Voltar à sala"><ArrowLeft size={18} /></Link>
          <div>
            <h1 className="h-title">{titulo}</h1>
            <p className="text-sm text-muted">
              <CloudOff size={14} aria-hidden className="mr-1.5 inline align-[-2px]" />
              {ligado ? "Feito neste aparelho sem internet" : "Sem internet · neste aparelho"}
              {local ? ` · aberta às ${hora(doBoss?.pedido.aberto_em ?? local.aberto_em)}` : ""}
            </p>
          </div>
        </div>
        <span className="pill text-sm">{kz(total)}</span>
      </div>

      <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
        {local?.tipo === "balcao" || (!local && doBoss?.pedido.tipo === "balcao")
          ? "Ao enviar, o talão sai na impressora para a cozinha e o bar. Para cobrar, a factura sai deste aparelho e segue para o BOSS quando a internet voltar."
          : "Esta mesa fica só neste aparelho até a ligação voltar. Ao enviar, o talão sai na impressora para a cozinha e o bar. Para cobrar, a factura sai deste aparelho e segue para o BOSS quando a internet voltar."}
        {doBoss?.copiaEm ? ` O que já estava no BOSS é a cópia das ${hora(new Date(doBoss.copiaEm).toISOString())}.` : ""}
      </p>

      {fechado && (
        <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">
          Este pedido já estava fechado no BOSS. O que enviar daqui vai para um pedido novo desta mesa.
        </p>
      )}
      {aviso && (
        <p className={`rounded-xl px-4 py-3 text-sm font-medium ${aviso.tipo === "erro" ? "bg-danger-soft text-danger" : "bg-success-soft text-success"}`} role={aviso.tipo === "erro" ? "alert" : "status"}>
          {aviso.texto}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
        <section aria-label="Menu" className="min-w-0 space-y-3">
          {!menu ? (
            menuErro ? <div className="card p-5 text-[15px] text-muted">O menu não está guardado neste aparelho. Abra a aplicação com internet pelo menos uma vez para o guardar.</div> : <Carregar texto="A carregar o menu…" />
          ) : menu.length === 0 ? (
            <div className="card p-5 text-[15px] text-muted">O menu está vazio.</div>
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
                    onClick={() => void juntar(a, cat.estacao_id)}
                    className="card flex min-h-[72px] items-center gap-2.5 p-2.5 text-left transition hover:border-muted active:scale-[0.98] disabled:opacity-50"
                  >
                    <Miniatura src={ligado ? a.foto : null} tamanho={44} reservar={comFotos} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-tight font-semibold break-words">{a.nome}</span>
                      <span className="mt-1 block text-xs text-muted">{a.esgotado ? "Esgotado" : kz(a.preco)}</span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>

        <section aria-label="Pedido" className="min-w-0 space-y-3">
          {porEnviar.length > 0 && (
            <div>
              <h2 className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">Por enviar</h2>
              <ul className="card divide-y divide-divider px-4">
                {porEnviar.map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => setAEditar(x)} className="flex w-full items-start justify-between gap-3 py-3 text-left">
                      <span className="min-w-0">
                        <span className="block text-[15px] font-medium">{quantidade(x.quantidade)} × {x.nome}</span>
                        {x.nota && <span className="block text-xs text-muted">{x.nota}</span>}
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-xs font-bold text-accent-text">Por enviar</span>
                        <span className="block text-xs text-muted">{kz(x.preco * x.quantidade)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {enviados.length > 0 && (
            <div>
              <h2 className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">Enviado sem internet</h2>
              <ul className="space-y-2">
                {[...enviados].reverse().map((e) => (
                  <li key={e.em} className="card px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold">Às {hora(e.em)} · {porChegar(e) ? "por chegar ao BOSS" : "já no BOSS"}</span>
                      <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => void reimprimir(local!.id, e.em, eu).catch((err) => setAviso({ tipo: "erro", texto: mensagem(err) }))}>
                        <Printer size={15} aria-hidden />
                        Imprimir outra vez
                      </button>
                    </div>
                    <ul className="mt-1.5 space-y-1 text-sm">
                      {e.linhas.map((x) => (
                        <li key={x.id} className="flex justify-between gap-3">
                          <span>{quantidade(x.quantidade)} × {x.nome}{x.nota && <span className="block text-xs text-muted">{x.nota}</span>}</span>
                          <span className="shrink-0 text-muted">{kz(x.preco * x.quantidade)}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {linhasBoss.length > 0 && (
            <div>
              <h2 className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">Já no BOSS</h2>
              <ul className="card divide-y divide-divider px-4">
                {linhasBoss.map((x) => (
                  <li key={x.id} className="flex items-start justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className="block text-[15px] font-medium">{quantidade(x.quantidade)} × {x.nome}</span>
                      {x.nota && <span className="block text-xs text-muted">{x.nota}</span>}
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-xs font-bold text-muted">{ESTADO_LINHA[x.estado]}</span>
                      <span className="block text-xs text-muted">{kz(x.preco * x.quantidade)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {porEnviar.length === 0 && enviados.length === 0 && linhasBoss.length === 0 && (
            <p className="card p-5 text-[15px] text-muted">Ainda não há artigos neste pedido. Toque num artigo do menu para o acrescentar.</p>
          )}

          {local && enviados.length === 0 && !local.pedido && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={async () => { await cancelarLocal(local.id); ir(router, "/sala"); }}>
              {local.tipo === "mesa" ? "Fechar a mesa sem consumo" : "Cancelar esta venda"}
            </button>
          )}
        </section>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur">
        <div className="container-x grid grid-cols-2 gap-2 py-3">
          {porEnviar.length > 0 ? (
            <>
              <span className="self-center text-sm text-muted">{porEnviar.length === 1 ? "1 artigo por enviar" : `${porEnviar.length} artigos por enviar`}</span>
              <button type="button" className="btn btn-primary" disabled={ocupado} onClick={enviar}>
                <Printer size={18} aria-hidden />
                {ocupado ? "A imprimir…" : textoEnviar(porEnviar.map((x) => x.estacao_id), eu.estacoes)}
              </button>
            </>
          ) : ligado ? (
            <>
              <span className="self-center text-sm text-muted">A acabar de enviar para o BOSS. Depois, a conta fecha-se como sempre.</span>
              <button type="button" className="btn btn-strong" disabled>Fechar conta · {kz(total)}</button>
            </>
          ) : (
            <>
              <span className="self-center text-sm text-muted">Sem internet: a factura sai deste aparelho.</span>
              <button type="button" className="btn btn-strong" disabled={ocupado || total <= 0 || !!fechado && enviados.length === 0} onClick={() => { setAviso(null); setACobrar(true); }}>
                <Wallet size={18} aria-hidden />
                Cobrar · {kz(total)}
              </button>
            </>
          )}
        </div>
      </div>

      <Folha aberta={aCobrar} titulo={`Cobrar ${titulo}`} onFechar={() => setACobrar(false)}>
        {aCobrar && (
          <CobrarSemRede
            eu={eu}
            local={local}
            doBoss={doBoss}
            onPaga={(r) => {
              setACobrar(false);
              setAviso(r.erroImpressao ? { tipo: "erro", texto: `A conta ficou paga, mas o talão não saiu (${r.erroImpressao}). Toque em «Imprimir outra vez».` } : { tipo: "ok", texto: "Conta paga. O talão da factura saiu na impressora." });
            }}
          />
        )}
      </Folha>

      <Folha aberta={!!aEditar} titulo={aEditar ? aEditar.nome : ""} onFechar={() => setAEditar(null)}>
        {aEditar && local && <EditarLinhaLocal key={aEditar.id} linha={aEditar} estacoes={eu.estacoes} onGuardar={(q, n) => alterarLocal(local.id, aEditar.id, q, n)} onFechar={() => setAEditar(null)} />}
      </Folha>
    </div>
  );
}
