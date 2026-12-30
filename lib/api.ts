"use client";
import { emSessaoPin, supabase, supabaseConta, supabasePublico } from "./supabase";
import { marcarLigado, marcarSemRede } from "./sem-rede/ligacao";
import type { AnulacaoDoDia, AvisoSemRede, QuiosqueSemPagar, TotalTpa, AnulacaoPedida, ChamadaEquipa, ChamadasEquipa, Caixa, RelatorioCaixa, RetiradaDoDia, Casa, ContaDeHoje, FilaDaCaixa, PessoaDaCaixa, EstadoDoMeuPin, PorqueSemPin, ListaDeTerminais, Categoria, EstadoCaixa, Reserva, Conta, EntradaPublica, Escolha, EstadoPublico, Eu, Factura, Forma, MenuPublico, Pagamento, PaQuarto, Pedido, PequenoAlmoco, QuartoHospedado, HotelDosQuartos, RespostaSemRede, Sala, Talao } from "./tipos";

export const SEM_LIGACAO = "Sem ligação ao servidor. Verifique a internet e tente de novo.";

/** A falha é de rede (sem internet, servidor fora de alcance), e não uma resposta da base. */
export function eFalhaDeRede(err: unknown): boolean {
  const m = err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : String(err ?? "");
  return !m || m === SEM_LIGACAO || /fetch|network|Failed to|Load failed/i.test(m);
}

/** Mensagem para a pessoa: a da base (já em português) ou uma genérica quando a falha é de rede. */
export function mensagem(err: unknown): string {
  const m = err && typeof err === "object" && "message" in err ? String((err as { message: unknown }).message) : "";
  if (!m || /fetch|network|Failed to|Load failed/i.test(m)) return SEM_LIGACAO;
  if (/JWT|token/i.test(m)) return "A sessão terminou. Entre de novo.";
  return m;
}

/** A sessão do PIN acabou no servidor (Sair noutro sítio, terminal desligado, fim do turno…): lib/sessao.tsx ouve. */
export const PIN_TERMINOU = "boss:pin-terminou";
/** Um pedido foi enviado para a cozinha (o terminal pode bloquear-se logo a seguir). */
export const PEDIDO_ENVIADO = "boss:pedido-enviado";

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  let resposta;
  try {
    resposta = await supabase().schema("restaurante").rpc(fn, args);
  } catch (err) {
    if (eFalhaDeRede(err)) marcarSemRede();
    throw new Error(mensagem(err));
  }
  const { data, error } = resposta;
  // A peça «sem internet» (lib/sem-rede) sabe assim se há ligação, sem esperar pela sonda.
  if (error && eFalhaDeRede(error)) marcarSemRede();
  else marcarLigado();
  if (error) {
    // restaurante._pin_pre_request responde PT401 quando o bilhete do PIN já não vale.
    if (emSessaoPin() && (error.code === "PT401" || /JWT|token/i.test(error.message ?? ""))) {
      window.dispatchEvent(new Event(PIN_TERMINOU));
    }
    throw new Error(mensagem(error));
  }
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
  const { error } = await supabaseConta().rpc("company_module_deactivate", { p_module: "restaurante" });
  if (error) throw error;
}

/** Escolhe o estabelecimento em que a pessoa está a trabalhar (a mesma escolha do BOSS). Nulo = o restaurante da empresa. */
export async function escolherCasa(casa: string | null): Promise<void> {
  const { error } = await supabaseConta().rpc("establishment_select", { _establishment: casa });
  if (error) throw new Error(mensagem(error));
}

/**
 * A ficha de quem tem a sessão. Ao empregado de mesa junta-se `caixa`: se tem a caixa desta casa (papel «Caixa» em
 * Gestão › Equipa). Se a pergunta falhar, fica sem o papel de caixa (os ecrãs da caixa continuam a perguntar à base).
 */
async function euComCaixa(): Promise<Eu | null> {
  const eu = await rpc<Eu | null>("eu");
  if (!eu) return eu;
  if (eu.papel === "gerente") return { ...eu, caixa: true };
  if (eu.papel !== "empregado" || !eu.activo) return { ...eu, caixa: false };
  try {
    const c = await rpc<EstadoCaixa>("caixa");
    return { ...eu, caixa: !!c.pode_caixa };
  } catch {
    return { ...eu, caixa: false };
  }
}

export const api = {
  eu: euComCaixa,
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
  /** Só a nota de um artigo por confirmar (pedido do cliente) ou por enviar: o empregado junta o que combinou com o cliente. */
  notaLinha: (linha: string, nota: string) => rpc<void>("nota_linha", { p_linha: linha, p_nota: nota }),
  enviar: async (pedido: string) => {
    const n = await rpc<number>("enviar", { p_pedido: pedido });
    window.dispatchEvent(new Event(PEDIDO_ENVIADO));
    return n;
  },
  responderCliente: (pedido: string, aceitar: boolean) => rpc<number>("responder_cliente", { p_pedido: pedido, p_aceitar: aceitar }),
  anularLinha: (linha: string, motivo: string, quantidade?: number | null) =>
    rpc<void>("anular_linha", { p_linha: linha, p_motivo: motivo, p_quantidade: quantidade ?? null }),
  /** O empregado pede ao gerente para anular um artigo já enviado. Para o gerente, anula logo (`anulado`). */
  anulacaoPedir: (linha: string, motivo: string, quantidade?: number | null) =>
    rpc<{ anulado: boolean; pedido?: string }>("anulacao_pedir", { p_linha: linha, p_motivo: motivo, p_quantidade: quantidade ?? null }),
  /** O gerente aprova ou recusa. `mensagem` quando já não havia nada a anular (conta paga entretanto). */
  anulacaoDecidir: (id: string, aceitar: boolean, nota?: string | null) =>
    rpc<{ aceite: boolean; sem_efeito?: boolean; mensagem?: string }>("anulacao_decidir", { p_id: id, p_aceitar: aceitar, p_nota: nota ?? null }),
  anulacoesPendentes: () => rpc<AnulacaoPedida[]>("anulacoes_pendentes"),
  /** Regista que a conta foi impressa antes de pagar, com o total que o cliente viu. */
  consultaRegistar: (pedido: string) => rpc<void>("consulta_registar", { p_pedido: pedido }),
  // Com as anulações dos últimos minutos, para a estação parar o que já não é para fazer.
  fila: (estacao: string) => rpc<Talao[]>("fila", { p_estacao: estacao, p_com_anuladas: true }),
  avancar: (linhas: string[], estado: "a_preparar" | "pronto" | "servido") => rpc<number>("avancar", { p_linhas: linhas, p_estado: estado }),
  pedirConta: (pedido: string) => rpc<void>("pedir_conta", { p_pedido: pedido }),
  atenderChamada: (pedido: string) => rpc<void>("atender_chamada", { p_pedido: pedido }),
  /** A conta do que falta pagar; com `linhas`, também o total da parte que uma pessoa escolheu. */
  conta: (pedido: string, linhas?: Escolha[] | null) => rpc<Conta>("conta", { p_pedido: pedido, p_linhas: linhas?.length ? linhas : null }),
  clientes: (texto: string) => rpc<{ id: string; nome: string; nif: string }[]>("clientes", { p_texto: texto }),
  /** Cliente novo do BOSS, só com nome e NIF. Se a empresa já tiver esse NIF, devolve esse cliente (`existia`). */
  clienteNovo: (nome: string, nif: string) =>
    rpc<{ id: string; nome: string; nif: string; existia: boolean }>("cliente_novo", { p_nome: nome, p_nif: nif }),
  /** Paga por uma pessoa: `forma`. Dividida: `partes` (somam o total; o servidor confere). */
  /**
   * `versao`: a da conta que a pessoa viu (se mudou entretanto, a base recusa). `tentativa`: a mesma em cada repetição
   * do mesmo pagamento, para uma resposta perdida na rede não emitir duas facturas.
   */
  fecharConta: (pedido: string, forma: Forma | null, cliente?: string | null, partes?: Pagamento[] | null, versao?: string | null, tentativa?: string | null) =>
    rpc<Factura>("fechar_conta", { p_pedido: pedido, p_forma: forma, p_cliente: cliente ?? null, p_partes: partes ?? null, p_versao: versao ?? null, p_chave: tentativa ?? null }),
  /** Facturas separadas: uma pessoa paga só o que escolheu e leva a sua factura. */
  facturarParte: (pedido: string, linhas: Escolha[], forma: Forma, cliente?: string | null, tentativa?: string | null) =>
    rpc<Factura>("facturar_parte", { p_pedido: pedido, p_linhas: linhas, p_forma: forma, p_cliente: cliente ?? null, p_chave: tentativa ?? null }),
  /** Mesa: código novo para o telemóvel; os telemóveis que tinham entrado saem. */
  codigoNovo: (pedido: string) => rpc<{ codigo: string; sairam: number }>("codigo_novo", { p_pedido: pedido }),
  /** Só na empresa de demonstração: volta a pôr as mesas, o menu e os pedidos de exemplo. */
  demoRepor: () => rpc<Eu>("demo_repor"),
  cancelarPedido: (pedido: string) => rpc<void>("cancelar_pedido", { p_pedido: pedido }),
  equipa: () => rpc<{ user_id: string; nome: string; email: string; gere_empresa: boolean; papel: string | null; activo: boolean; casas?: Casa[]; sem_pin?: PorqueSemPin | null }[]>("equipa_lista"),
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
  /** O resumo de uma caixa para imprimir: quem gere, de qualquer caixa; os outros, só da que acabaram de fechar. */
  caixaRelatorio: (caixa: string) => rpc<RelatorioCaixa>("caixa_relatorio", { p_caixa: caixa }),
  /** Papel «Caixa»: quem, entre os empregados de mesa desta casa, tem a caixa (só o gerente vê e muda). */
  caixaPessoas: () => rpc<PessoaDaCaixa[]>("caixa_pessoas"),
  caixaPermissao: (pessoa: string, pode: boolean) => rpc<PessoaDaCaixa[]>("caixa_permissao", { p_user: pessoa, p_pode: pode }),
  /** A caixa principal desta casa (uma pessoa com o papel «Caixa»); nulo = nenhuma. */
  caixaPrincipal: (pessoa: string | null) => rpc<PessoaDaCaixa[]>("caixa_principal_definir", { p_user: pessoa }),
  /** O tablet manda imprimir na caixa: a conta da mesa (sem factura) ou o talão de uma factura. */
  caixaImprimir: (pedido: string, factura?: string | null) => rpc<{ para: string[] }>("caixa_imprimir", { p_pedido: pedido, p_factura: factura ?? null }),
  /** A fila de impressão da caixa (vazia para quem não é a caixa que imprime). */
  caixaImpressoes: () => rpc<FilaDaCaixa>("caixa_impressoes"),
  caixaImpressaoTratada: (id: string, impresso: boolean) => rpc<FilaDaCaixa>("caixa_impressao_tratada", { p_id: id, p_impresso: impresso }),
  /** «Só se vende com a caixa aberta» nesta casa (só quem gere a empresa). */
  caixaObrigatoria: (ligado: boolean) => rpc<EstadoCaixa>("caixa_obrigatoria", { p_valor: ligado }),
  /** As contas fechadas no dia de serviço de hoje, nesta casa, por toda a equipa. */
  contasDeHoje: () => rpc<{ dia: string; contas: ContaDeHoje[] }>("contas_de_hoje"),
  fechoDoDia: (dia?: string) =>
    rpc<{ dia: string; contas: number; facturas: number; total: number; divididas: number; separadas: number; por_forma: Partial<Record<Forma, number>>; conta_quarto?: { contas: number; total: number }; anulacoes: number; anulacoes_valor?: number; anulacoes_lista?: AnulacaoDoDia[]; retiradas?: number; retiradas_valor?: number; retiradas_lista?: RetiradaDoDia[]; anulacoes_por_decidir?: number; sem_rede_avisos?: AvisoSemRede[]; tpa?: TotalTpa | null; quiosque_sem_pagar?: QuiosqueSemPagar[] }>("fecho_do_dia", { p_dia: dia ?? null }),
  tpaGuardar: (dia: string, total: number | null) => rpc<Awaited<ReturnType<typeof api.fechoDoDia>>>("tpa_guardar", { p_dia: dia, p_total: total }),
  /**
   * Conta do quarto (empresa com o BOSS Hotel no mesmo estabelecimento): os quartos com hóspede em casa (só o número e o
   * apelido); fechar a conta pondo-a no quarto (sem factura: factura-a o hotel no check-out); desfazer um engano (gerente).
   */
  quartosHospedados: () => rpc<QuartoHospedado[]>("quartos_hospedados"),
  contaParaQuarto: (pedido: string, reserva: string) => rpc<{ quarto: string; hospede: string; total: number; fechado: boolean }>("conta_para_quarto", { p_pedido: pedido, p_reserva: reserva }),
  contaDoQuartoDesfazer: (pedido: string) => rpc<unknown>("conta_do_quarto_desfazer", { p_pedido: pedido }),
  /**
   * Os artigos que este aparelho enviou para a cozinha sem internet (lib/semRede.ts). A base nunca faz o mesmo envio
   * duas vezes (`envio`), junta-os ao pedido certo e responde «feito», «aviso» (ficou, mas não exactamente) ou «recusado».
   */
  pedidoSemRede: (a: { envio: string; local: string; pedido: string | null; mesa: string | null; pessoas: number | null; linhas: { item: string; nome: string; quantidade: number; nota: string | null; preco: number }[]; feitaEm: string; aparelho: string }) =>
    rpc<RespostaSemRede>("pedido_sem_rede", {
      p_envio: a.envio, p_local: a.local, p_pedido: a.pedido, p_mesa: a.mesa, p_pessoas: a.pessoas, p_linhas: a.linhas,
      p_feita_em: a.feitaEm, p_aparelho: a.aparelho,
    }),
  /** A cozinha, o bar ou a caixa chamam o empregado de sala (com pedido: quem abriu a mesa ou o balcão). */
  chamarEmpregado: (pedido: string | null, motivo: string | null, estacao?: string | null) =>
    rpc<ChamadaEquipa>("chamar_empregado", { p_pedido: pedido, p_motivo: motivo, p_estacao: estacao ?? null }),
  chamadasEquipa: (estacao?: string | null) => rpc<ChamadasEquipa>("chamadas_equipa", { p_estacao: estacao ?? null }),
  /** «Vou já»: a chamada sai da sala e quem chamou vê quem vem. */
  chamadaVou: (id: string) => rpc<ChamadaEquipa>("chamada_vou", { p_id: id }),
  chamadaCancelar: (id: string) => rpc<void>("chamada_cancelar", { p_id: id }),
  /** Gestão: a que hotel vão as contas do quarto deste restaurante, e escolhê-lo (só quem gere a empresa). */
  hotelDosQuartos: () => rpc<HotelDosQuartos>("hotel_dos_quartos"),
  escolherHotelDosQuartos: (hotel: string | null) => rpc<HotelDosQuartos>("hotel_dos_quartos_escolher", { p_hotel: hotel }),
  contaQuartoDe: (pedido: string) => rpc<{ quarto: string; hospede: string; total: number; criado_em: string } | null>("conta_quarto_de", { p_pedido: pedido }),
  // Pequeno-almoço dos hóspedes (empresas com hotel e restaurante; a base decide e recusa o resto).
  pequenoAlmocoLigado: () => rpc<boolean>("pequeno_almoco_ligado"),
  pequenoAlmoco: () => rpc<PequenoAlmoco>("pequeno_almoco"),
  /** `envio`: número único do toque (a base nunca o conta duas vezes). `feitoEm` só para toques feitos sem internet. */
  pequenoAlmocoPicar: (o: { reserva: string; quantos: number; extra?: "servir" | "cobrar" | null; envio: string; feitoEm?: string | null }) =>
    rpc<PaQuarto>("pequeno_almoco_picar", { p_reserva: o.reserva, p_quantos: o.quantos, p_extra: o.extra ?? null, p_envio: o.envio, p_feito_em: o.feitoEm ?? null }),
  pequenoAlmocoDesfazer: (registo: string, motivo?: string | null) => rpc<PaQuarto>("pequeno_almoco_desfazer", { p_registo: registo, p_motivo: motivo ?? null }),
};

/**
 * Entrada com PIN (migrações restaurante_pin* do appbossao). O PIN é de cada pessoa e só ela o cria ou muda, com a
 * palavra-passe. O gerente activa aparelhos, vê quem está bloqueado, desbloqueia e apaga o PIN de alguém (a pessoa
 * cria um novo). Com uma sessão do PIN, a base recusa toda a gestão de terminais e de PIN (só lê).
 */
export const pinApi = {
  estado: () => rpc<EstadoDoMeuPin | null>("pin_estado"),
  criar: (pin: string) => rpc<EstadoDoMeuPin>("pin_criar", { p_pin: pin }),
  /** Sem pessoa: apaga o seu. Com pessoa: o gerente apaga o PIN dela. */
  apagar: (pessoa?: string) => rpc<boolean>("pin_apagar", { p_user: pessoa ?? null }),
  desbloquear: (pessoa: string) => rpc<boolean>("pin_desbloquear", { p_user: pessoa }),
  /** A sessão actual veio do PIN e ainda vale (terminal ligado, turno, pessoa ainda na equipa e na casa). */
  sessaoActual: () => rpc<boolean>("pin_sessao_actual"),
  /** «Sair» no terminal: o bilhete deixa de valer logo, no servidor. */
  terminarSessao: () => rpc<boolean>("pin_sessao_terminar"),
  terminais: () => rpc<ListaDeTerminais>("terminais_lista"),
  registar: (nome: string) => rpc<{ id: string; nome: string; segredo: string; casa: string | null }>("terminal_registar", { p_nome: nome }),
  mudar: (id: string, nome: string, minutos: number, aposPedido: boolean) =>
    rpc<unknown>("terminal_mudar", { p_terminal: id, p_nome: nome, p_bloqueio_minutos: minutos, p_bloquear_apos_pedido: aposPedido }),
  desligar: (id: string) => rpc<{ id: string; sessoes_terminadas: number }>("terminal_desligar", { p_terminal: id }),
  desbloquearTerminal: (id: string) => rpc<boolean>("terminal_desbloquear", { p_terminal: id }),
};

export const publico = {
  menu: (codigo: string) => rpcPublico<MenuPublico | null>("publico_menu", { p_codigo: codigo }),
  /** O cliente escreve o código que o empregado lhe deu; a resposta traz a chave desta visita. */
  entrar: (codigo: string, visita: string, aparelho: string | null) =>
    rpcPublico<EntradaPublica>("publico_entrar", { p_codigo: codigo, p_visita: visita, p_aparelho: aparelho }),
  estado: (codigo: string, chave: string | null) => rpcPublico<EstadoPublico | null>("publico_estado", { p_codigo: codigo, p_chave: chave }),
  pedir: (codigo: string, linhas: { item: string; quantidade: number; nota?: string }[], chave: string | null) =>
    rpcPublico<{ linhas: number; confirmacao: boolean }>("publico_pedir", { p_codigo: codigo, p_linhas: linhas, p_chave: chave }),
  chamar: (codigo: string, tipo: "empregado" | "conta", chave: string | null) =>
    rpcPublico<void>("publico_chamar", { p_codigo: codigo, p_tipo: tipo, p_chave: chave }),
};
