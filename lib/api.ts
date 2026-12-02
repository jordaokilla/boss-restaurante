"use client";
import { supabase, supabasePublico } from "./supabase";
import type { Caixa, Casa, Categoria, EstadoCaixa, Reserva, Conta, EntradaPublica, Escolha, EstadoPublico, Eu, Factura, Forma, MenuPublico, Pagamento, Pedido, QuartoHospedado, Sala, Talao } from "./tipos";

/** Mensagem para a pessoa: a da base (já em português) ou uma genérica quando a falha é de rede. */
export function mensagem(err: unknown): string {
  const m = err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : "";
  if (!m || /fetch|network|Failed to|Load failed/i.test(m)) return "Sem ligação ao servidor. Verifique a internet e tente de novo.";
  if (/JWT|token/i.test(m)) return "A sessão terminou. Entre de novo.";
  return m;
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().schema("restaurante").rpc(fn, args);
  if (error) throw new Error(mensagem(error));
  return data as T;
}

async function rpcPublico<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabasePublico().schema("restaurante").rpc(fn, args);
  if (error) throw new Error(mensagem(error));
  return data as T;
}

/** Tabelas de configuração (salas, mesas, menu, equipa): leitura da equipa, escrita só do gerente (RLS). */
export const tabela = (nome: string) => supabase().schema("restaurante").from(nome);

/** Módulos da empresa no BOSS (esquema public): desligar o restaurante. Ligar faz-se por `api.activar`. */
export async function desligarRestaurante(): Promise<void> {
  const { error } = await supabase().rpc("company_module_deactivate", { p_module: "restaurante" });
  if (error) throw error;
}

/** Escolhe o estabelecimento em que a pessoa está a trabalhar (a mesma escolha do BOSS). Nulo = o restaurante da empresa. */
export async function escolherCasa(casa: string | null): Promise<void> {
  const { error } = await supabase().rpc("establishment_select", { _establishment: casa });
  if (error) throw new Error(mensagem(error));
}

export const api = {
  eu: () => rpc<Eu | null>("eu"),
  activar: (nome: string) => rpc<Eu>("activar", { p_nome: nome }),
  sala: () => rpc<Sala>("sala"),
  menu: () => rpc<Categoria[]>("menu"),
  abrirMesa: (mesa: string, pessoas?: number) => rpc<string>("abrir_mesa", { p_mesa: mesa, p_pessoas: pessoas ?? null }),
  abrirBalcao: () => rpc<string>("abrir_balcao"),
  pedido: (id: string) => rpc<Pedido>("pedido", { p_pedido: id }),
  adicionar: (pedido: string, item: string, quantidade = 1, nota?: string) =>
    rpc<string>("adicionar", { p_pedido: pedido, p_item: item, p_quantidade: quantidade, p_nota: nota ?? null }),
  alterarLinha: (linha: string, quantidade: number, nota?: string | null) =>
    rpc<void>("alterar_linha", { p_linha: linha, p_quantidade: quantidade, p_nota: nota ?? null }),
  enviar: (pedido: string) => rpc<number>("enviar", { p_pedido: pedido }),
  responderCliente: (pedido: string, aceitar: boolean) => rpc<number>("responder_cliente", { p_pedido: pedido, p_aceitar: aceitar }),
  anularLinha: (linha: string, motivo: string) => rpc<void>("anular_linha", { p_linha: linha, p_motivo: motivo }),
  fila: (estacao: string) => rpc<Talao[]>("fila", { p_estacao: estacao }),
  avancar: (linhas: string[], estado: "a_preparar" | "pronto" | "servido") => rpc<number>("avancar", { p_linhas: linhas, p_estado: estado }),
  pedirConta: (pedido: string) => rpc<void>("pedir_conta", { p_pedido: pedido }),
  atenderChamada: (pedido: string) => rpc<void>("atender_chamada", { p_pedido: pedido }),
  /** A conta do que falta pagar; com `linhas`, também o total da parte que uma pessoa escolheu. */
  conta: (pedido: string, linhas?: Escolha[] | null) => rpc<Conta>("conta", { p_pedido: pedido, p_linhas: linhas?.length ? linhas : null }),
  clientes: (texto: string) => rpc<{ id: string; nome: string; nif: string }[]>("clientes", { p_texto: texto }),
  /** Paga por uma pessoa: `forma`. Dividida: `partes` (somam o total; o servidor confere). */
  fecharConta: (pedido: string, forma: Forma | null, cliente?: string | null, partes?: Pagamento[] | null) =>
    rpc<Factura>("fechar_conta", { p_pedido: pedido, p_forma: forma, p_cliente: cliente ?? null, p_partes: partes ?? null }),
  /** Facturas separadas: uma pessoa paga só o que escolheu e leva a sua factura. */
  facturarParte: (pedido: string, linhas: Escolha[], forma: Forma, cliente?: string | null) =>
    rpc<Factura>("facturar_parte", { p_pedido: pedido, p_linhas: linhas, p_forma: forma, p_cliente: cliente ?? null }),
  /** Só na empresa de demonstração: volta a pôr as mesas, o menu e os pedidos de exemplo. */
  demoRepor: () => rpc<Eu>("demo_repor"),
  cancelarPedido: (pedido: string) => rpc<void>("cancelar_pedido", { p_pedido: pedido }),
  equipa: () => rpc<{ user_id: string; nome: string; email: string; gere_empresa: boolean; papel: string | null; activo: boolean; casas?: Casa[] }[]>("equipa_lista"),
  produtosBoss: (texto?: string) =>
    rpc<{ product_id: string; nome: string; categoria: string | null; foto: string | null; preco: number }[]>("produtos_boss", { p_texto: texto ?? null }),
  /** Reservas de mesa: as de um dia (por omissão, hoje), marcar ou mudar, faltou/cancelada e sentar (abre a mesa). */
  reservas: (dia?: string) => rpc<{ dia: string; reservas: Reserva[] }>("reservas", { p_dia: dia ?? null }),
  reservaGuardar: (r: { id?: string | null; nome: string; telefone: string; pessoas: number; quando: string; mesa: string | null; nota: string; duracao?: number }) =>
    rpc<Reserva>("reserva_guardar", {
      p_nome: r.nome, p_telefone: r.telefone, p_pessoas: r.pessoas, p_quando: r.quando, p_mesa: r.mesa,
      p_nota: r.nota, p_duracao: r.duracao ?? 120, p_reserva: r.id ?? null,
    }),
  reservaEstado: (id: string, estado: "cancelada" | "faltou") => rpc<Reserva>("reserva_estado", { p_reserva: id, p_estado: estado }),
  reservaSentar: (id: string, mesa?: string | null) => rpc<string>("reserva_sentar", { p_reserva: id, p_mesa: mesa ?? null }),
  /** A caixa (gaveta do dinheiro) da casa: abrir com o fundo, saídas, fecho com a contagem às cegas. */
  caixa: () => rpc<EstadoCaixa>("caixa"),
  caixaAbrir: (fundo: number) => rpc<EstadoCaixa>("caixa_abrir", { p_fundo: fundo }),
  caixaSaida: (valor: number, motivo: string) => rpc<EstadoCaixa>("caixa_saida", { p_valor: valor, p_motivo: motivo }),
  caixaFechar: (contado: number, nota?: string) => rpc<Caixa>("caixa_fechar", { p_contado: contado, p_nota: nota?.trim() || null }),
  caixaFechos: (limite = 30) => rpc<Caixa[]>("caixa_fechos", { p_limite: limite }),
  fechoDoDia: (dia?: string) =>
    rpc<{ dia: string; contas: number; facturas: number; total: number; divididas: number; separadas: number; por_forma: Partial<Record<Forma, number>>; conta_quarto?: { contas: number; total: number }; anulacoes: number }>("fecho_do_dia", { p_dia: dia ?? null }),
  /**
   * Conta do quarto (empresa com o BOSS Hotel no mesmo estabelecimento): os quartos com hóspede em casa (só o número e o
   * apelido); fechar a conta pondo-a no quarto (sem factura: factura-a o hotel no check-out); desfazer um engano (gerente).
   */
  quartosHospedados: () => rpc<QuartoHospedado[]>("quartos_hospedados"),
  contaParaQuarto: (pedido: string, reserva: string) => rpc<{ quarto: string; hospede: string; total: number; fechado: boolean }>("conta_para_quarto", { p_pedido: pedido, p_reserva: reserva }),
  contaDoQuartoDesfazer: (pedido: string) => rpc<unknown>("conta_do_quarto_desfazer", { p_pedido: pedido }),
  contaQuartoDe: (pedido: string) => rpc<{ quarto: string; hospede: string; total: number; criado_em: string } | null>("conta_quarto_de", { p_pedido: pedido }),
};

export const publico = {
  menu: (codigo: string) => rpcPublico<MenuPublico | null>("publico_menu", { p_codigo: codigo }),
  /** O cliente escreve o código que o empregado lhe deu; a resposta traz a chave desta visita. */
  entrar: (codigo: string, visita: string) => rpcPublico<EntradaPublica>("publico_entrar", { p_codigo: codigo, p_visita: visita }),
  estado: (codigo: string, chave: string | null) => rpcPublico<EstadoPublico | null>("publico_estado", { p_codigo: codigo, p_chave: chave }),
  pedir: (codigo: string, linhas: { item: string; quantidade: number; nota?: string }[], chave: string | null) =>
    rpcPublico<{ linhas: number; confirmacao: boolean }>("publico_pedir", { p_codigo: codigo, p_linhas: linhas, p_chave: chave }),
  chamar: (codigo: string, tipo: "empregado" | "conta", chave: string | null) =>
    rpcPublico<void>("publico_chamar", { p_codigo: codigo, p_tipo: tipo, p_chave: chave }),
};
