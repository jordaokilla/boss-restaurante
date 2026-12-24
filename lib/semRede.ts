"use client";
/**
 * O restaurante sem internet: liga a peça comum (lib/sem-rede) às funções do esquema `restaurante`.
 *
 *  - Âmbito: as cópias, a fila e os pedidos deste aparelho são da pessoa e da casa (estabelecimento).
 *  - Leituras com cópia: a sala, o menu e cada pedido aberto que a pessoa viu.
 *  - Sem internet, o empregado abre a mesa ou a venda ao balcão neste aparelho, junta os artigos e envia: o aparelho
 *    imprime o talão para a cozinha e o bar e guarda o envio na fila. Cada mesa fica num só aparelho durante a falha
 *    (os outros não a vêem até a ligação voltar; se dois a abrirem, a base junta os artigos e avisa).
 *  - Não se fecham contas nem se emitem facturas sem internet: a conta fecha-se como sempre quando a ligação voltar.
 */
import { api, eFalhaDeRede } from "./api";
import { SUPABASE_KEY, SUPABASE_URL } from "./config";
import { imprimirPedido } from "./imprimirPedido";
import { prepararImpressaoSemRede } from "./imprimirTalao";
import { ambitoActual, apagarCopias, definirAmbito, guardarCopia, lerCopia } from "./sem-rede/copias";
import { apagarFila, definirFalhaDeRede, definirSessaoTerminada, enfileirar, enviarJa, filaActual, mudouAmbito, ouvirFila, porEnviar, registarEnviador, type Accao, type RespostaEnvio } from "./sem-rede/fila";
import { definirSonda, estaLigado } from "./sem-rede/ligacao";
import { lerComCopia } from "./sem-rede/react";
import type { Artigo, Eu, RespostaSemRede } from "./tipos";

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

/** O pedido deste aparelho com este número, ou o que está ligado a este pedido do BOSS. */
export function pedidoLocal(id: string | null | undefined): PedidoLocal | null {
  if (!id) return null;
  return locais.find((l) => l.id === id || l.pedido === id) ?? null;
}

export const nomeLocal = (l: Pick<PedidoLocal, "tipo" | "mesa_nome" | "numero">) =>
  l.tipo === "mesa" ? `Mesa ${l.mesa_nome}` : `Balcão S${l.numero}`;

/**
 * Abre, neste aparelho, a mesa ou a venda ao balcão (sem mesa). `existente`: o pedido do BOSS que a mesa já tinha
 * (da cópia da sala), a que os artigos se vão juntar.
 */
export async function abrirLocal(o: { mesa: string | null; mesa_nome: string | null; existente: string | null; pessoas?: number | null }): Promise<PedidoLocal> {
  const ja = o.existente ? pedidoLocal(o.existente) : o.mesa ? locais.find((l) => l.mesa === o.mesa) ?? null : null;
  if (ja) return ja;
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
      : [...l.por_enviar, { id: uuid(), item: a.id, nome: a.nome, preco: a.preco, quantidade: 1, nota: null, estacao_id: estacao }];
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
  }, `${nomeLocal(l)}: ${n === 1 ? "1 artigo" : `${n} artigos`} para a cozinha`);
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
    const mudouAqui = voltar.length > 0 || mapeados.some((e, i) => e !== l.enviados[i]) || pedido !== l.pedido;
    const x = mudouAqui ? { ...l, enviados, pedido, por_enviar: [...l.por_enviar, ...voltar] } : l;
    if (x !== l) mudou = true;
    if (x.por_enviar.length === 0 && x.enviados.length > 0 && !x.enviados.some(porChegar)) {
      mudou = true;
      continue;
    }
    novos.push(x);
  }
  if (mudou) await gravarLocais(novos);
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
