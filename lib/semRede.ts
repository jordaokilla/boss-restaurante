"use client";
/**
 * O restaurante sem internet: liga a peça comum (lib/sem-rede) às funções do esquema `restaurante`.
 *
 *  - Âmbito: as cópias, a fila e os pedidos deste aparelho são da pessoa e da casa (estabelecimento).
 *  - Leituras com cópia: a sala, o menu e cada pedido aberto que a pessoa viu.
 *  - Sem internet, o empregado abre a mesa ou a venda ao balcão neste aparelho, junta os artigos e envia: o aparelho
 *    imprime o talão para a cozinha e o bar e guarda o envio na fila. Cada mesa fica num só aparelho durante a falha
 *    (os outros não a vêem até a ligação voltar; se dois a abrirem, a base junta os artigos e avisa).
 *  - Cobrar sem internet (lib/contingencia.ts): a Factura-Recibo sai neste aparelho, com a série dele, e vai pela MESMA
 *    fila (acção «pagar»), depois dos artigos da conta; quando a ligação voltar, o BOSS grava-a como foi impressa,
 *    fecha a conta e envia-a à AGT. A mesa fica livre neste aparelho logo que a conta é paga.
 */
import { api, eFalhaDeRede } from "./api";
import { SUPABASE_KEY, SUPABASE_URL } from "./config";
import { imprimirPedido } from "./imprimirPedido";
import { prepararImpressaoSemRede } from "./imprimirTalao";
import { ambitoActual, apagarCopias, definirAmbito, guardarCopia, lerCopia } from "./sem-rede/copias";
import { apagarFila, definirFalhaDeRede, definirSessaoTerminada, enfileirar, enviarJa, filaActual, mudouAmbito, ouvirFila, porEnviar, registarEnviador, type Accao, type RespostaEnvio } from "./sem-rede/fila";
import { definirSonda, estaLigado } from "./sem-rede/ligacao";
import { lerComCopia } from "./sem-rede/react";
import { emSessaoPin, supabase } from "./supabase";
import { BASE_DE_TESTES } from "./config";
import { emitirSemInternet, marcarRecusada, prepararContingencia, produtoDoArtigo, registarPeriodo, type FacturaSemInternet } from "./contingencia";
import type { Consumo } from "./contingenciaContas";
import type { Artigo, Eu, Pagamento, PaQuarto, Pedido, RespostaSemRede } from "./tipos";

// ------------------------------------------------------------------ aparelho e âmbito

const CHAVE_APARELHO = "boss-restaurante-aparelho";
const CHAVE_EU = "boss-restaurante-eu";

function uuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** O número deste aparelho (fica no navegador; a base guarda-o com cada envio). */
export function aparelhoId(): string {
  try {
    let id = localStorage.getItem(CHAVE_APARELHO);
    if (!id) {
      id = uuid();
      localStorage.setItem(CHAVE_APARELHO, id);
    }
    return id;
  } catch {
    return "00000000-0000-4000-8000-000000000000";
  }
}

type Fichas = Record<string, { eu: Eu; em: number }>;
const VALIDADE_FICHA = 3 * 24 * 60 * 60 * 1000;

function fichas(): Fichas {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_EU) ?? "{}") as Fichas;
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/**
 * A última ficha de cada pessoa que entrou neste aparelho (para abrir a aplicação sem internet; num aparelho com PIN
 * há várias). Ficam no máximo 3 dias e 30 pessoas.
 */
function guardarEu(eu: Eu) {
  try {
    const todas = { ...fichas(), [eu.user_id]: { eu, em: Date.now() } };
    const ficam = Object.entries(todas).filter(([, v]) => Date.now() - v.em <= VALIDADE_FICHA).sort((a, b) => b[1].em - a[1].em).slice(0, 30);
    localStorage.setItem(CHAVE_EU, JSON.stringify(Object.fromEntries(ficam)));
  } catch { /* sem armazenamento */ }
}

export function euGuardado(userId: string | null | undefined): Eu | null {
  if (!userId) return null;
  const v = fichas()[userId];
  return v && Date.now() - v.em <= VALIDADE_FICHA ? v.eu : null;
}

/**
 * O âmbito é o restaurante (empresa e casa), e não a pessoa: num aparelho partilhado (entrada com PIN), o que um
 * empregado lançou sem internet segue com quem entrar a seguir. Outra empresa no mesmo aparelho nunca o vê.
 */
const ambitoDe = (eu: Eu) => `restaurante:${eu.company_id ?? "-"}:${eu.casa?.id ?? "-"}`;

let preparado: string | null = null;
let euActual: Eu | null = null;

/** Chamado quando a sessão fica pronta: âmbito, sonda, enviadores, pedidos deste aparelho e as cópias principais. */
export function prepararSemRede(eu: Eu) {
  guardarEu(eu);
  euActual = eu;
  const ambito = ambitoDe(eu);
  definirFalhaDeRede(eFalhaDeRede);
  definirSessaoTerminada((e) => /sessão terminou|sessão do PIN|JWT|token/i.test(String((e as Error)?.message ?? e)));
  definirSonda(async () => {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), 5000);
    try {
      const r = await fetch(`${SUPABASE_URL}/auth/v1/health`, { headers: { apikey: SUPABASE_KEY }, cache: "no-store", signal: c.signal });
      return r.status < 500;
    } finally {
      clearTimeout(t);
    }
  });
  if (preparado !== ambito) {
    preparado = ambito;
    definirAmbito(ambito);
    locais = [];
    avisar();
    void carregarLocais().then(() => mudouAmbito());
  }
  instalarArrumacao();
  prepararImpressaoSemRede();
  void aquecer(eu);
  void prepararContingencia(eu, aparelhoId(), seriePorEnviar);
}

/**
 * Ao sair da conta: a ficha guardada sai (sem ela, a aplicação não abre sem internet). As cópias, a fila e os pedidos
 * ficam, porque são do restaurante e seguem com a pessoa seguinte da equipa.
 */
export function esquecerEu(userId?: string) {
  try {
    if (!userId) return localStorage.removeItem(CHAVE_EU);
    const todas = fichas();
    delete todas[userId];
    localStorage.setItem(CHAVE_EU, JSON.stringify(todas));
  } catch { /* nada */ }
}

/** Apaga tudo o que o restaurante guardou neste aparelho (não usado ao sair: ver `esquecerEu`). */
export async function limparSemRede() {
  // Primeiro desligar o âmbito, para nada voltar a gravar-se enquanto se apaga.
  const a = ambitoActual();
  definirAmbito(null);
  await apagarCopias(a);
  await apagarFila(a);
  preparado = null;
  locais = [];
  avisar();
  esquecerEu();
}

/** Quanto está por enviar neste aparelho (envios na fila e artigos ainda não enviados para a cozinha). */
export function quantasPorEnviar(): number {
  return porEnviar().length + locais.filter((l) => l.por_enviar.length > 0).length;
}

// ------------------------------------------------------------------ leituras com cópia

export const CHAVES = {
  sala: "sala",
  menu: "menu",
  pedido: (id: string) => `pedido:${id}`,
  pequenoAlmoco: "pequeno-almoco",
  pequenoAlmocoLigado: "pequeno-almoco-ligado",
};

export function comCopia<T>(chave: string, ler: () => Promise<T>) {
  return lerComCopia(chave, ler, eFalhaDeRede);
}

let ultimoAquecer = 0;

/** Com ligação, actualiza as cópias da sala e do menu (no máximo de 5 em 5 minutos). */
async function aquecer(eu: Eu) {
  if (eu.papel !== "gerente" && eu.papel !== "empregado") return;
  if (!estaLigado() || Date.now() - ultimoAquecer < 5 * 60 * 1000) return;
  ultimoAquecer = Date.now();
  for (const [chave, ler] of [[CHAVES.menu, () => api.menu()], [CHAVES.sala, () => api.sala()]] as const) {
    try { await comCopia<unknown>(chave, ler); } catch { /* fica a cópia anterior */ }
  }
}

// ------------------------------------------------------------------ os pedidos deste aparelho

export interface LinhaLocal {
  id: string;
  item: string;
  /** O produto do BOSS (para a factura sem internet). As linhas guardadas antes desta versão não o têm. */
  produto?: string | null;
  nome: string;
  preco: number;
  quantidade: number;
  nota: string | null;
  estacao_id: string | null;
}

export interface EnvioLocal { envio: string; em: string; linhas: LinhaLocal[] }

export interface PedidoLocal {
  /** O número do pedido neste aparelho. Para um pedido que já existia no BOSS, é o id dele. */
  id: string;
  /** O pedido do BOSS: o que já existia, ou o que a base criou no primeiro envio. */
  pedido: string | null;
  tipo: "mesa" | "balcao";
  mesa: string | null;
  mesa_nome: string | null;
  pessoas: number | null;
  /** Número curto para o ecrã e o talão: «Balcão S2» (S de sem internet). */
  numero: number;
  aberto_em: string;
  por_enviar: LinhaLocal[];
  enviados: EnvioLocal[];
  /** A conta foi paga neste aparelho sem internet: a factura emitida e o envio dela na fila. */
  paga?: { accao: string; factura: FacturaSemInternet; chegou?: boolean };
}

const CHAVE_LOCAIS = "pedidos-locais";
let locais: PedidoLocal[] = [];
const ouvintes = new Set<() => void>();

function avisar() {
  for (const o of ouvintes) o();
}

async function carregarLocais() {
  const c = await lerCopia<PedidoLocal[]>(CHAVE_LOCAIS);
  locais = c?.dados ?? [];
  avisar();
}

async function gravarLocais(novos: PedidoLocal[]) {
  locais = novos;
  avisar();
  await guardarCopia(CHAVE_LOCAIS, novos);
}

export function ouvirLocais(o: () => void): () => void {
  ouvintes.add(o);
  return () => ouvintes.delete(o);
}

export function pedidosLocais(): PedidoLocal[] {
  return locais;
}

/** O pedido deste aparelho com este número, ou o que está ligado a este pedido do BOSS (o que ainda não foi pago primeiro). */
export function pedidoLocal(id: string | null | undefined): PedidoLocal | null {
  if (!id) return null;
  return locais.find((l) => l.id === id) ?? locais.find((l) => l.pedido === id && !l.paga) ?? locais.find((l) => l.pedido === id) ?? null;
}

/** Os pedidos do BOSS que este aparelho já cobrou sem internet (na sala, essas mesas ficam livres). */
export function pedidosPagosAqui(): Set<string> {
  return new Set(locais.filter((l) => l.paga && l.pedido).map((l) => l.pedido as string));
}

export const nomeLocal = (l: Pick<PedidoLocal, "tipo" | "mesa_nome" | "numero">) =>
  l.tipo === "mesa" ? `Mesa ${l.mesa_nome}` : `Balcão S${l.numero}`;

/**
 * Abre, neste aparelho, a mesa ou a venda ao balcão (sem mesa). `existente`: o pedido do BOSS que a mesa já tinha
 * (da cópia da sala), a que os artigos se vão juntar.
 */
export async function abrirLocal(o: { mesa: string | null; mesa_nome: string | null; existente: string | null; pessoas?: number | null }): Promise<PedidoLocal> {
  // A conta que a mesa tinha já foi paga neste aparelho: os clientes novos têm um pedido novo.
  if (o.existente && locais.some((l) => l.paga && (l.pedido === o.existente || l.id === o.existente))) o = { ...o, existente: null };
  const ja = o.existente ? pedidoLocal(o.existente) : o.mesa ? locais.find((l) => l.mesa === o.mesa && !l.paga) ?? null : null;
  if (ja && !ja.paga) return ja;
  const novo: PedidoLocal = {
    id: o.existente ?? uuid(),
    pedido: o.existente,
    tipo: o.mesa ? "mesa" : "balcao",
    mesa: o.mesa,
    mesa_nome: o.mesa_nome,
    pessoas: o.pessoas ?? null,
    numero: Math.max(0, ...locais.map((l) => l.numero)) + 1,
    aberto_em: new Date().toISOString(),
    por_enviar: [],
    enviados: [],
  };
  await gravarLocais([...locais, novo]);
  return novo;
}

async function mudarLocal(id: string, f: (l: PedidoLocal) => PedidoLocal | null) {
  const novos: PedidoLocal[] = [];
  for (const l of locais) {
    if (l.id !== id) novos.push(l);
    else {
      const x = f(l);
      if (x) novos.push(x);
    }
  }
  await gravarLocais(novos);
}

/** Junta um artigo do menu (o mesmo artigo sem nota soma à linha que já existe, como na base). */
export async function adicionarLocal(id: string, a: Artigo, estacao: string | null) {
  await mudarLocal(id, (l) => {
    const igual = l.por_enviar.find((x) => x.item === a.id && !x.nota);
    const por_enviar = igual
      ? l.por_enviar.map((x) => (x === igual ? { ...x, quantidade: Math.min(99, x.quantidade + 1) } : x))
      : [...l.por_enviar, { id: uuid(), item: a.id, produto: a.product_id ?? null, nome: a.nome, preco: a.preco, quantidade: 1, nota: null, estacao_id: estacao }];
    return { ...l, por_enviar };
  });
}

/** Muda a quantidade ou a nota de um artigo ainda por enviar; quantidade 0 tira-o. */
export async function alterarLocal(id: string, linha: string, quantidade: number, nota: string | null) {
  await mudarLocal(id, (l) => ({
    ...l,
    por_enviar: quantidade <= 0
      ? l.por_enviar.filter((x) => x.id !== linha)
      : l.por_enviar.map((x) => (x.id === linha ? { ...x, quantidade: Math.min(99, quantidade), nota: nota?.trim().slice(0, 200) || null } : x)),
  }));
}

/** Tira do aparelho um pedido que ainda não enviou nada (mesa aberta por engano). */
export async function cancelarLocal(id: string) {
  await mudarLocal(id, (l) => (l.enviados.length > 0 ? { ...l, por_enviar: [] } : null));
}

// ------------------------------------------------------------------ enviar para a cozinha

export interface ArgsPedido {
  local: string;
  pedido: string | null;
  mesa: string | null;
  pessoas: number | null;
  linhas: { item: string; nome: string; quantidade: number; nota: string | null; preco: number }[];
}

const resposta = (r: RespostaSemRede): RespostaEnvio => ({ estado: r.estado, mensagem: r.mensagem, resultado: r });

registarEnviador("pedido", async (a) => {
  const x = a as Accao<ArgsPedido>;
  // Só o empregado de mesa e o gerente lançam pedidos: com outra pessoa (a cozinha) no aparelho, a fila espera.
  if (euActual?.papel !== "gerente" && euActual?.papel !== "empregado") throw new Error("A sessão terminou para os pedidos: à espera de um empregado de mesa.");
  // O pedido do BOSS pode ter nascido num envio anterior deste mesmo pedido: a base também o encontra por `local`.
  return resposta(await api.pedidoSemRede({
    envio: x.id, local: x.args.local, pedido: x.args.pedido, mesa: x.args.mesa, pessoas: x.args.pessoas,
    linhas: x.args.linhas, feitaEm: x.feita_em, aparelho: aparelhoId(),
  }));
});

const A_GUARDAR = "a-guardar:";
const CHEGOU = "chegou:";

/**
 * Envia para a cozinha o que está por enviar: imprime o talão da cozinha e guarda o envio na fila (segue já, se houver
 * ligação). Devolve a resposta da base, quando respondeu logo, e se o talão saiu.
 */
export async function enviarLocal(id: string, eu: Eu): Promise<{ resposta: RespostaSemRede | null; erroImpressao: string | null }> {
  const l = pedidoLocal(id);
  if (!l || l.por_enviar.length === 0) return { resposta: null, erroImpressao: null };
  const linhas = l.por_enviar;
  const em = new Date().toISOString();
  // Primeiro sai do «por enviar» e fica gravado; um segundo toque já não encontra nada para enviar nem imprimir.
  const marca = `${A_GUARDAR}${em}`;
  await mudarLocal(l.id, (x) => ({ ...x, por_enviar: [], enviados: [...x.enviados, { envio: marca, em, linhas }] }));
  const n = linhas.reduce((s, x) => s + x.quantidade, 0);
  // O envio entra na fila ANTES de imprimir: no telemóvel, a impressão abre a partilha do PDF e o sistema pode fechar a
  // aplicação nesse momento. Assim o envio nunca se perde: segue para o BOSS mesmo que o talão não tenha saído.
  const accao = await enfileirar<ArgsPedido>("pedido", {
    local: l.id,
    pedido: l.pedido,
    mesa: l.mesa,
    pessoas: l.pessoas,
    linhas: linhas.map((x) => ({ item: x.item, nome: x.nome, quantidade: x.quantidade, nota: x.nota, preco: x.preco })),
  }, `${nomeLocal(l)}: ${n === 1 ? "1 artigo enviado" : `${n} artigos enviados`}`);
  await mudarLocal(l.id, (x) => ({ ...x, enviados: x.enviados.map((e) => (e.envio === marca ? { ...e, envio: accao.id } : e)) }));
  let erroImpressao: string | null = null;
  try {
    await imprimirPedido({
      restaurante: eu.restaurante?.nome ?? "Restaurante",
      titulo: nomeLocal(l),
      pessoa: eu.nome,
      quando: em,
      linhas,
      estacoes: eu.estacoes,
      largura: eu.restaurante?.largura_talao ?? 80,
    });
  } catch (e) {
    erroImpressao = (e as Error)?.message || "Não foi possível imprimir.";
  }
  const r = await enviarJa(accao);
  const feita = (r.resposta?.resultado as RespostaSemRede | undefined) ?? null;
  // Respondida logo: o envio chegou e o pedido fica com o número do BOSS.
  if (feita) {
    await mudarLocal(l.id, (x) => ({
      ...x,
      pedido: feita.pedido_id ?? x.pedido,
      enviados: x.enviados.map((e) => (e.envio === accao.id ? { ...e, envio: `${CHEGOU}${accao.id}` } : e)),
    }));
  }
  await arrumarLocais();
  return { resposta: feita, erroImpressao };
}

/** Volta a imprimir o talão de um envio (a impressora falhou ou o papel acabou). */
export async function reimprimir(id: string, em: string, eu: Eu) {
  const l = pedidoLocal(id);
  const e = l?.enviados.find((x) => x.em === em);
  if (!l || !e) return;
  await imprimirPedido({
    restaurante: eu.restaurante?.nome ?? "Restaurante",
    titulo: nomeLocal(l),
    pessoa: eu.nome,
    quando: e.em,
    linhas: e.linhas,
    estacoes: eu.estacoes,
    largura: eu.restaurante?.largura_talao ?? 80,
  });
}

/** O envio ainda não chegou ao BOSS. */
export const porChegar = (e: EnvioLocal) => !e.envio.startsWith(CHEGOU);

/**
 * Depois de cada mudança da fila: os envios que já chegaram ao BOSS ficam marcados, o pedido do aparelho fica com o
 * número do pedido de lá e, sem nada por enviar nem por chegar, sai do aparelho (passa a ver-se como os outros).
 */
async function arrumarLocais(fila: Accao[] = filaActual()) {
  if (locais.length === 0) return;
  const naFila = new Map(fila.map((a) => [a.id, a]));
  const agora = Date.now();
  let mudou = false;
  const novos: PedidoLocal[] = [];
  for (const l of locais) {
    let pedido = l.pedido;
    const voltar: PedidoLocal["por_enviar"] = [];
    const mapeados = l.enviados.map((e) => {
      if (e.envio.startsWith(CHEGOU)) return e;
      if (e.envio.startsWith(A_GUARDAR)) {
        // A gravar na fila agora mesmo. Se ficou a meio (a página fechou nesse instante), os artigos voltam a «por
        // enviar»: nunca se dão como chegados sem a fila o confirmar.
        if (agora - Date.parse(e.em) > 2 * 60 * 1000) voltar.push(...e.linhas);
        return agora - Date.parse(e.em) > 2 * 60 * 1000 ? null : e;
      }
      const a = naFila.get(e.envio);
      if (a && (a.estado === "por_enviar" || a.estado === "a_enviar")) return e;
      const r = a?.resultado as RespostaSemRede | undefined;
      if (r?.pedido_id) pedido = r.pedido_id;
      return { ...e, envio: `${CHEGOU}${e.envio}` };
    });
    const enviados = mapeados.filter((e): e is EnvioLocal => e !== null);
    // A factura da conta paga sem internet: chegou quando a fila já lhe tem resposta (ou já a arrumou).
    let paga = l.paga;
    if (paga && !paga.chegou) {
      const a = naFila.get(paga.accao);
      if (!a || (a.estado !== "por_enviar" && a.estado !== "a_enviar")) paga = { ...paga, chegou: true };
    }
    const mudouAqui = voltar.length > 0 || mapeados.some((e, i) => e !== l.enviados[i]) || pedido !== l.pedido || paga !== l.paga;
    const x = mudouAqui ? { ...l, enviados, pedido, paga, por_enviar: [...l.por_enviar, ...voltar] } : l;
    if (x !== l) mudou = true;
    if (x.paga) {
      // Paga: sai do aparelho quando a factura chegou ao BOSS (a partir daí, vê-se e reimprime-se lá).
      if (x.paga.chegou && !x.enviados.some(porChegar)) {
        mudou = true;
        continue;
      }
    } else if (x.por_enviar.length === 0 && x.enviados.length > 0 && !x.enviados.some(porChegar)) {
      mudou = true;
      continue;
    }
    novos.push(x);
  }
  if (mudou) await gravarLocais(novos);
}

// ------------------------------------------------------------------ cobrar sem internet

/** A série que ainda tem facturas na fila (então o aparelho sabe mais do que o BOSS). */
function seriePorEnviar(serie: string): boolean {
  return porEnviar().some((a) => a.tipo === "pagar" && (a.args as ArgsPagar).factura.serie === serie);
}

/** A última factura desta série que o aparelho ainda guarda (na fila ou numa conta paga). */
function ultimaGuardada(serie: string): { numero: number; hash: string } | null {
  const todas = [
    ...filaActual().filter((a) => a.tipo === "pagar").map((a) => (a.args as ArgsPagar).factura),
    ...locais.flatMap((l) => (l.paga ? [l.paga.factura] : [])),
  ].filter((f) => f.serie === serie);
  if (todas.length === 0) return null;
  const f = todas.reduce((m, x) => (x.numero > m.numero ? x : m));
  return { numero: f.numero, hash: f.hash };
}

/** O que a conta tem por pagar, como o aparelho o sabe: a cópia do pedido do BOSS e os envios feitos aqui depois dela. */
export async function consumosDaConta(eu: Eu, l: PedidoLocal | null, doBoss: { pedido: Pedido; copiaEm: number | null } | null): Promise<{ consumos: Consumo[]; problema: null } | { consumos: null; problema: string }> {
  const falha = (problema: string) => ({ consumos: null, problema });
  if (l?.por_enviar.length) return falha("Envie primeiro os artigos por enviar.");
  const consumos: Consumo[] = [];
  let desde = 0;
  const doMesmo = doBoss && (!l || !l.pedido || l.pedido === doBoss.pedido.id);
  if (doMesmo && doBoss) {
    const aberto = doBoss.pedido.estado === "aberto" || doBoss.pedido.estado === "conta_pedida";
    if (aberto) {
      for (const x of doBoss.pedido.linhas) {
        if (x.estado === "anulado" || x.estado === "por_confirmar") continue;
        const q = Math.round((x.quantidade - (x.facturada ?? 0)) * 1000) / 1000;
        if (q <= 0) continue;
        if (!x.product_id) return falha(`«${x.nome}» não tem produto do BOSS. Esta conta só se pode cobrar quando a ligação voltar.`);
        consumos.push({ produto: x.product_id, nome: x.nome, quantidade: q });
      }
    }
    // O que chegou ao BOSS depois da cópia não está nela (a cópia lida agora, com ligação, já tem tudo).
    desde = doBoss.copiaEm ?? Date.now();
  } else if (l && l.pedido && l.id === l.pedido) {
    return falha("A conta que já estava no BOSS não está guardada neste aparelho. Só se pode cobrar quando a ligação voltar.");
  }
  for (const e of l?.enviados ?? []) {
    if (!porChegar(e) && Date.parse(e.em) <= desde) continue;
    for (const x of e.linhas) {
      const produto = x.produto ?? (await produtoDoArtigo(eu, x.item));
      if (!produto) return falha(`O produto de «${x.nome}» não está guardado neste aparelho. Esta conta só se pode cobrar quando a ligação voltar.`);
      consumos.push({ produto, nome: x.nome, quantidade: x.quantidade });
    }
  }
  if (consumos.length === 0) return falha("Não há nada por pagar nesta conta.");
  return { consumos, problema: null };
}

export interface ArgsPagar {
  local: string;
  pedido: string | null;
  factura: FacturaSemInternet;
}

registarEnviador("pagar", async (a) => {
  const x = a as Accao<ArgsPagar>;
  if (euActual?.papel !== "gerente" && euActual?.papel !== "empregado") throw new Error("A sessão terminou para os pedidos: à espera de um empregado de mesa.");
  const f = x.args.factura;
  const { data, error } = await supabase().schema("restaurante").rpc("pagar_contingencia", {
    p_aparelho: f.aparelho, p_serie: f.serie, p_numero: f.numero, p_feita_em: f.feita_em, p_data: f.data,
    p_local: x.args.local, p_pedido: x.args.pedido,
    p_linhas: f.linhas.map((l) => ({ produto: l.produto, nome: l.nome, quantidade: l.quantidade, preco: l.preco, taxa: l.taxa, isencao: l.isencao, subtotal: l.subtotal, iva: l.iva })),
    p_pagamentos: f.pagamentos, p_total: f.total, p_hash: f.hash,
    p_cliente_nif: f.cliente?.nif ?? null, p_cliente_nome: f.cliente?.nome ?? null, p_emitida_por: f.emitida_por,
  });
  if (error) {
    // A base recusou (não foi a rede): a factura impressa não ficou no BOSS e o aparelho pára de emitir.
    if (!eFalhaDeRede(error) && !/JWT|token|sessão/i.test(error.message)) {
      if (euActual) await marcarRecusada(euActual, error.message);
      return { estado: "recusado", mensagem: `${f.full_number}: ${error.message} A factura foi impressa mas não ficou no BOSS. Chame o gerente.` };
    }
    throw error;
  }
  const r = data as { estado: "feito" | "aviso"; mensagem: string | null; invoice_id: string | null; repetida?: boolean };
  if (r.invoice_id && !r.repetida && !BASE_DE_TESTES && !emSessaoPin()) {
    // Com o PIN, o bilhete não serve fora do restaurante: o envio à AGT fica para a tarefa de reenvio do BOSS.
    supabase().functions.invoke("agt-submit-document", { body: { invoiceId: r.invoice_id } }).catch((e) => console.error("Envio à AGT", e));
  }
  void registarPeriodo(f);
  return { estado: r.estado, mensagem: r.mensagem ? `${f.full_number}: ${r.mensagem}` : null, resultado: r };
});

/**
 * Cobra a conta sem internet: emite a Factura-Recibo neste aparelho, põe-na na fila (depois dos artigos desta conta) e
 * marca a conta como paga (a mesa fica livre neste aparelho). Quem chama imprime o talão a seguir.
 */
export async function cobrarLocal(o: {
  eu: Eu; local: PedidoLocal | null; doBoss: { pedido: Pedido; copiaEm: number | null } | null; consumos: Consumo[];
  pagamentos: Pagamento[]; cliente: { nif: string; nome: string } | null;
}): Promise<{ local: PedidoLocal; factura: FacturaSemInternet }> {
  let l = o.local;
  if (!l) {
    const p = o.doBoss!.pedido;
    l = await abrirLocal({ mesa: p.mesa_id, mesa_nome: p.mesa_nome, existente: p.id, pessoas: p.pessoas });
  }
  if (l.paga) throw new Error("Esta conta já foi paga neste aparelho.");
  if (l.por_enviar.length > 0) throw new Error("Envie primeiro os artigos por enviar.");
  const id = l.id;
  const pedido = l.pedido;
  const nome = nomeLocal(l);
  const factura = await emitirSemInternet({
    eu: o.eu, aparelho: aparelhoId(), consumos: o.consumos, pagamentos: o.pagamentos, cliente: o.cliente, ultimaGuardada,
    guardar: async (f) => {
      const accao = await enfileirar<ArgsPagar>("pagar", { local: id, pedido, factura: f }, `${nome}: ${f.full_number}, conta paga sem internet`);
      await mudarLocal(id, (x) => ({ ...x, paga: { accao: accao.id, factura: f } }));
    },
  });
  return { local: pedidoLocal(id)!, factura };
}

let arrumacao = false;
function instalarArrumacao() {
  if (arrumacao || typeof window === "undefined") return;
  arrumacao = true;
  ouvirFila((fila) => { void arrumarLocais(fila); });
}

/** Navegar entre ecrãs: sem internet, a página abre do aparelho (o service worker serve-a). */
export function ir(router: { push: (u: string) => void }, url: string) {
  if (estaLigado()) router.push(url);
  else window.location.assign(url);
}

export function euDaSessao(): Eu | null {
  return euActual;
}

// ------------------------------------------------------------------ pequeno-almoço dos hóspedes

/**
 * Se o separador «Pequeno-almoço» aparece (só em empresas com hotel e restaurante, com o pequeno-almoço ligado no
 * hotel). Pergunta à base no máximo de 5 em 5 minutos; sem internet, fica a última resposta guardada.
 */
let paLigado: { ambito: string; valor: boolean; em: number } | null = null;
export async function pequenoAlmocoLigado(eu: Eu): Promise<boolean> {
  if (eu.papel !== "gerente" && eu.papel !== "empregado") return false;
  const ambito = ambitoDe(eu);
  if (paLigado?.ambito === ambito && Date.now() - paLigado.em < 5 * 60 * 1000) return paLigado.valor;
  try {
    const { dados, copiaEm } = await comCopia(CHAVES.pequenoAlmocoLigado, () => api.pequenoAlmocoLigado());
    const valor = dados === true;
    paLigado = { ambito, valor, em: copiaEm ? 0 : Date.now() };
    return valor;
  } catch {
    return paLigado?.ambito === ambito ? paLigado.valor : false;
  }
}

/** A última resposta já conhecida (para o separador não piscar ao mudar de ecrã). */
export function pequenoAlmocoLigadoJa(eu: Eu): boolean {
  return paLigado?.ambito === ambitoDe(eu) && paLigado.valor;
}

/** O que segue na fila quando se pica sem internet. `envio` é o número do toque (a base nunca o conta duas vezes). */
export interface ArgsPaPicar { reserva: string; quarto: string; quantos: number; envio: string }

registarEnviador("pa_picar", async (a) => {
  const x = a as Accao<ArgsPaPicar>;
  if (euActual?.papel !== "gerente" && euActual?.papel !== "empregado") throw new Error("A sessão terminou para o pequeno-almoço: à espera de um empregado de mesa.");
  // Com a hora do aparelho, a base regista no dia em que foi feito e nunca recusa por já estar cheio: fica «a mais».
  const q = await api.pequenoAlmocoPicar({ reserva: x.args.reserva, quantos: x.args.quantos, envio: x.args.envio, feitoEm: x.feita_em });
  const limite = q.incluido ? q.pessoas : 0;
  if (q.servidos.length > limite) {
    return { estado: "aviso", resultado: q, mensagem: `Quarto ${q.quarto}: ${q.servidos.length} pequenos-almoços para ${limite} incluído${limite === 1 ? "" : "s"}. Ficou marcado «a mais» para o gerente ver.` };
  }
  return { estado: "feito", resultado: q };
});

/**
 * Pica um quarto. Com ligação vai já à base, que recusa o que passa do incluído (a menos que venha `extra`). Sem
 * ligação, o toque fica neste aparelho e segue quando a ligação voltar (com o mesmo número: se o primeiro envio chegou
 * e só a resposta se perdeu, não conta duas vezes).
 */
/** O número do toque que falhou por rede: repetir o mesmo toque logo a seguir leva o mesmo número (nunca cobra duas vezes). */
const paPorConfirmar = new Map<string, { envio: string; em: number }>();

export async function picarPequenoAlmoco(o: { reserva: string; quarto: string; quantos: number; extra?: "servir" | "cobrar" | null }): Promise<{ quarto: PaQuarto | null; guardado: boolean }> {
  const chave = `${o.reserva}:${o.quantos}:${o.extra ?? ""}`;
  const antes = paPorConfirmar.get(chave);
  const envio = antes && Date.now() - antes.em < 10 * 60 * 1000 ? antes.envio : uuid();
  if (estaLigado()) {
    try {
      const quarto = await api.pequenoAlmocoPicar({ reserva: o.reserva, quantos: o.quantos, extra: o.extra ?? null, envio });
      paPorConfirmar.delete(chave);
      return { quarto, guardado: false };
    } catch (e) {
      if (!eFalhaDeRede(e)) { paPorConfirmar.delete(chave); throw e; }
      // Cobrar ou autorizar precisa de resposta da base: não fica na fila (ficaria «a mais», sem cobrança). A base pode ter
      // gravado antes de a resposta se perder: tentar de novo leva o mesmo número e não cobra duas vezes.
      if (o.extra) {
        paPorConfirmar.set(chave, { envio, em: Date.now() });
        throw new Error("A ligação falhou antes da resposta: pode ter ficado registado. Veja o quarto e, se faltar, toque de novo (não cobra duas vezes).");
      }
    }
  }
  if (o.extra) throw new Error("Sem internet não se cobra nem se autoriza: pique «a mais», e o gerente vê-o depois.");
  const quem = euActual?.nome?.split(" ")[0];
  await enfileirar<ArgsPaPicar>("pa_picar", { reserva: o.reserva, quarto: o.quarto, quantos: o.quantos, envio },
    `Pequeno-almoço, quarto ${o.quarto}: ${o.quantos} pessoa${o.quantos === 1 ? "" : "s"}${quem ? ` (picado por ${quem})` : ""}`);
  return { quarto: null, guardado: true };
}
