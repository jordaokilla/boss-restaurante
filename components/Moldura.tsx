"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { KeyRound, LayoutGrid, LogOut, Users } from "lucide-react";
import { BotaoTema } from "@/components/Tema";
import { BASE_DE_TESTES, PAINEL_DO_BOSS, PLANOS_DO_BOSS } from "@/lib/config";
import { nomeDoPapel, PAPEL } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { podeMudarDeCasa, precisaEscolherCasa, semEstabelecimento } from "@/lib/casas";
import type { Eu, Papel } from "@/lib/tipos";
import { pequenoAlmocoLigado, pequenoAlmocoLigadoJa } from "@/lib/semRede";
import { BotaoCasa, ListaDeCasas } from "./EscolherCasa";
import { FaixaSemRede } from "./FaixaSemRede";
import { FilaDaCaixa } from "./FilaDaCaixa";
import { ChamarDaCaixa } from "./ChamarEmpregado";
import { SomDosAvisos } from "./SomDosAvisos";

export function Carregar({ texto = "A carregar…" }: { texto?: string }) {
  return <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted" role="status">{texto}</div>;
}

export function Aviso({ titulo, texto, children }: { titulo: string; texto: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4">
      <div className="card w-full max-w-sm p-6 text-center">
        <h1 className="h-title">{titulo}</h1>
        <p className="mt-2 text-[15px] text-muted">{texto}</p>
        {children && <div className="mt-5 flex flex-col gap-2">{children}</div>}
      </div>
    </div>
  );
}

/**
 * Alguém já entrou nesta janela. Depois de «Trocar» num aparelho com PIN, a pessoa seguinte começa do seu ecrã e
 * não do último que ficou aberto; só um aparelho acabado de abrir (por exemplo, por uma notificação) guarda a mesa.
 */
let jaEntrouNestaJanela = false;

/** Na caixa e nas vendas de hoje, quem tem a caixa chama alguém da sala. */
function NaCaixa({ companyId }: { companyId: string }) {
  const caminho = usePathname();
  if (caminho !== "/caixa" && caminho !== "/vendas") return null;
  return <ChamarDaCaixa companyId={companyId} />;
}

/** Primeiro ecrã de cada pessoa, conforme o papel. */
export function inicioDe(eu: Eu): string {
  if (eu.papel === "cozinha" || eu.papel === "bar") {
    const e = eu.estacoes.find((x) => x.tipo === eu.papel) ?? eu.estacoes[0];
    return e ? `/estacao?id=${e.id}` : "/";
  }
  // Quem tem a caixa começa por ela: abre-a antes de a equipa começar a vender nos tablets.
  if (eu.papel === "empregado" && eu.caixa) return "/caixa";
  return "/sala";
}

function Navegacao({ eu }: { eu: Eu }) {
  const caminho = usePathname();
  const estacaoActual = useSearchParams().get("id");
  const sala = eu.papel === "gerente" || eu.papel === "empregado";
  // Pequeno-almoço dos hóspedes: só aparece em empresas com hotel e restaurante, com o pequeno-almoço ligado no hotel.
  const [pa, setPa] = useState(() => pequenoAlmocoLigadoJa(eu));
  useEffect(() => {
    let vivo = true;
    void pequenoAlmocoLigado(eu).then((v) => { if (vivo) setPa(v); });
    return () => { vivo = false; };
  }, [eu]);
  const itens: { href: string; nome: string; activo: boolean }[] = [];
  if (sala) itens.push({ href: "/sala", nome: "Sala", activo: caminho === "/sala" || caminho === "/mesa" || caminho === "/conta" });
  for (const e of eu.estacoes) {
    if (sala || eu.papel === e.tipo) itens.push({ href: `/estacao?id=${e.id}`, nome: e.nome, activo: caminho === "/estacao" && estacaoActual === e.id });
  }
  if (sala && pa) itens.push({ href: "/pequeno-almoco", nome: "Pequeno-almoço", activo: caminho === "/pequeno-almoco" });
  if (sala) itens.push({ href: "/reservas", nome: "Reservas", activo: caminho === "/reservas" });
  if (sala) itens.push({ href: "/caixa", nome: "Caixa", activo: caminho === "/caixa" });
  if (eu.papel === "gerente" || (eu.papel === "empregado" && eu.caixa)) itens.push({ href: "/vendas", nome: "Vendas de hoje", activo: caminho === "/vendas" });
  if (eu.papel === "gerente") itens.push({ href: "/gestao", nome: "Gestão", activo: caminho.startsWith("/gestao") });
  if (itens.length < 2) return null;
  return (
    <nav aria-label="Principal" className="container-x flex gap-1.5 overflow-x-auto pb-2.5">
      {itens.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.activo ? "page" : undefined} className={`tab ${i.activo ? "tab-on" : ""}`}>
          {i.nome}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Moldura dos ecrãs da equipa: confere a sessão e o papel, mostra o cabeçalho e a navegação.
 * `papeis` são os papéis que podem abrir o ecrã.
 */
export function Moldura({ papeis, children }: { papeis: Papel[]; children: (eu: Eu) => React.ReactNode }) {
  const { estado, sair, recarregar, terminal } = useSessao();
  const router = useRouter();

  // Sem sessão, ou com o segundo factor por confirmar: o ecrã de entrada trata disso.
  const semSessao = estado.fase === "sem_sessao" || estado.fase === "codigo" || estado.fase === "activar_factor";
  // Empresa com estabelecimentos: o funcionário entra no restaurante da casa em que foi posto no BOSS. Só escolhe
  // quem gere a empresa e quem foi posto em mais de uma; quem ainda não foi posto em nenhuma não entra.
  const semCasa = estado.fase === "pronto" && semEstabelecimento(estado.eu);
  const escolherCasa = estado.fase === "pronto" && !semCasa && precisaEscolherCasa(estado.eu);
  const porConfigurar = estado.fase === "pronto" && !escolherCasa && !estado.eu.activo && estado.eu.gere_empresa;
  useEffect(() => {
    // Sem sessão (por exemplo, ao tocar num aviso no telemóvel): depois de entrar volta a este ecrã, e não à sala.
    // Num aparelho com entrada por PIN (partilhado), volta sempre à equipa: a pessoa seguinte começa do seu ecrã.
    // Excepção: o aparelho acabou de abrir (ninguém tinha entrado ainda nesta janela) num aviso que abre uma mesa ou
    // uma conta. Aí a pessoa entra com o PIN e vai logo para essa mesa.
    if (semSessao) {
      const aqui = window.location.pathname + window.location.search;
      const doAviso = !jaEntrouNestaJanela && /^\/(mesa|conta)\?/.test(aqui);
      router.replace(terminal && !doAviso ? "/entrar" : `/entrar?voltar=${encodeURIComponent(aqui)}`);
    }
    else if (porConfigurar) router.replace("/configurar");
  }, [semSessao, porConfigurar, router, terminal]);
  useEffect(() => {
    if (estado.fase === "pronto") jaEntrouNestaJanela = true;
  }, [estado.fase]);

  if (estado.fase === "erro") {
    return (
      <Aviso titulo="Não foi possível carregar" texto={estado.erro}>
        <button type="button" className="btn btn-primary" onClick={recarregar}>Tentar de novo</button>
        <button type="button" className="btn btn-ghost" onClick={sair}>Sair</button>
      </Aviso>
    );
  }
  if (estado.fase !== "pronto" || porConfigurar) return <Carregar />;
  const eu = estado.eu;
  // Entrou com o PIN: só o restaurante e só a casa do terminal. Nada do resto do BOSS (a base recusa-o de qualquer
  // maneira): sem mudar de estabelecimento, sem atalho para o BOSS, sem «O meu PIN» (mudar o PIN pede a palavra-passe).
  const comPin = !!estado.pin;
  const mudaCasa = !comPin && podeMudarDeCasa(eu);
  if (!eu.company_id) {
    return (
      <Aviso titulo="Conta sem empresa" texto="Esta conta do BOSS ainda não está ligada a uma empresa.">
        <button type="button" className="btn btn-ghost" onClick={sair}>Sair</button>
      </Aviso>
    );
  }
  if (semCasa) {
    return (
      <Aviso
        titulo="Ainda não está em nenhum estabelecimento"
        texto={`${eu.empresa ?? "A empresa"} tem um restaurante em cada estabelecimento. Peça a quem gere a empresa para o pôr na equipa do estabelecimento onde trabalha, no BOSS, em Configurações › Estabelecimentos.`}
      >
        <button type="button" className="btn btn-primary" onClick={() => recarregar()}>Já me puseram: tentar de novo</button>
        <button type="button" className="btn btn-ghost" onClick={sair}>Sair</button>
      </Aviso>
    );
  }
  if (escolherCasa) {
    return (
      <Aviso
        titulo="Em que estabelecimento está?"
        texto={eu.gere_empresa
          ? `${eu.empresa ?? "A empresa"} tem um restaurante em cada estabelecimento. Escolha aquele que quer abrir.`
          : "Está na equipa de mais de um estabelecimento. Escolha aquele em que está a trabalhar agora."}
      >
        <ListaDeCasas eu={eu} />
        <button type="button" className="btn btn-ghost" onClick={sair}>Sair</button>
      </Aviso>
    );
  }
  if (!eu.activo) {
    return (
      <Aviso
        titulo={eu.ja_configurado ? "Restaurante desligado" : "Restaurante por ligar"}
        texto={eu.ja_configurado
          ? `O BOSS Restaurante está desligado em ${eu.empresa}. O dono ou um gestor da empresa pode voltar a ligá-lo.`
          : `O restaurante ainda não está ligado em ${eu.casa?.nome ?? eu.empresa}. Peça ao dono ou a um gestor da empresa para o ligar.`}
      >
        {mudaCasa && <ListaDeCasas eu={eu} />}
        <button type="button" className="btn btn-ghost" onClick={sair}>Sair</button>
      </Aviso>
    );
  }
  if (!eu.papel) {
    return (
      <Aviso titulo="Sem acesso ao restaurante" texto="A sua conta ainda não tem um papel no restaurante. Peça ao gerente para lho atribuir em Gestão › Equipa.">
        <button type="button" className="btn btn-ghost" onClick={sair}>Sair</button>
      </Aviso>
    );
  }
  if (!papeis.includes(eu.papel)) {
    return (
      <Aviso titulo="Este ecrã não é para o seu papel" texto={`A sua conta entra como ${PAPEL[eu.papel].toLowerCase()}.`}>
        <Link href={inicioDe(eu)} className="btn btn-primary">Ir para o meu ecrã</Link>
      </Aviso>
    );
  }

  return (
    <>
      {BASE_DE_TESTES && (
        <p className="bg-strong px-4 py-1 text-center text-xs font-semibold text-on-strong">Base de testes · as facturas aqui não são reais</p>
      )}
      {eu.demonstracao && (
        <p className="bg-strong px-4 py-1 text-center text-xs font-semibold text-on-strong print:hidden">Demonstração · restaurante e dados de exemplo</p>
      )}
      <header className="sticky top-0 z-30 border-b border-line bg-surface print:hidden">
        <div className="container-x flex h-14 items-center justify-between gap-3">
          <Link href={inicioDe(eu)} className="flex min-w-0 items-center gap-2.5">
            <Image src="/boss.png" alt="BOSS" width={96} height={96} className="h-8 w-8 rounded-lg" unoptimized />
            <span className="min-w-0">
              <span className="block truncate font-display text-[15px] leading-tight font-bold">{eu.restaurante?.nome ?? "Restaurante"}</span>
              <span className="block truncate text-xs leading-tight text-muted">{eu.nome} · {nomeDoPapel(eu)}</span>
            </span>
          </Link>
          <span className="flex shrink-0 items-center gap-1">
            {mudaCasa && <BotaoCasa eu={eu} />}
            {!comPin && !eu.gere_empresa && (
              <Link href="/pin" className="btn btn-ghost btn-sm shrink-0" aria-label="O meu PIN">
                <KeyRound size={15} aria-hidden />
                <span className="hidden sm:inline">PIN</span>
              </Link>
            )}
            {!comPin && (
              <a href={PAINEL_DO_BOSS} className="btn btn-ghost btn-sm shrink-0" aria-label="Ir para o BOSS">
                <LayoutGrid size={15} aria-hidden />
                <span className="hidden sm:inline">BOSS</span>
              </a>
            )}
            <BotaoTema />
            {comPin ? (
              <button type="button" onClick={sair} className="btn btn-strong btn-sm shrink-0" aria-label="Sair e dar a vez a outra pessoa">
                <Users size={15} aria-hidden />
                <span>Trocar</span>
              </button>
            ) : (
              <button type="button" onClick={sair} className="btn btn-ghost btn-sm shrink-0" aria-label="Sair da conta">
                <LogOut size={15} aria-hidden />
                <span className="hidden sm:inline">Sair</span>
              </button>
            )}
          </span>
        </div>
        <Navegacao eu={eu} />
      </header>
      <FaixaSemRede papel={eu.papel} comPin={comPin} />
      {/* Chamar, pedir a conta, pedidos, prontos e anulações tocam alto em todos os ecrãs da equipa. */}
      <SomDosAvisos eu={eu} comPin={comPin} />
      {/* O computador da caixa recebe os pedidos «Imprimir na caixa» dos tablets sem impressora. */}
      {(eu.papel === "gerente" || (eu.papel === "empregado" && eu.caixa)) && <FilaDaCaixa eu={eu} />}
      {/* A cozinha, o bar e a caixa chamam o empregado de sala: o aviso aparece na faixa da sala (SomDosAvisos). */}
      {(eu.papel === "gerente" || (eu.papel === "empregado" && eu.caixa)) && <NaCaixa companyId={eu.company_id} />}
      {eu.modulo === "suspenso" && (
        <div className="border-b border-line bg-danger-soft print:hidden" role="status">
          <p className="container-x py-2.5 text-sm font-medium text-danger">
            O plano da empresa já não inclui o BOSS Restaurante. Pode fechar as contas abertas, mas não abrir novas.{" "}
            {eu.gere_empresa ? <a className="font-bold underline" href={PLANOS_DO_BOSS}>Renovar ou subir de plano</a> : "Fale com o dono ou um gestor da empresa."}
          </p>
        </div>
      )}
      <main className="container-x flex-1 py-5">{children(eu)}</main>
    </>
  );
}
