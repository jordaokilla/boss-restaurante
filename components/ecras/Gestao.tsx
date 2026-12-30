"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { Store } from "lucide-react";
import { ENDERECO_PUBLICO } from "@/lib/config";
import { api, mensagem, tabela, desligarRestaurante } from "@/lib/api";
import { EQUIPA_NO_BOSS, ordemNaEquipa } from "@/lib/casas";
import { FORMA, hora, kz, PAPEL_NA_EQUIPA, quantidade } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { useAgora } from "@/lib/aoVivo";
import type { AvisoSemRede, EstadoLinha, Estacao, Eu, Forma, PapelNaEquipa, RetiradaDoDia } from "@/lib/tipos";
import { Carregar, Moldura } from "@/components/Moldura";
import { Folha } from "@/components/Folha";
import { Erro, Interruptor } from "@/components/Interruptor";
import { Aparelhos, EstadoPinDaPessoa, usePinDaEquipa } from "@/components/ecras/GestaoPin";
import { Miniatura } from "@/components/Miniatura";
import { Diferenca, quando, ResumoFecho, valor } from "@/components/ecras/Caixa";
import { BotaoFechoCaixa } from "@/components/BotaoFechoCaixa";
import { HotelDosQuartos } from "@/components/ecras/HotelDosQuartos";
import type { Caixa } from "@/lib/tipos";
import { semPinCurto } from "@/lib/semPin";

const SEPARADORES = [
  { id: "mesas", nome: "Mesas" },
  { id: "menu", nome: "Menu" },
  { id: "equipa", nome: "Equipa" },
  { id: "aparelhos", nome: "Aparelhos" },
  { id: "definicoes", nome: "Definições" },
  { id: "fecho", nome: "Fecho do dia" },
] as const;

/** Endereço que o QR de uma mesa abre. */
export const enderecoDaMesa = (codigo: string) => `${ENDERECO_PUBLICO ?? (typeof window === "undefined" ? "" : window.location.origin)}/m?c=${codigo}`;

export function ImagemQR({ codigo, tamanho = 220 }: { codigo: string; tamanho?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    QRCode.toDataURL(enderecoDaMesa(codigo), { margin: 1, width: tamanho * 2, errorCorrectionLevel: "M" }).then((u) => vivo && setSrc(u)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [codigo, tamanho]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="Código QR da mesa" width={tamanho} height={tamanho} className="rounded-lg bg-white p-1" /> : <div style={{ width: tamanho, height: tamanho }} className="animate-pulse rounded-lg bg-divider" />;
}

// ------------------------------------------------------------------ Mesas

interface Area { id: string; nome: string; ordem: number }
interface MesaRow { id: string; area_id: string; nome: string; lugares: number; codigo: string; activa: boolean; ordem: number }

function Mesas({ eu }: { eu: Eu }) {
  const [areas, setAreas] = useState<Area[] | null>(null);
  const [mesas, setMesas] = useState<MesaRow[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [novaArea, setNovaArea] = useState("");
  const [nova, setNova] = useState<Record<string, { nome: string; lugares: string }>>({});
  const [qr, setQr] = useState<MesaRow | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // A mesa que se está a corrigir (o número ou os lugares). O código do QR não muda: os QR já impressos continuam a servir.
  const [editar, setEditar] = useState<{ id: string; nome: string; lugares: string } | null>(null);

  const carregar = useCallback(async () => {
    const [a, m] = await Promise.all([tabela("areas").select("*").order("ordem").order("nome"), tabela("mesas").select("*").order("ordem").order("nome")]);
    if (a.error || m.error) return setErro(mensagem(a.error ?? m.error));
    setAreas(a.data as Area[]);
    setMesas(m.data as MesaRow[]);
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 0);
    return () => clearTimeout(t);
  }, [carregar]);

  async function correr(fn: () => PromiseLike<{ error: unknown }>) {
    setOcupado(true);
    setErro(null);
    const { error } = await fn();
    setOcupado(false);
    if (error) setErro(/duplicate|unique/i.test(mensagem(error)) ? "Já existe uma com esse nome." : mensagem(error));
    else await carregar();
    return !error;
  }

  if (!areas) return erro ? <Erro texto={erro} /> : <Carregar />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted">Cada mesa tem um código QR próprio. O cliente lê-o com a câmara do telemóvel para ver o menu e pedir.</p>
        {mesas.length > 0 && <Link href="/gestao/qr" className="btn btn-ghost btn-sm">Imprimir os códigos QR</Link>}
      </div>
      <Erro texto={erro} />
      {areas.map((a) => {
        const lista = mesas.filter((m) => m.area_id === a.id);
        const n = nova[a.id] ?? { nome: "", lugares: "4" };
        return (
          <section key={a.id} className="card p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-bold">{a.nome}</h2>
              {lista.length === 0 && areas.length > 1 && (
                <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => correr(() => tabela("areas").delete().eq("id", a.id))}>Apagar sala</button>
              )}
            </div>
            {lista.length === 0 ? <p className="mt-2 text-sm text-muted">Sem mesas.</p> : (
              <ul className="mt-3 divide-y divide-divider">
                {lista.map((m) => editar?.id === m.id ? (
                  <li key={m.id} className="py-2.5">
                    <form
                      className="flex flex-wrap items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const nome = editar.nome.trim();
                        if (!nome) return;
                        correr(() => tabela("mesas").update({ nome, lugares: Math.min(Math.max(Number.parseInt(editar.lugares, 10) || m.lugares, 1), 99) }).eq("id", m.id))
                          .then((feito) => { if (feito) setEditar(null); });
                      }}
                    >
                      <div className="w-28">
                        <label className="field-label" htmlFor={`e-nome-${m.id}`}>Mesa</label>
                        <input id={`e-nome-${m.id}`} className="field" value={editar.nome} onChange={(e) => setEditar({ ...editar, nome: e.target.value })} maxLength={12} autoFocus />
                      </div>
                      <div className="w-24">
                        <label className="field-label" htmlFor={`e-lug-${m.id}`}>Lugares</label>
                        <input id={`e-lug-${m.id}`} className="field" type="number" min={1} max={99} value={editar.lugares} onChange={(e) => setEditar({ ...editar, lugares: e.target.value })} />
                      </div>
                      <button type="submit" className="btn btn-primary btn-sm" disabled={ocupado || !editar.nome.trim()}>Guardar</button>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => { setEditar(null); setErro(null); }}>Cancelar</button>
                    </form>
                    <p className="mt-1.5 text-xs text-muted">O código QR desta mesa não muda: o que já está impresso continua a servir.</p>
                  </li>
                ) : (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span className="text-[15px]"><strong>Mesa {m.nome}</strong> <span className="text-muted">· {m.lugares} lugares{!m.activa && " · desligada"}</span></span>
                    <span className="flex gap-1.5">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setQr(m)}>QR</button>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => { setErro(null); setEditar({ id: m.id, nome: m.nome, lugares: String(m.lugares) }); }}>Mudar</button>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => correr(() => tabela("mesas").update({ activa: !m.activa }).eq("id", m.id))}>{m.activa ? "Desligar" : "Ligar"}</button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!n.nome.trim()) return;
                correr(() => tabela("mesas").insert({ company_id: eu.company_id, area_id: a.id, nome: n.nome.trim(), lugares: Math.min(Math.max(Number.parseInt(n.lugares, 10) || 4, 1), 99), ordem: lista.length + 1 }))
                  .then(() => setNova((v) => ({ ...v, [a.id]: { nome: "", lugares: n.lugares } })));
              }}
            >
              <div className="w-28">
                <label className="field-label" htmlFor={`m-nome-${a.id}`}>Mesa</label>
                <input id={`m-nome-${a.id}`} className="field" placeholder="N.º" value={n.nome} onChange={(e) => setNova((v) => ({ ...v, [a.id]: { ...n, nome: e.target.value } }))} maxLength={12} />
              </div>
              <div className="w-24">
                <label className="field-label" htmlFor={`m-lug-${a.id}`}>Lugares</label>
                <input id={`m-lug-${a.id}`} className="field" type="number" min={1} max={99} value={n.lugares} onChange={(e) => setNova((v) => ({ ...v, [a.id]: { ...n, lugares: e.target.value } }))} />
              </div>
              <button type="submit" className="btn btn-primary" disabled={ocupado || !n.nome.trim()}>Acrescentar</button>
            </form>
          </section>
        );
      })}
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (novaArea.trim()) correr(() => tabela("areas").insert({ company_id: eu.company_id, nome: novaArea.trim(), ordem: areas.length + 1 })).then(() => setNovaArea("")); }}>
        <div className="w-56">
          <label className="field-label" htmlFor="nova-area">Nova sala</label>
          <input id="nova-area" className="field" placeholder="Esplanada, Balcão…" value={novaArea} onChange={(e) => setNovaArea(e.target.value)} maxLength={40} />
        </div>
        <button type="submit" className="btn btn-ghost" disabled={ocupado || !novaArea.trim()}>Criar sala</button>
      </form>

      <Folha aberta={!!qr} titulo={qr ? `Mesa ${qr.nome}` : ""} onFechar={() => setQr(null)}>
        {qr && (
          <div className="space-y-4 text-center">
            <div className="flex justify-center"><ImagemQR codigo={qr.codigo} /></div>
            <p className="text-xs break-all text-muted">{enderecoDaMesa(qr.codigo)}</p>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={ocupado}
              onClick={() => {
                if (!window.confirm("Trocar o código desta mesa? O QR impresso deixa de funcionar e é preciso imprimir o novo.")) return;
                const bytes = crypto.getRandomValues(new Uint8Array(12));
                const codigo = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
                correr(() => tabela("mesas").update({ codigo }).eq("id", qr.id)).then(() => setQr(null));
              }}
            >
              Trocar o código
            </button>
          </div>
        )}
      </Folha>
    </div>
  );
}

// ------------------------------------------------------------------- Menu

interface CatRow { id: string; nome: string; estacao_id: string | null; ordem: number }
interface ItemRow { id: string; product_id: string; categoria_id: string; descricao: string | null; visivel: boolean; esgotado: boolean; ordem: number }
type ProdutoBoss = { product_id: string; nome: string; categoria: string | null; foto: string | null; preco: number };

function Menu({ eu }: { eu: Eu }) {
  const [cats, setCats] = useState<CatRow[] | null>(null);
  const [itens, setItens] = useState<ItemRow[]>([]);
  const [nomes, setNomes] = useState<Record<string, { nome: string; preco: number; foto: string | null; visivel: boolean; esgotado: boolean }>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [novaCat, setNovaCat] = useState({ nome: "", estacao: eu.estacoes[0]?.id ?? "" });
  const [aJuntar, setAJuntar] = useState<CatRow | null>(null);
  const [produtos, setProdutos] = useState<ProdutoBoss[] | null>(null);
  const [procura, setProcura] = useState("");

  const carregar = useCallback(async () => {
    const [c, i, m] = await Promise.all([
      tabela("menu_categorias").select("*").order("ordem").order("nome"),
      tabela("menu_itens").select("*").order("ordem"),
      api.menu().catch(() => []),
    ]);
    if (c.error || i.error) return setErro(mensagem(c.error ?? i.error));
    setCats(c.data as CatRow[]);
    setItens(i.data as ItemRow[]);
    // `api.menu()` já traz o estado de cada artigo nesta casa (o que a casa mudou por cima do menu da empresa).
    setNomes(Object.fromEntries(m.flatMap((x) => x.itens).map((a) => [a.id, { nome: a.nome, preco: a.preco, foto: a.foto, visivel: a.visivel, esgotado: a.esgotado }])));
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 0);
    return () => clearTimeout(t);
  }, [carregar]);

  async function correr(fn: () => PromiseLike<{ error: unknown }>) {
    setOcupado(true);
    setErro(null);
    const { error } = await fn();
    setOcupado(false);
    if (error) setErro(/duplicate|unique/i.test(mensagem(error)) ? "Já existe com esse nome." : mensagem(error));
    else await carregar();
  }

  async function abrirJuntar(c: CatRow) {
    setAJuntar(c);
    setProcura("");
    setProdutos(null);
    try {
      setProdutos(await api.produtosBoss());
    } catch (err) {
      setErro(mensagem(err));
    }
  }

  if (!cats) return erro ? <Erro texto={erro} /> : <Carregar />;
  // O menu é da empresa. Num estabelecimento, mostrar no menu do cliente e dar por esgotado valem só para ele
  // (restaurante.menu_itens_casa); sem estabelecimentos, mudam o próprio artigo, como sempre.
  const casa = eu.casa ?? null;
  const estadoDe = (i: ItemRow, campo: "visivel" | "esgotado") => (casa ? nomes[i.id]?.[campo] ?? i[campo] : i[campo]);
  const mudarEstado = (i: ItemRow, campo: "visivel" | "esgotado", v: boolean) =>
    casa
      ? tabela("menu_itens_casa").upsert({ establishment_id: casa.id, item_id: i.id, company_id: eu.company_id, [campo]: v }, { onConflict: "establishment_id,item_id" })
      : tabela("menu_itens").update({ [campo]: v }).eq("id", i.id);
  const estacaoDe = (id: string | null) => eu.estacoes.find((e) => e.id === id)?.nome ?? "Sem estação";
  const filtrados = (produtos ?? []).filter((p) => !procura.trim() || p.nome.toLowerCase().includes(procura.trim().toLowerCase()));

  return (
    <div className="space-y-5">
      <p className="max-w-xl text-sm text-muted">
        O menu é feito com os produtos que a empresa já tem no BOSS: o nome, o preço e a fotografia vêm de lá. Aqui escolhe o que aparece,
        em que categoria e para onde vai cada pedido (cozinha ou bar).
        {casa && ` O menu é igual em todos os estabelecimentos; «No menu do cliente» e «Esgotado» valem só para ${casa.nome}.`}
      </p>
      <Erro texto={erro} />
      {cats.length === 0 && <p className="card p-5 text-[15px] text-muted">Comece por criar uma categoria (Pratos, Bebidas…) e depois junte-lhe produtos do BOSS.</p>}
      {cats.map((c) => {
        const lista = itens.filter((i) => i.categoria_id === c.id);
        return (
          <section key={c.id} className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold">{c.nome} <span className="text-sm font-normal text-muted">· vai para {estacaoDe(c.estacao_id)}</span></h2>
              <span className="flex gap-1.5">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => abrirJuntar(c)}>Juntar produtos</button>
                {lista.length === 0 && <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => correr(() => tabela("menu_categorias").delete().eq("id", c.id))}>Apagar</button>}
              </span>
            </div>
            {lista.length === 0 ? <p className="mt-2 text-sm text-muted">Sem artigos.</p> : (
              <ul className="mt-3 divide-y divide-divider">
                {lista.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
                    <span className="flex min-w-0 items-center gap-3 text-[15px]">
                      <Miniatura src={nomes[i.id]?.foto} tamanho={44} reservar />
                      <span className="min-w-0"><strong className="font-semibold">{nomes[i.id]?.nome ?? "…"}</strong> <span className="text-muted">· {kz(nomes[i.id]?.preco)}</span></span>
                    </span>
                    <span className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
                      <span className="inline-flex items-center gap-2">No menu do cliente<Interruptor ligado={estadoDe(i, "visivel")} rotulo={`Mostrar ${nomes[i.id]?.nome ?? "artigo"} no menu do cliente`} desligado={ocupado} onMudar={(v) => correr(() => mudarEstado(i, "visivel", v))} /></span>
                      <span className="inline-flex items-center gap-2">Esgotado<Interruptor ligado={estadoDe(i, "esgotado")} rotulo={`Marcar ${nomes[i.id]?.nome ?? "artigo"} como esgotado`} desligado={ocupado} onMudar={(v) => correr(() => mudarEstado(i, "esgotado", v))} /></span>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => correr(() => tabela("menu_itens").delete().eq("id", i.id))}>Tirar</button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!novaCat.nome.trim()) return;
          correr(() => tabela("menu_categorias").insert({ company_id: eu.company_id, nome: novaCat.nome.trim(), estacao_id: novaCat.estacao || null, ordem: cats.length + 1 }))
            .then(() => setNovaCat((v) => ({ ...v, nome: "" })));
        }}
      >
        <div className="w-48">
          <label className="field-label" htmlFor="nc-nome">Nova categoria</label>
          <input id="nc-nome" className="field" placeholder="Pratos, Bebidas…" value={novaCat.nome} onChange={(e) => setNovaCat((v) => ({ ...v, nome: e.target.value }))} maxLength={40} />
        </div>
        <div className="w-40">
          <label className="field-label" htmlFor="nc-est">Os pedidos vão para</label>
          <select id="nc-est" className="field" value={novaCat.estacao} onChange={(e) => setNovaCat((v) => ({ ...v, estacao: e.target.value }))}>
            {eu.estacoes.map((e: Estacao) => <option key={e.id} value={e.id}>{e.nome}</option>)}
          </select>
        </div>
        <button type="submit" className="btn btn-ghost" disabled={ocupado || !novaCat.nome.trim()}>Criar categoria</button>
      </form>

      <Folha aberta={!!aJuntar} titulo={aJuntar ? `Juntar a ${aJuntar.nome}` : ""} onFechar={() => setAJuntar(null)}>
        {aJuntar && (
          <div className="space-y-3">
            <label className="sr-only" htmlFor="pb-procura">Procurar produto</label>
            <input id="pb-procura" className="field" placeholder="Procurar produto do BOSS" value={procura} onChange={(e) => setProcura(e.target.value)} />
            {!produtos ? <Carregar texto="A ler o catálogo do BOSS…" /> : filtrados.length === 0 ? (
              <p className="text-sm text-muted">{produtos.length === 0 ? "Todos os produtos do BOSS já estão no menu. Crie produtos novos em app.boss.ao, em Produtos e serviços." : "Nenhum produto com esse nome."}</p>
            ) : (
              <ul className="divide-y divide-divider rounded-xl border border-line">
                {filtrados.map((p) => (
                  <li key={p.product_id}>
                    <button
                      type="button"
                      disabled={ocupado}
                      className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left hover:bg-divider disabled:opacity-50"
                      onClick={async () => {
                        await correr(() => tabela("menu_itens").insert({ company_id: eu.company_id, product_id: p.product_id, categoria_id: aJuntar.id, ordem: itens.length + 1 }));
                        setProdutos((v) => v?.filter((x) => x.product_id !== p.product_id) ?? null);
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Miniatura src={p.foto} tamanho={44} reservar />
                        <span className="min-w-0 text-[15px] font-medium">{p.nome}{p.categoria && <span className="block text-xs font-normal text-muted">{p.categoria}</span>}</span>
                      </span>
                      <span className="shrink-0 text-sm text-muted">{kz(p.preco)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Folha>
    </div>
  );
}

// ----------------------------------------------------------------- Equipa

function Equipa({ eu }: { eu: Eu }) {
  const [lista, setLista] = useState<Awaited<ReturnType<typeof api.equipa>> | null>(null);
  // O PIN de cada pessoa desta casa (tem, bloqueada, desbloquear, apagar). Se não carregar, a lista vê-se sem ele.
  const pin = usePinDaEquipa();
  const agora = useAgora();
  const pinDe = new Map((pin.dados?.equipa ?? []).map((p) => [p.user_id, p]));
  const bloqueados = (pin.dados?.equipa ?? []).filter((p) => p.bloqueado_ate && new Date(p.bloqueado_ate).getTime() > agora);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // Quem tem a caixa desta casa (papel «Caixa»). Se não carregar, a lista vê-se na mesma, sem o papel de caixa.
  const [naCaixa, setNaCaixa] = useState<Set<string>>(new Set());
  // A caixa principal: recebe os pedidos «Imprimir na caixa» dos tablets. Sem nenhuma marcada, vão para todas as caixas.
  const [principal, setPrincipal] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [l, c] = await Promise.all([api.equipa(), api.caixaPessoas().catch(() => null)]);
      setLista(l);
      if (c) {
        setNaCaixa(new Set(c.filter((x) => x.pode_caixa).map((x) => x.user_id)));
        setPrincipal(c.find((x) => x.principal)?.user_id ?? null);
      }
    } catch (err) {
      setErro(mensagem(err));
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(carregar, 0);
    return () => clearTimeout(t);
  }, [carregar]);

  /**
   * «Caixa» é um empregado de mesa com a permissão de caixa desta casa (restaurante.caixa_permissao). Ao sair de
   * «Caixa», a permissão tira-se antes de mudar o papel (a base só a mexe enquanto a pessoa é empregado de mesa).
   */
  async function mudar(userId: string, papel: PapelNaEquipa | "") {
    setOcupado(true);
    setErro(null);
    try {
      if (naCaixa.has(userId) && papel !== "caixa") await api.caixaPermissao(userId, false);
      const noBoss = papel === "caixa" ? "empregado" : papel;
      const { error } = noBoss === ""
        ? await tabela("equipa").delete().eq("company_id", eu.company_id).eq("user_id", userId)
        : await tabela("equipa").upsert({ company_id: eu.company_id, user_id: userId, papel: noBoss, activo: true }, { onConflict: "company_id,user_id" });
      if (error) throw error;
      if (papel === "caixa") await api.caixaPermissao(userId, true);
    } catch (err) {
      setErro(mensagem(err));
    }
    setOcupado(false);
    await Promise.all([carregar(), pin.carregar()]);
  }
  async function marcarPrincipal(userId: string | null) {
    setOcupado(true);
    setErro(null);
    try {
      const c = await api.caixaPrincipal(userId);
      setPrincipal(c.find((x) => x.principal)?.user_id ?? null);
    } catch (err) {
      setErro(mensagem(err));
    }
    setOcupado(false);
  }
  const papelDe = (p: { user_id: string; papel: string | null }): PapelNaEquipa | "" =>
    p.papel === "empregado" && naCaixa.has(p.user_id) ? "caixa" : ((p.papel ?? "") as PapelNaEquipa | "");

  if (!lista) return erro ? <Erro texto={erro} /> : <Carregar />;
  // Com estabelecimentos, cada pessoa trabalha naquele em que quem gere a empresa a pôs, no BOSS. Aqui só se vê.
  const casa = eu.casa ?? null;
  const pessoas = casa ? [...lista].sort((a, b) => ordemNaEquipa(a, casa) - ordemNaEquipa(b, casa)) : lista;
  return (
    <div className="space-y-4">
      <p className="max-w-xl text-sm text-muted">
        As pessoas são as contas da empresa no BOSS. Aqui escolhe o que cada uma faz no restaurante. Para criar uma conta nova,
        convide a pessoa em app.boss.ao. Nos aparelhos da casa (Gestão › Aparelhos), a equipa entra com um PIN que cada pessoa cria em «O meu PIN»;
        se alguém ficar bloqueado por erros, desbloqueie-o aqui.
        {casa && (
          <>
            {" "}Cada pessoa entra directamente no restaurante do estabelecimento em que está: quem gere a empresa põe-na lá no BOSS, em{" "}
            {eu.gere_empresa
              ? <a className="font-semibold text-ink underline" href={EQUIPA_NO_BOSS} target="_blank" rel="noreferrer">Configurações › Estabelecimentos</a>
              : "Configurações › Estabelecimentos"}.
          </>
        )}
      </p>
      <Erro texto={erro} />
      {bloqueados.length > 0 && (
        <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="status">
          {bloqueados.length === 1 ? `${bloqueados[0].nome} tem o PIN bloqueado.` : `${bloqueados.length} pessoas têm o PIN bloqueado.`}
          {pin.dados?.so_leitura ? " Para desbloquear, entre com a palavra-passe." : " Pode desbloquear aqui, ao lado do nome."}
        </p>
      )}
      <ul className="card divide-y divide-divider px-4">
        {pessoas.map((p) => (
          <li key={p.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold">{p.nome}</span>
              <span className="block truncate text-xs text-muted">{p.email}</span>
              {casa && !p.gere_empresa && (
                (p.casas ?? []).length > 0
                  ? <span className="mt-0.5 flex items-center gap-1 text-xs text-muted"><Store size={12} aria-hidden className="shrink-0" /><span className="truncate">{(p.casas ?? []).map((c) => c.nome).join(", ")}</span></span>
                  : <span className="mt-0.5 block text-xs font-medium text-danger">Sem estabelecimento: ainda não pode entrar</span>
              )}
              {p.sem_pin && p.papel && p.activo && (
                <span className="mt-0.5 block text-xs font-medium text-danger">{semPinCurto(p.sem_pin)}</span>
              )}
              {naCaixa.has(p.user_id) && (
                <span className="mt-1.5 flex flex-wrap items-center gap-2">
                  {principal === p.user_id ? (
                    <>
                      <span className="pill bg-accent-soft text-accent-text">Caixa principal</span>
                      <button type="button" className="text-xs font-semibold text-muted underline" disabled={ocupado} onClick={() => marcarPrincipal(null)}>Tirar</button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => marcarPrincipal(p.user_id)}>Marcar como caixa principal</button>
                  )}
                </span>
              )}
              {pinDe.has(p.user_id) && (
                <EstadoPinDaPessoa p={pinDe.get(p.user_id)!} soLeitura={!!pin.dados?.so_leitura} onMudou={pin.carregar} />
              )}
            </span>
            {p.gere_empresa ? (
              <span className="pill">Gerente · gere a empresa no BOSS</span>
            ) : (
              <>
                <label className="sr-only" htmlFor={`papel-${p.user_id}`}>Papel de {p.nome}</label>
                <select id={`papel-${p.user_id}`} className="field w-auto min-w-44" disabled={ocupado} value={papelDe(p)} onChange={(e) => mudar(p.user_id, e.target.value as PapelNaEquipa | "")}>
                  <option value="">Sem acesso</option>
                  {(Object.keys(PAPEL_NA_EQUIPA) as PapelNaEquipa[]).map((k) => <option key={k} value={k}>{PAPEL_NA_EQUIPA[k]}</option>)}
                </select>
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="card max-w-xl p-4 text-sm text-muted">
        <p><span className="font-semibold text-ink">Caixa</span>: a pessoa da caixa principal{casa ? ` de ${casa.nome}` : ""}, no computador com a impressora. Abre e fecha a caixa, vê as vendas de hoje de toda a equipa e imprime o talão de qualquer mesa. Também pode servir mesas.</p>
        <p className="mt-2">
          {naCaixa.size === 0
            ? "Enquanto ninguém tiver o papel «Caixa», qualquer empregado de mesa pode abrir e fechar a caixa."
            : "Com alguém no papel «Caixa», os outros empregados de mesa já não abrem nem fecham a caixa: só quem tem a caixa e o gerente."}
        </p>
        <p className="mt-2">
          <span className="font-semibold text-ink">Caixa principal</span>: recebe os pedidos «Imprimir na caixa» feitos nos tablets sem impressora (a conta antes de pagar ou o talão).
          {principal ? "" : naCaixa.size > 1 ? " Enquanto nenhuma for a principal, os pedidos aparecem em todas as caixas." : ""}
        </p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------- Definições

/**
 * «Só se vende com a caixa aberta»: os tablets não fecham contas enquanto a caixa principal não abrir (a base recusa e
 * diz quem pode abrir). Só quem gere a empresa muda; com o quiosque ligado fica sempre ligado.
 */
function CaixaObrigatoria({ eu }: { eu: Eu }) {
  const [estado, setEstado] = useState<{ obrigatoria: boolean; quem: string[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    let vivo = true;
    api.caixa().then((c) => vivo && setEstado({ obrigatoria: !!c.obrigatoria, quem: c.quem_pode ?? [] })).catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  if (!estado) return null;
  const titulo = "Só se vende com a caixa aberta";
  return (
    <div className="card px-4">
      <div className="flex items-center justify-between gap-4 py-4">
        <span>
          <span className="block text-[15px] font-semibold">{titulo}</span>
          <span className="mt-0.5 block text-sm text-muted">
            Antes de a equipa começar a vender nos tablets, alguém da caixa abre a caixa. Com a caixa fechada, nenhum aparelho fecha contas.
            {estado.quem.length > 0 ? ` Abrem a caixa: ${estado.quem.join(", ")} e quem gere a empresa.` : " Dê o papel «Caixa» a quem trabalha na caixa principal, em Equipa."}
            {!eu.gere_empresa && " Só quem gere a empresa liga ou desliga."}
          </span>
        </span>
        <Interruptor
          ligado={estado.obrigatoria}
          rotulo={titulo}
          desligado={ocupado || !eu.gere_empresa}
          onMudar={(v) => {
            setOcupado(true);
            setErro(null);
            api.caixaObrigatoria(v)
              .then((c) => {
                setEstado({ obrigatoria: !!c.obrigatoria, quem: c.quem_pode ?? [] });
                if (!v && c.obrigatoria) setErro("Com o quiosque ligado, só se vende com a caixa aberta.");
              })
              .catch((err) => setErro(mensagem(err)))
              .finally(() => setOcupado(false));
          }}
        />
      </div>
      {erro && <div className="pb-4"><Erro texto={erro} /></div>}
    </div>
  );
}

function Definicoes({ eu }: { eu: Eu }) {
  const { recarregar } = useSessao();
  const r = eu.restaurante!;
  const [nome, setNome] = useState(r.nome);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function gravar(patch: Record<string, unknown>) {
    setOcupado(true);
    setErro(null);
    const { error } = await tabela("definicoes").update(patch).eq("company_id", eu.company_id);
    setOcupado(false);
    if (error) setErro(mensagem(error));
    else await recarregar();
  }

  const linha = (titulo: string, texto: string, ligado: boolean, campo: string) => (
    <div className="flex items-center justify-between gap-4 py-4">
      <span>
        <span className="block text-[15px] font-semibold">{titulo}</span>
        <span className="mt-0.5 block text-sm text-muted">{texto}</span>
      </span>
      <Interruptor ligado={ligado} rotulo={titulo} desligado={ocupado} onMudar={(v) => gravar({ [campo]: v })} />
    </div>
  );

  return (
    <div className="max-w-xl space-y-4">
      <Erro texto={erro} />
      <form className="card flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); if (nome.trim()) gravar({ nome: nome.trim() }); }}>
        <div className="min-w-0 flex-1">
          <label className="field-label" htmlFor="d-nome">Nome do restaurante</label>
          <input id="d-nome" className="field" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} />
        </div>
        <button type="submit" className="btn btn-primary" disabled={ocupado || !nome.trim() || nome.trim() === r.nome}>Guardar</button>
      </form>
      <div className="card divide-y divide-divider px-4">
        {linha("O cliente pode pedir pelo telemóvel", "Desligado, o QR mostra só o menu.", r.cliente_pode_pedir, "cliente_pode_pedir")}
        {linha("Pedir o código da mesa ao cliente", "O cliente escreve uma vez o código de 4 algarismos que o empregado lhe dá ao abrir a mesa. Assim, uma fotografia do QR não serve fora do restaurante.", r.codigo_visita, "codigo_visita")}
        {linha("Pedidos do cliente vão directos para a cozinha e o bar", "Desligado, o empregado confirma cada pedido antes. Ligue só se confiar no uso que os clientes fazem do QR.", r.pedidos_directos, "pedidos_directos")}
      </div>
      <CaixaObrigatoria eu={eu} />
      <HotelDosQuartos eu={eu} />
      <fieldset className="card p-4">
        <legend className="field-label float-left">Largura do talão</legend>
        <div className="clear-both grid grid-cols-2 gap-2 pt-2">
          {[80, 58].map((w) => (
            <label key={w} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold ${r.largura_talao === w ? "border-strong bg-strong text-on-strong" : "border-line"}`}>
              <input type="radio" name="largura" className="sr-only" checked={r.largura_talao === w} disabled={ocupado} onChange={() => gravar({ largura_talao: w })} />
              {w} mm
            </label>
          ))}
        </div>
      </fieldset>
      {eu.demonstracao && <ReporDemonstracao />}
      {eu.gere_empresa && !eu.demonstracao && <Desligar />}
    </div>
  );
}

/** Só na empresa de demonstração: volta ao exemplo antes de o mostrar a um cliente. */
function ReporDemonstracao() {
  const { recarregar } = useSessao();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState(false);
  return (
    <div className="card p-4">
      <p className="text-[15px] font-semibold">Repor a demonstração</p>
      <p className="mt-0.5 text-sm text-muted">
        Volta a pôr as mesas, o menu, a equipa e os pedidos de exemplo, com as horas de agora. Use antes de cada demonstração.
        Também se repõe sozinha de 30 em 30 minutos, quando ninguém está a mexer.
      </p>
      <Erro texto={erro} />
      {feito && <p className="mt-2 text-sm font-medium text-success" role="status">Demonstração reposta.</p>}
      <button
        type="button"
        className="btn btn-primary btn-sm mt-3"
        disabled={ocupado}
        onClick={async () => {
          setOcupado(true);
          setErro(null);
          setFeito(false);
          try {
            await api.demoRepor();
            await recarregar();
            setFeito(true);
          } catch (err) {
            setErro(mensagem(err));
          } finally {
            setOcupado(false);
          }
        }}
      >
        {ocupado ? "A repor…" : "Repor agora"}
      </button>
    </div>
  );
}

/** Desliga o módulo Restaurante na empresa (dono ou gestor). Os dados ficam guardados. */
function Desligar() {
  const { recarregar } = useSessao();
  const [aConfirmar, setAConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className="card p-4">
      <p className="text-[15px] font-semibold">Desligar o BOSS Restaurante</p>
      <p className="mt-0.5 text-sm text-muted">
        A equipa deixa de entrar e os QR das mesas deixam de responder. Mesas, menu, equipa e vendas ficam guardados e voltam se o ligar outra vez.
        As facturas já emitidas continuam no BOSS.
      </p>
      <Erro texto={erro} />
      {aConfirmar ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={ocupado}
            onClick={async () => {
              setOcupado(true);
              setErro(null);
              try {
                await desligarRestaurante();
                await recarregar();
              } catch (err) {
                setErro(mensagem(err));
                setOcupado(false);
              }
            }}
          >
            {ocupado ? "A desligar…" : "Sim, desligar"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => setAConfirmar(false)}>Cancelar</button>
        </div>
      ) : (
        <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => setAConfirmar(true)}>Desligar o restaurante</button>
      )}
    </div>
  );
}

// ---------------------------------------------------------- Fecho do dia

/** Os fechos de caixa anteriores (só quem gere): quem fechou, quando e a diferença. */
function FechosDeCaixa() {
  const [fechos, setFechos] = useState<Caixa[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    api.caixaFechos(30).then((f) => vivo && setFechos(f)).catch((err) => vivo && setErro(mensagem(err)));
    return () => {
      vivo = false;
    };
  }, []);
  return (
    <section className="space-y-2">
      <h2 className="font-display text-base font-bold">Fechos de caixa</h2>
      <Erro texto={erro} />
      {!fechos ? (!erro && <Carregar texto="A carregar os fechos…" />) : fechos.length === 0 ? (
        <p className="text-sm text-muted">Ainda não há fechos de caixa. A caixa abre-se e fecha-se no separador «Caixa».</p>
      ) : (
        <ul className="card divide-y divide-divider px-4">
          {fechos.map((c) => (
            <li key={c.id} className="py-3">
              <button type="button" className="flex w-full items-start justify-between gap-3 text-left" aria-expanded={aberto === c.id} onClick={() => setAberto(aberto === c.id ? null : c.id)}>
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold">{quando(c.fechada_em)}</span>
                  <span className="block truncate text-xs text-muted">{c.fechada_por ?? "—"}{c.nota ? ` · «${c.nota}»` : ""}</span>
                </span>
                <Diferenca valor={c.diferenca ?? 0} />
              </button>
              {aberto === c.id && (
                <div className="mt-2 border-t border-divider">
                  <ResumoFecho c={c} />
                  <div className="py-2"><BotaoFechoCaixa caixa={c.id} largura={80} className="btn btn-ghost btn-sm" texto="Imprimir o resumo" /></div>
                  <p className="pb-1 text-xs text-muted">
                    Aberta {quando(c.aberta_em)}{c.aberta_por ? ` por ${c.aberta_por}` : ""}.
                    {c.saidas.length > 0 && ` Saídas: ${c.saidas.map((s) => `${s.motivo} (${kz(s.valor)})`).join(", ")}.`}
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type DadosFecho = Awaited<ReturnType<typeof api.fechoDoDia>>;

/** Conferir com o terminal: o gerente escreve o total que o TPA deu e vê a diferença para o Multicaixa registado. Opcional. */
function TotalDoTpa({ dados, aoGuardar }: { dados: DadosFecho; aoGuardar: (d: DadosFecho) => void }) {
  const tpa = dados.tpa ?? null;
  const [editar, setEditar] = useState(false);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const registado = dados.por_forma.multicaixa ?? 0;

  async function guardar(total: number | null) {
    setOcupado(true);
    setErro(null);
    try {
      aoGuardar(await api.tpaGuardar(dados.dia, total));
      setEditar(false);
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }

  if (tpa && !editar) {
    const dif = Math.round((tpa.total - registado) * 100) / 100;
    return (
      <div className="card px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold">Total do TPA: {kz(tpa.total)}</p>
            <p className="text-sm text-muted">Multicaixa registado: {kz(registado)}. Escrito{tpa.por ? ` por ${tpa.por}` : ""} às {hora(tpa.em)}.</p>
          </div>
          <span className="shrink-0 whitespace-nowrap"><Diferenca valor={dif} /></span>
        </div>
        {dif !== 0 && (
          <p className="mt-2 text-sm">{dif < 0
            ? "O terminal recebeu menos do que se registou como Multicaixa. Confira as contas marcadas como Multicaixa: alguma pode ter sido paga em numerário."
            : "O terminal recebeu mais do que se registou como Multicaixa. Pode haver contas pagas no TPA e registadas como numerário."}</p>
        )}
        <div className="mt-2 flex gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setTexto(String(tpa.total)); setEditar(true); }}>Corrigir</button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => guardar(null)}>Apagar</button>
        </div>
        <Erro texto={erro} />
      </div>
    );
  }

  return (
    <form className="card space-y-2 px-4 py-3" onSubmit={(e) => {
      e.preventDefault();
      const v = valor(texto);
      if (v === null) return setErro("Escreva o total do TPA em kwanzas.");
      void guardar(v);
    }}>
      <label className="text-[15px] font-semibold" htmlFor="f-tpa">Total do TPA <span className="font-normal text-muted">(opcional)</span></label>
      <p className="text-sm text-muted">No fim do dia, tire o fecho no terminal Multicaixa e escreva o total. O BOSS mostra a diferença para o que se registou como Multicaixa.</p>
      <div className="flex gap-2">
        <input id="f-tpa" className="field" inputMode="decimal" autoComplete="off" placeholder="248 000" value={texto} onChange={(e) => setTexto(e.target.value)} />
        <button type="submit" className="btn btn-primary shrink-0" disabled={ocupado || !texto.trim()}>Guardar</button>
        {editar && <button type="button" className="btn btn-ghost shrink-0" onClick={() => setEditar(false)}>Cancelar</button>}
      </div>
      <Erro texto={erro} />
    </form>
  );
}

function Fecho() {
  const [dia, setDia] = useState("");
  const [dados, setDados] = useState<Awaited<ReturnType<typeof api.fechoDoDia>> | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => {
      api.fechoDoDia(dia || undefined).then((d) => vivo && setDados(d)).catch((err) => vivo && setErro(mensagem(err)));
    }, 0);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [dia]);

  if (!dados) return erro ? <Erro texto={erro} /> : <Carregar />;
  return (
    <div className="max-w-xl space-y-4">
      <div className="w-48">
        <label className="field-label" htmlFor="f-dia">Dia</label>
        <input id="f-dia" className="field" type="date" value={dia || dados.dia} onChange={(e) => setDia(e.target.value)} />
      </div>
      <Erro texto={erro} />
      <div className="grid grid-cols-2 gap-3">
        <div className="card p-4"><p className="text-xs font-bold tracking-wider text-muted uppercase">Total facturado</p><p className="mt-1 font-display text-2xl font-extrabold">{kz(dados.total)}</p></div>
        <div className="card p-4"><p className="text-xs font-bold tracking-wider text-muted uppercase">Contas fechadas</p><p className="mt-1 font-display text-2xl font-extrabold">{dados.contas}</p>{dados.facturas !== dados.contas && <p className="text-xs text-muted">{dados.facturas === 1 ? "1 factura" : `${dados.facturas} facturas`}</p>}</div>
      </div>
      <ul className="card divide-y divide-divider px-4">
        {(Object.keys(FORMA) as Forma[]).map((f) => (
          <li key={f} className="flex justify-between py-3 text-[15px]"><span>{FORMA[f]}</span><span className="font-semibold">{kz(dados.por_forma[f] ?? 0)}</span></li>
        ))}
        {(dados.conta_quarto?.contas ?? 0) > 0 && (
          <li className="flex justify-between py-3 text-[15px]">
            <span>Conta do quarto <span className="text-sm text-muted">({dados.conta_quarto!.contas === 1 ? "1 conta" : `${dados.conta_quarto!.contas} contas`}; factura o hotel)</span></span>
            <span className="font-semibold">{kz(dados.conta_quarto!.total)}</span>
          </li>
        )}
      </ul>
      <TotalDoTpa dados={dados} aoGuardar={setDados} />
      <p className="text-sm text-muted">{dados.anulacoes === 0 ? "Sem artigos anulados neste dia." : dados.anulacoes === 1 ? "1 artigo anulado neste dia." : `${dados.anulacoes} artigos anulados neste dia.`}{dados.divididas === 1 ? " 1 conta foi dividida." : dados.divididas > 1 ? ` ${dados.divididas} contas foram divididas.` : ""}{dados.separadas === 1 ? " 1 conta teve facturas separadas." : dados.separadas > 1 ? ` ${dados.separadas} contas tiveram facturas separadas.` : ""} As facturas estão no BOSS, em Facturas.</p>
      <Controlo dados={dados} />
      <FechosDeCaixa />
    </div>
  );
}

const ANTES: Partial<Record<EstadoLinha, string>> = { por_enviar: "antes de enviar", enviado: "depois de enviado", a_preparar: "já em preparação", pronto: "já pronto", servido: "já servido" };
const TIPO_SEM_REDE: Record<AvisoSemRede["tipo"], string> = { cobranca: "Factura", envio: "Pedido", envio_recusado: "Pedido recusado" };
const COMO: Record<RetiradaDoDia["como"], string> = { tirado: "Tirado da conta", reduzido: "Quantidade reduzida", mesa_cancelada: "Mesa cancelada" };

/** O que o dono deve conferir no fim do dia: o que se anulou e o que saiu da conta depois de o cliente a ver. */
function Controlo({ dados }: { dados: Awaited<ReturnType<typeof api.fechoDoDia>> }) {
  const anul = dados.anulacoes_lista ?? [];
  const ret = dados.retiradas_lista ?? [];
  const semRede = dados.sem_rede_avisos ?? [];
  const quiosque = dados.quiosque_sem_pagar ?? [];
  const porDecidir = dados.anulacoes_por_decidir ?? 0;
  if (anul.length === 0 && ret.length === 0 && semRede.length === 0 && quiosque.length === 0 && porDecidir === 0) return null;
  return (
    <section className="space-y-3" aria-label="Controlo do dia">
      <h2 className="font-display text-lg font-bold">Para conferir</h2>
      {porDecidir > 0 && (
        <p className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-text" role="status">
          {porDecidir === 1 ? "Há 1 pedido de anulação à espera de decisão." : `Há ${porDecidir} pedidos de anulação à espera de decisão.`} Abra a mesa na sala para aprovar ou recusar.
        </p>
      )}
      {ret.length > 0 && (
        <div className="card px-4 py-3">
          <p className="text-[15px] font-semibold">Saiu da conta depois de impressa · {kz(dados.retiradas_valor ?? 0)}</p>
          <p className="text-sm text-muted">Artigos que o cliente já tinha visto no papel e mesas canceladas com artigos. Confirme que não foram servidos.</p>
          <ul className="mt-2 divide-y divide-divider">
            {ret.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block font-medium">{quantidade(r.quantidade)} × {r.artigo} · {r.onde}</span>
                  <span className="block text-muted">{COMO[r.como]}{r.depois_da_consulta ? " depois de a conta ser impressa" : ""} · {r.por ?? "Sem nome"} · {hora(r.quando)}</span>
                </span>
                <span className="shrink-0 font-semibold">{kz(r.valor)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {semRede.length > 0 && (
        <div className="card px-4 py-3">
          <p className="text-[15px] font-semibold">Sem internet, com aviso · {semRede.length}</p>
          <p className="text-sm text-muted">Cobranças e pedidos feitos sem internet que não bateram com o BOSS quando a ligação voltou. Confira o valor com quem os fez.</p>
          <ul className="mt-2 divide-y divide-divider">
            {semRede.map((a, i) => (
              <li key={`${a.tipo}-${a.quando}-${i}`} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block font-medium">{TIPO_SEM_REDE[a.tipo]}{a.factura ? ` ${a.factura}` : ""}{a.onde ? ` · ${a.onde}` : ""}</span>
                  <span className="block">{a.mensagem}</span>
                  <span className="block text-muted">{a.por ?? "Sem nome"} · {hora(a.quando)}</span>
                </span>
                {a.total != null && <span className="shrink-0 font-semibold">{kz(a.total)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {quiosque.length > 0 && (
        <div className="card px-4 py-3">
          <p className="text-[15px] font-semibold">Quiosque, sem pagar · {kz(quiosque.reduce((t, q) => t + Number(q.total || 0), 0))}</p>
          <p className="text-sm text-muted">Pedidos feitos no quiosque para pagar ao balcão que nunca foram pagos. Se o talão saiu impresso, confirme que a comida não foi entregue.</p>
          <ul className="mt-2 divide-y divide-divider">
            {quiosque.map((q) => (
              <li key={q.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block font-medium">Pedido {q.codigo}{q.impresso ? " · talão impresso" : ""}</span>
                  {q.linhas && q.linhas.length > 0 && (
                    <span className="block">{q.linhas.map((l) => `${l.quantidade != null ? `${quantidade(l.quantidade)} × ` : ""}${l.nome}`).join(", ")}</span>
                  )}
                  <span className="block text-muted">{q.como === "desistiu" ? "O cliente desistiu" : "Caducou sem pagar"} · {hora(q.hora)}</span>
                </span>
                <span className="shrink-0 font-semibold">{kz(q.total)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {anul.length > 0 && (
        <div className="card px-4 py-3">
          <p className="text-[15px] font-semibold">Anulados · {kz(dados.anulacoes_valor ?? 0)}</p>
          <ul className="mt-2 divide-y divide-divider">
            {anul.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block font-medium">{quantidade(a.quantidade)} × {a.artigo} · {a.onde}</span>
                  <span className="block text-muted">
                    {a.motivo ?? "Sem motivo"}{a.antes && ANTES[a.antes] ? ` · ${ANTES[a.antes]}` : ""} · {a.por ?? "Sem nome"}{a.aprovado_por ? `, aprovado por ${a.aprovado_por}` : ""} · {hora(a.quando)}
                  </span>
                </span>
                <span className="shrink-0 font-semibold">{kz(a.valor)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function Gestao({ eu }: { eu: Eu }) {
  const t = useSearchParams().get("t") ?? "mesas";
  const router = useRouter();
  return (
    <div className="space-y-5">
      <h1 className="h-title">Gestão</h1>
      <div className="flex gap-1.5 overflow-x-auto" role="tablist" aria-label="Áreas da gestão">
        {SEPARADORES.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={t === s.id} onClick={() => router.replace(`/gestao?t=${s.id}`)} className={`tab ${t === s.id ? "tab-on" : ""}`}>{s.nome}</button>
        ))}
      </div>
      {t === "menu" ? <Menu eu={eu} /> : t === "equipa" ? <Equipa eu={eu} /> : t === "aparelhos" ? <Aparelhos eu={eu} /> : t === "definicoes" ? <Definicoes eu={eu} /> : t === "fecho" ? <Fecho /> : <Mesas eu={eu} />}
    </div>
  );
}

export function PaginaGestao() {
  return <Moldura papeis={["gerente"]}>{(eu) => <Gestao eu={eu} />}</Moldura>;
}

/** Folha para imprimir: um cartão com o QR por mesa. */
export function FolhaQR({ eu }: { eu: Eu }) {
  const [mesas, setMesas] = useState<MesaRow[] | null>(null);
  useEffect(() => {
    let vivo = true;
    tabela("mesas").select("*").eq("activa", true).order("ordem").order("nome").then(({ data }) => vivo && setMesas((data as MesaRow[]) ?? []));
    return () => {
      vivo = false;
    };
  }, []);
  if (!mesas) return <Carregar />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="h-title">Códigos QR das mesas</h1>
          <p className="text-sm text-muted">Imprima, recorte e ponha um em cada mesa.</p>
        </div>
        <span className="flex gap-2">
          <Link href="/gestao" className="btn btn-ghost">Voltar</Link>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>Imprimir</button>
        </span>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 print:grid-cols-3">
        {mesas.map((m) => (
          <div key={m.id} className="flex break-inside-avoid flex-col items-center gap-2 rounded-2xl border border-line bg-white p-4 text-center text-black">
            <p className="font-display text-sm font-bold">{eu.restaurante?.nome}</p>
            <p className="font-display text-2xl font-extrabold">Mesa {m.nome}</p>
            <ImagemQR codigo={m.codigo} tamanho={170} />
            <p className="text-xs">Leia o código para ver o menu e fazer o seu pedido</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PaginaQR() {
  return <Moldura papeis={["gerente"]}>{(eu) => <FolhaQR eu={eu} />}</Moldura>;
}
