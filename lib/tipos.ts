export type Papel = "gerente" | "empregado" | "cozinha" | "bar";

export interface Estacao { id: string; nome: string; tipo: "cozinha" | "bar" }

export interface Eu {
  user_id: string;
  nome: string | null;
  company_id: string | null;
  empresa: string | null;
  gere_empresa: boolean;
  /** O restaurante está configurado e o módulo não está desligado. */
  activo: boolean;
  /** Estado do módulo Restaurante na empresa: «suspenso» = o plano já não o inclui (só se fecha o que está aberto). */
  modulo: "activo" | "suspenso" | "desligado";
  /** O restaurante já foi configurado alguma vez (voltar a ligar traz tudo de volta). */
  ja_configurado: boolean;
  /** É a empresa de demonstração dos comerciais: dados de exemplo, repostos sozinhos. */
  demonstracao: boolean;
  /** Porque é que o módulo não se pode ligar agora (plano, subscrição); nulo = pode. */
  bloqueio: string | null;
  papel: Papel | null;
  /**
   * Empregado de mesa com permissão de caixa nesta casa (papel «Caixa» em Gestão › Equipa): abre e fecha a caixa e vê
   * as vendas de hoje. O gerente também. Lido de restaurante.caixa() ao entrar (lib/api.ts, `eu`).
   */
  caixa?: boolean;
  restaurante: { nome: string; cliente_pode_pedir: boolean; pedidos_directos: boolean; codigo_visita: boolean; largura_talao: 58 | 80 } | null;
  estacoes: Estacao[];
  /** Estabelecimento (casa) em que a pessoa está a trabalhar; nulo nas empresas sem estabelecimentos. */
  casa?: Casa | null;
  /** Está na equipa de um ou mais estabelecimentos e não gere a empresa: só trabalha neles. */
  preso_a_casas?: boolean;
  /** Estabelecimentos em que a pessoa pode trabalhar: os dela, ou todos para quem gere a empresa (vazio nas empresas sem estabelecimentos). */
  casas?: (Casa & { configurado: boolean })[];
  /** A empresa tem restaurantes por estabelecimento e esta pessoa ainda não foi posta em nenhum (no BOSS). */
  sem_casa?: boolean;
  /** A empresa tem um restaurante sem estabelecimento (o de antes de haver casas). */
  restaurante_da_empresa?: boolean;
}

/** Estabelecimento da empresa no BOSS (Configurações › Estabelecimentos): cada um tem o seu restaurante. */
export interface Casa { id: string; nome: string }

export type EstadoPedido = "aberto" | "conta_pedida" | "fechado" | "anulado";

export interface PedidoResumo {
  id: string;
  numero: number;
  tipo: "mesa" | "balcao";
  mesa_id: string | null;
  mesa_nome: string | null;
  pessoas: number | null;
  estado: EstadoPedido;
  aberto_em: string;
  chamada_em: string | null;
  conta_pedida_em: string | null;
  /** Código de 4 algarismos que o empregado diz ao cliente para pedir pelo QR; nulo quando não se usa. */
  codigo_visita: string | null;
  /** O que falta pagar (pedido em curso) ou o que foi facturado (pedido fechado). */
  total: number;
  /** O que já foi facturado, quando há facturas separadas. */
  pago: number;
  por_confirmar: number;
  por_enviar: number;
  prontos: number;
  /** Enviados e ainda não servidos (nem pagos). Numa mesa, a conta só fecha quando isto for 0. */
  por_entregar?: number;
  /** Telemóveis que entraram nesta mesa com o código da visita. */
  telemoveis?: number;
  /** A visita recebeu demasiados códigos errados: só se entra depois de o empregado mudar o código. */
  codigo_fechado?: boolean;
  /** Pedidos de anulação à espera do gerente. */
  anulacoes_pedidas?: number;
  /** Quando a conta foi impressa pela última vez antes de pagar (consulta de mesa). */
  consulta_impressa_em?: string | null;
}

/** Um empregado pediu ao gerente para anular um artigo já enviado. */
export interface AnulacaoPedida {
  id: string;
  pedido: string;
  linha: string;
  nome: string;
  quantidade: number;
  motivo: string;
  em: string;
  onde: string;
  valor: number;
  estado: EstadoLinha;
  por: string | null;
  /** Pedido feito por um caixa: só o gerente o decide. */
  so_gerente?: boolean;
}

/** Um artigo anulado no dia (fecho do dia). */
export interface AnulacaoDoDia {
  id: string; pedido: string; onde: string; artigo: string; quantidade: number; valor: number; motivo: string | null;
  por: string | null; aprovado_por?: string | null; antes?: EstadoLinha | null; quando: string;
}

/** Um artigo tirado da conta antes de enviar depois de a conta ser impressa, ou de uma mesa cancelada (fecho do dia). */
export interface RetiradaDoDia {
  id: string; pedido: string; onde: string; artigo: string; quantidade: number; valor: number;
  como: "tirado" | "reduzido" | "mesa_cancelada"; depois_da_consulta: boolean; por: string | null; quando: string;
}

/** O que chegou sem internet com aviso (fecho do dia): uma cobrança que não bateu com a conta ou um envio de pedido. */
export interface AvisoSemRede {
  tipo: "cobranca" | "envio" | "envio_recusado"; quando: string; chegou_em: string; pedido: string | null; onde: string | null;
  factura: string | null; total: number | null; mensagem: string; por: string | null;
}

/** Pedido do quiosque para pagar ao balcão que caducou ou de que o cliente desistiu, sem nunca chegar a uma conta (fecho do dia). */
export interface QuiosqueSemPagar {
  id: string; codigo: string; hora: string; total: number; modo: string; dia: string;
  como: "desistiu" | "caducou"; impresso: boolean; linhas: { nome: string; quantidade: number | null }[] | null;
}

/** O total que o terminal Multicaixa (TPA) deu no fim do dia, escrito pelo gerente no fecho (opcional). */
export interface TotalTpa { total: number; por: string | null; em: string }

export interface MesaSala { id: string; nome: string; lugares: number; pedido: PedidoResumo | null }
export interface Sala { areas: { id: string; nome: string; mesas: MesaSala[] }[]; balcao: PedidoResumo[] }

export type EstadoLinha = "por_confirmar" | "por_enviar" | "enviado" | "a_preparar" | "pronto" | "servido" | "anulado";

export interface Linha {
  id: string;
  product_id: string | null;
  nome: string;
  quantidade: number;
  nota: string | null;
  preco: number;
  estado: EstadoLinha;
  origem: "equipa" | "cliente";
  estacao_id: string | null;
  /** Quanto desta linha já foi facturado (facturas separadas). */
  facturada: number;
  criado_em: string;
  anulado_motivo: string | null;
  /** Quando ficou pronto e quem o marcou (só depois da migração 20270662090000 do appbossao). */
  pronto_em?: string | null;
  pronto_por_nome?: string | null;
  /** Quando foi servido e quem o marcou. */
  servido_em?: string | null;
  servido_por_nome?: string | null;
}

export interface Pedido extends PedidoResumo {
  linhas: Linha[];
  facturas: FacturaDoPedido[];
  pagamentos: Pagamento[];
  fechado_em: string | null;
  /** Pedidos de anulação desta conta à espera do gerente. */
  anulacoes?: AnulacaoPedida[];
}

export interface Artigo {
  id: string;
  product_id: string;
  nome: string;
  descricao: string | null;
  preco: number;
  foto: string | null;
  esgotado: boolean;
  visivel: boolean;
}
export interface Categoria { id: string; nome: string; estacao_id: string | null; itens: Artigo[] }

export interface Talao {
  lote: string;
  pedido_id: string;
  numero: number;
  tipo: "mesa" | "balcao";
  mesa_nome: string | null;
  /** "anulado": todo o talão foi anulado há poucos minutos (a estação vê o aviso para parar). */
  estado: "enviado" | "a_preparar" | "pronto" | "anulado";
  /** O pedido já foi pago (venda ao balcão): é a estação que entrega ao cliente. */
  pago?: boolean;
  desde: string;
  pronto_em: string | null;
  anulado_em?: string | null;
  linhas: { id: string; nome: string; quantidade: number; nota: string | null; estado: EstadoLinha; anulado_motivo?: string | null }[];
}

export type Forma = "numerario" | "multicaixa" | "transferencia";

/** Uma parte do pagamento de uma conta (uma só, se não foi dividida). */
export interface Pagamento { forma: Forma; valor: number }

export interface Conta {
  pedido: PedidoResumo;
  linhas: { nome: string; quantidade: number; total: number }[];
  subtotal: number;
  iva: number;
  total: number;
  /** Linhas ainda por pagar, uma a uma, para as facturas separadas. */
  por_pagar: { id: string; nome: string; nota: string | null; quantidade: number; preco: number; estado?: EstadoLinha }[];
  facturas: FacturaDoPedido[];
  /** Totais da parte escolhida, quando se pede a conta de uma escolha. */
  parte: { subtotal: number; iva: number; total: number } | null;
  cliente: { id: string; nome: string; nif: string } | null;
  /** Impressão digital da conta: se mudar entre ver e emitir, a base recusa («A conta mudou entretanto»). */
  versao?: string;
}

/** Uma Factura-Recibo já emitida para um pedido (uma só, ou várias nas contas separadas). */
export interface FacturaDoPedido { id: string; invoice_id: string | null; numero: string; cliente: string | null; total: number; criado_em: string; pagamentos: Pagamento[] }

/** O que a base devolve ao emitir uma factura. `fechado` diz se o pedido ficou fechado; `falta` é o que sobra por pagar. */
export interface Factura {
  factura_id: string;
  invoice_id: string;
  factura_numero: string;
  total: number;
  public_token: string;
  pagamentos: Pagamento[];
  fechado: boolean;
  falta: number;
}

/** O que uma pessoa escolhe pagar numa conta separada. */
export interface Escolha { linha: string; quantidade: number }

export interface MenuPublico { restaurante: string; mesa: string; pode_pedir: boolean; codigo_visita: boolean; categorias: Categoria[] }
export interface EstadoPublico {
  aberta: boolean;
  /** A mesa está aberta, mas este telemóvel ainda não escreveu o código da visita. */
  precisa_codigo?: boolean;
  estado?: EstadoPedido;
  chamada?: boolean;
  total?: number;
  linhas?: { nome: string; quantidade: number; nota: string | null; estado: EstadoLinha; preco: number }[];
}

/** Resposta ao código da visita: a chave que o telemóvel guarda, ou porque não entrou. */
export type EntradaPublica = { ok: true; chave: string | null } | { ok: false; motivo: "fechada" | "errado" | "bloqueado" | "mudar_codigo" };

/** Uma saída de dinheiro da gaveta, com o motivo. */
export interface SaidaCaixa { id: string; valor: number; motivo: string; quando: string; por: string | null }

/**
 * Uma caixa (abertura com fundo até ao fecho com a contagem). `numerario`, `esperado` e, depois do fecho, `diferenca` só
 * vêm para quem gere, também no último fecho: quem fecha conta o dinheiro às cegas. A excepção é a resposta de
 * `caixa_fechar`, que os traz sempre a quem acabou de contar. Sem `diferenca`, o ecrã não diz se a caixa estava certa.
 */
export interface Caixa {
  id: string;
  fundo: number;
  aberta_em: string;
  aberta_por: string | null;
  fechada_em: string | null;
  fechada_por: string | null;
  saidas: SaidaCaixa[];
  saidas_total: number;
  contado: number | null;
  nota: string | null;
  numerario?: number;
  esperado?: number;
  diferenca?: number;
}

/** Uma conta (mesa ou balcão) que ficou por pagar no momento do fecho da caixa. */
export interface ContaAbertaNoFecho { pedido: string; onde: string; total: number; aberto_em: string; aberto_por: string | null }

/** Um artigo anulado durante o turno (para o resumo do fecho). */
export interface AnulacaoDoTurno { id: string; onde: string; artigo: string; quantidade: number; valor: number; motivo: string | null; por: string | null; quando: string }

/** Um movimento da gaveta (entrada ou saída), como vem no relatório da caixa. */
export interface MovimentoCaixa extends SaidaCaixa { tipo?: "entrada" | "saida"; anulada_em?: string | null }

/**
 * O resumo de uma caixa para imprimir (restaurante.caixa_relatorio): quem gere vê o de qualquer caixa; os outros só o
 * da caixa que acabaram de fechar. `abertas` vem nulo nos fechos antigos, que não guardaram as contas abertas.
 */
export interface RelatorioCaixa {
  casa: string | null;
  empresa: string | null;
  largura_talao: 58 | 80 | null;
  caixa: Omit<Caixa, "saidas"> & { entradas_total?: number; saidas: MovimentoCaixa[] };
  facturas: number;
  pedidos?: number;
  total: number;
  por_forma: Partial<Record<Forma, number>>;
  artigos: { nome: string; quantidade: number; total: number }[];
  conta_quarto: { contas: number; total: number };
  anulacoes: AnulacaoDoTurno[];
  abertas?: ContaAbertaNoFecho[] | null;
  abertas_total?: number | null;
  numerario_fora_caixa?: number;
}

export interface EstadoCaixa {
  gere: boolean;
  aberta: Caixa | null;
  ultima: Caixa | null;
  /** Quem gere a empresa no BOSS (só esse liga e desliga «Só se vende com a caixa aberta»). */
  gere_empresa?: boolean;
  /** Esta pessoa tem permissão de caixa nesta casa (gerente, ou papel «Caixa»). */
  pode_caixa?: boolean;
  /** Os nomes de quem pode abrir e fechar esta caixa (sem quem gere a empresa). */
  quem_pode?: string[];
  /** Só se vende com a caixa aberta (ligado em Gestão, ou sempre que há quiosque). */
  obrigatoria?: boolean;
}

/** Uma conta fechada hoje (restaurante.contas_de_hoje): a factura, onde foi e como se pagou. */
export interface ContaDeHoje {
  id: string;
  pedido_id: string;
  pedido: { tipo: "mesa" | "balcao"; mesa_nome: string | null; numero: number; estado: EstadoPedido };
  onde: string;
  numero: string | null;
  total: number;
  cliente: string | null;
  nif: string | null;
  formas: { forma: Forma; valor: number }[];
  criado_em: string;
  impressoes: number;
  anulada: boolean;
  agt_estado: string | null;
  agt_motivo: string | null;
}

/** O papel como aparece no ecrã: «caixa» é um empregado de mesa com permissão de caixa nesta casa. */
export type PapelNaEquipa = Papel | "caixa";

/** Uma reserva de mesa. `aviso` diz quando as pessoas não cabem nos lugares da mesa escolhida. */
export interface Reserva {
  id: string;
  nome: string;
  telefone: string | null;
  pessoas: number;
  quando: string;
  duracao: number;
  nota: string | null;
  estado: "marcada" | "sentada" | "cancelada" | "faltou";
  pedido_id: string | null;
  mesa: { id: string; nome: string; lugares: number } | null;
  criado_por: string | null;
  aviso: string | null;
}

/** Um quarto do BOSS Hotel com hóspede em casa, para «pôr na conta do quarto» (só o número e o apelido). */
export interface QuartoHospedado { reserva_id: string; quarto: string; hospede: string; saida: string }
/** restaurante.hotel_dos_quartos: o hotel ligado (e porquê), a escolha gravada e os hotéis da empresa com quartos. */
export interface HotelDosQuartos {
  ligado: string | null;
  como: "mesma_casa" | "escolhido" | "unico" | null;
  escolhido: string | null;
  /** Mais de um hotel com quartos e nenhum ligado (vem também a quem gere só a casa, que não recebe a lista). */
  por_escolher?: boolean;
  /** O BOSS Hotel está desligado na empresa: nada ligado e a lista vazia. */
  hotel_desligado?: boolean;
  hoteis: { id: string; nome: string; casa: string | null; quartos: number }[];
}

/** O meu PIN (restaurante.pin_estado). `motivo`: porque não pode ter PIN. */
/** Porque é que a pessoa não pode ter PIN (restaurante._pin_porque). */
export interface PorqueSemPin {
  tipo: "gere_empresa" | "nivel" | "outra_empresa" | "departamento_extra" | "menus" | "contabilista";
  nivel?: string;
  departamento?: string | null;
}
export interface EstadoDoMeuPin { pode: boolean; tem_pin: boolean; motivo: "gere_empresa" | "sem_equipa" | null; porque?: PorqueSemPin | null }

/** Gestão › Terminais (restaurante.terminais_lista). */
export interface TerminalDaCasa {
  id: string;
  nome: string;
  criado_em: string;
  ultimo_uso_em: string | null;
  criado_por: string | null;
  bloqueio_minutos: number;
  bloquear_apos_pedido: boolean;
  bloqueado_ate: string | null;
  /** O tecto do dia (120 erros): nenhum desbloqueio o apaga. */
  bloqueio_fixo: boolean;
  desbloqueios_hoje: number;
  revogado_em: string | null;
}
export interface PessoaDoPin {
  user_id: string;
  nome: string;
  tem_pin: boolean;
  pode_apagar: boolean;
  bloqueado_ate: string | null;
  bloqueada_em: number;
  bloqueio_fixo: boolean;
  desbloqueios_hoje: number;
}
export type ResultadoPin = "entrou" | "pin_errado" | "pessoa_bloqueada" | "terminal_bloqueado" | "recusado" | "sessao_falhou" | "limite";
export interface ListaDeTerminais {
  /** A sessão é do PIN: só se vê (registar, mudar, desligar e desbloquear pedem a palavra-passe). */
  so_leitura: boolean;
  terminais: TerminalDaCasa[];
  tentativas: { quando: string; terminal: string; resultado: ResultadoPin; repeticoes: number; ultimo_em: string | null; pessoa: string | null }[];
  alteracoes: { quando: string; accao: "criado" | "mudado" | "apagado" | "terminal_desligado"; pessoa: string | null; por: string | null; terminal: string | null; sessoes_terminadas: number }[];
  desbloqueios: { quando: string; accao: "desbloqueado" | "terminal_desbloqueado"; pessoa: string | null; por: string | null; terminal: string | null }[];
  equipa: PessoaDoPin[];
}

/** A resposta da base a um envio feito sem internet (restaurante.pedido_sem_rede). */
export interface RespostaSemRede {
  envio: string;
  estado: "feito" | "aviso" | "recusado";
  mensagem: string | null;
  pedido_id: string | null;
  numero: number | null;
  mesa_nome: string | null;
  linhas: number;
  feita_em: string;
  recebido_em: string;
  repetido: boolean;
}

/** Uma pessoa que pode ter a caixa (empregado de mesa desta casa). `principal`: é a caixa principal, que imprime. */
export interface PessoaDaCaixa { user_id: string; nome: string; pode_caixa: boolean; principal?: boolean }

/** Um pedido de impressão que um tablet mandou para a caixa. */
export interface PedidoDeImpressao {
  id: string;
  pedido_id: string;
  factura_id: string | null;
  tipo: "conta" | "talao";
  pedido: { tipo: "mesa" | "balcao"; mesa_nome: string | null; numero: number; estado: EstadoPedido };
  numero: string | null;
  por: string | null;
  pedido_em: string;
}

/** A fila de impressão da caixa. `recebe`: esta pessoa é a caixa que imprime (a principal, ou quem tem a caixa). */
export interface FilaDaCaixa { recebe: boolean; principal: string | null; fila: PedidoDeImpressao[] }

/**
 * A cozinha, o bar ou a caixa chamam o empregado de sala (restaurante.chamar_empregado). `para_mim`/`para_todos`: para
 * quem abriu a mesa ou o balcão, ou para toda a sala quando essa pessoa já não está. `vou`: quem respondeu «Vou já».
 */
export interface ChamadaEquipa {
  id: string;
  origem: "cozinha" | "bar" | "caixa";
  origem_nome: string;
  estacao_id: string | null;
  motivo: string | null;
  pedido: { id: string; tipo: "mesa" | "balcao"; mesa_nome: string | null; numero: number; estado: string } | null;
  para_mim: boolean;
  para_todos: boolean;
  para_nome: string | null;
  por: string;
  minha: boolean;
  chamado_em: string;
  tocado_em: string;
  vou: { nome: string; eu: boolean; em: string } | null;
  /** Só na resposta de chamar: já havia uma chamada em aberto (e `cedo`: tocou há menos de 20 segundos). */
  repetida?: boolean;
  cedo?: boolean;
}

/** `chamadas`: para a sala (por atender, e quem vai durante 2 minutos). `minhas`: as desta estação ou da caixa. */
export interface ChamadasEquipa { agora: string; sala: boolean; pode_chamar: boolean; chamadas: ChamadaEquipa[]; minhas: ChamadaEquipa[] }

/** Um pequeno-almoço picado (hotel.pa_registos): `tipo` diz se estava incluído, se foi a mais ou sem estar incluído. */
export interface PaServido {
  id: string;
  tipo: "incluido" | "a_mais" | "sem_incluido";
  cobrado: boolean;
  em: string;
  /** Picado sem internet: a hora em que foi feito no aparelho. */
  feito_em: string | null;
  /** Primeiro nome de quem picou. */
  por: string;
  autorizado: boolean;
  meu: boolean;
  pode_desfazer: boolean;
}

/** Um quarto na lista do pequeno-almoço (restaurante.pequeno_almoco). Do hóspede só vem o apelido. */
export interface PaQuarto {
  reserva_id: string;
  quarto: string;
  hospede: string | null;
  adultos: number;
  criancas: number;
  pessoas: number;
  incluido: boolean;
  sai_hoje: boolean;
  chegou_hoje: boolean;
  ja_saiu: boolean;
  servidos: PaServido[];
  repetido?: boolean;
}

export type PequenoAlmoco =
  | { ligado: false }
  | {
      ligado: true;
      dia: string;
      hotel: string;
      inicio: string;
      fim: string;
      no_horario: boolean;
      gerente: boolean;
      /** O hotel cobra a pessoa a mais na conta do quarto (e tem o produto escolhido). */
      cobrar: boolean;
      preco: number | null;
      quartos: PaQuarto[];
    };
