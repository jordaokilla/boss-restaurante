"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, mensagem } from "@/lib/api";
import { useAgora, useAoVivo } from "@/lib/aoVivo";
import { ha, minutos, nomeDoPedido, quantidade } from "@/lib/formato";
import type { Eu, Talao } from "@/lib/tipos";
import { Carregar, Moldura, inicioDe } from "@/components/Moldura";
import { tocar } from "@/lib/som";
import { useChamadas } from "@/lib/chamadas";
import { ChamadasFeitasAqui, ChamarDoPedido, ChamarEmpregado } from "@/components/ChamarEmpregado";

const ATRASO_MIN = 15;
/** Um artigo pronto que espera mais do que isto pelo empregado fica em destaque (antes saía do ecrã ao fim de 30 minutos). */
const PRONTO_ESPERA_MIN = 30;

function Cartao({ t, agora, podeMexer, ocupado, onAvancar, chamar }: { t: Talao; agora: number; podeMexer: boolean; ocupado: boolean; onAvancar: (estado: "a_preparar" | "pronto" | "servido") => void; chamar?: React.ReactNode }) {
  if (t.estado === "anulado") {
    return (
      <article className="rounded-2xl border-2 border-danger bg-danger-soft p-4" role="alert">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-display text-lg font-bold">{nomeDoPedido(t)}</h3>
          <span className="text-sm font-bold text-danger">ANULADO</span>
        </div>
        <ul className="mt-2 space-y-1.5">
          {t.linhas.map((l) => (
            <li key={l.id} className="text-base leading-snug">
              <span className="line-through"><span className="font-semibold">{quantidade(l.quantidade)} ×</span> {l.nome}</span>
              {l.anulado_motivo && <span className="block text-sm font-semibold text-danger">Motivo: {l.anulado_motivo}</span>}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-center text-sm font-bold text-danger">Não faça. O aviso sai sozinho daqui a poucos minutos.</p>
      </article>
    );
  }
  const atrasado = t.estado !== "pronto" && minutos(t.desde, agora) >= ATRASO_MIN;
  const esquecido = t.estado === "pronto" && minutos(t.pronto_em, agora) >= PRONTO_ESPERA_MIN;
  return (
    <article className={`rounded-2xl border p-4 ${atrasado || esquecido ? "border-danger bg-danger-soft" : "border-line bg-surface"}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-lg font-bold">{nomeDoPedido(t)}</h3>
        <span className={`text-sm font-bold ${atrasado || esquecido ? "text-danger" : "text-muted"}`}>
          {t.estado === "pronto" ? (minutos(t.pronto_em, agora) < 1 ? "pronto agora" : `pronto há ${ha(t.pronto_em, agora)}`) : ha(t.desde, agora)}
        </span>
      </div>
      <ul className="mt-2 space-y-1.5">
        {t.linhas.map((l) =>
          l.estado === "anulado" ? (
            <li key={l.id} className="rounded-lg bg-danger-soft px-2 py-1 text-base leading-snug text-danger">
              <span className="line-through"><span className="font-semibold">{quantidade(l.quantidade)} ×</span> {l.nome}</span>
              <span className="ml-1 text-sm font-bold">ANULADO</span>
              {l.anulado_motivo && <span className="block text-sm font-semibold">Motivo: {l.anulado_motivo}</span>}
            </li>
          ) : (
            <li key={l.id} className="text-base leading-snug">
              <span className="font-semibold">{quantidade(l.quantidade)} ×</span> {l.nome}
              {l.nota && <span className="block text-sm font-semibold text-accent-text">{l.nota}</span>}
            </li>
          ),
        )}
      </ul>
      {t.estado === "pronto" && t.pago && podeMexer ? (
        // Pago ao balcão: o cliente espera aqui e é a estação que lhe entrega.
        <button type="button" disabled={ocupado} onClick={() => onAvancar("servido")} className="btn btn-primary mt-3 w-full">
          Pago · marcar como entregue
        </button>
      ) : t.estado === "pronto" ? (
        <>
          {esquecido ? (
            <p className="mt-3 rounded-lg bg-surface px-3 py-2 text-center text-sm font-bold text-danger">À espera do empregado há {ha(t.pronto_em, agora)}. Chame a sala.</p>
          ) : (
            !chamar && <p className="mt-3 rounded-lg bg-success-soft px-3 py-2 text-center text-sm font-bold text-success">À espera do empregado</p>
          )}
          {chamar}
        </>
      ) : podeMexer ? (
        <button
          type="button"
          disabled={ocupado}
          onClick={() => onAvancar(t.estado === "enviado" ? "a_preparar" : "pronto")}
          className={`btn mt-3 w-full ${t.estado === "enviado" ? "btn-ghost" : "btn-primary"}`}
        >
          {t.estado === "enviado" ? "Começar" : "Marcar pronto"}
        </button>
      ) : null}
    </article>
  );
}

export function Estacao({ eu }: { eu: Eu }) {
  const id = useSearchParams().get("id") ?? "";
  const estacao = eu.estacoes.find((e) => e.id === id);
  // A cozinha só vê a cozinha e o bar só vê o bar. Sem isto, depois de trocar de conta no mesmo aparelho, a entrada
  // devolvia a pessoa ao último ecrã aberto (por exemplo, o do bar) e a cozinha via e mexia nos pedidos do bar.
  const sala = eu.papel === "gerente" || eu.papel === "empregado";
  const minha = !!estacao && (sala || eu.papel === estacao.tipo);
  const router = useRouter();
  useEffect(() => {
    if (!minha) router.replace(inicioDe(eu));
  }, [minha, eu, router]);
  const agora = useAgora();
  const [fila, setFila] = useState<Talao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const conhecidos = useRef<Set<string> | null>(null);
  // Chamar o empregado de sala daqui (geral ou de um pedido pronto) e ver quem vem.
  const chamadas = useChamadas(minha ? eu.company_id : null, id);
  const anulacoes = useRef<Set<string> | null>(null);

  const carregar = useCallback(async () => {
    if (!id || !minha) return;
    try {
      const nova = await api.fila(id);
      const novos = nova.filter((t) => t.estado === "enviado").map((t) => t.lote);
      // Também apita quando chega uma anulação: a cozinha tem de parar o que estava a fazer.
      const anuladas = nova.flatMap((t) => t.linhas.filter((l) => l.estado === "anulado").map((l) => l.id));
      const anulacaoNova = !!anulacoes.current && anuladas.some((l) => !anulacoes.current!.has(l));
      // Alto e repetido: a cozinha e o bar são barulhentos.
      if (anulacaoNova) tocar("anulacao");
      if (conhecidos.current && novos.some((l) => !conhecidos.current!.has(l))) tocar("pedido");
      conhecidos.current = new Set(nova.map((t) => t.lote));
      anulacoes.current = new Set(anuladas);
      setFila(nova);
      setErro(null);
    } catch (err) {
      setErro(mensagem(err));
    }
  }, [id, minha]);
  useEffect(() => {
    const t = setTimeout(carregar, 0);
    return () => clearTimeout(t);
  }, [carregar]);
  useAoVivo(eu.company_id, carregar);

  if (!estacao || !minha) return <Carregar />;
  if (!fila && !erro) return <Carregar />;

  const podeMexer = eu.papel === "gerente" || eu.papel === estacao.tipo;
  const colunas: { estado: Talao["estado"]; titulo: string }[] = [
    { estado: "enviado", titulo: "Novos" },
    { estado: "a_preparar", titulo: "A preparar" },
    { estado: "pronto", titulo: "Prontos por servir" },
  ];
  const emEspera = (fila ?? []).filter((t) => t.estado === "enviado" || t.estado === "a_preparar").length;
  const anulados = (fila ?? []).filter((t) => t.estado === "anulado");

  async function avancar(t: Talao, estado: "a_preparar" | "pronto" | "servido") {
    setOcupado(true);
    try {
      // Entregar leva só o que está pronto; começar e marcar pronto levam o que ainda não está.
      const linhas = estado === "servido" ? t.linhas.filter((l) => l.estado === "pronto") : t.linhas.filter((l) => l.estado !== "pronto" && l.estado !== "anulado");
      await api.avancar(linhas.map((l) => l.id), estado);
      await carregar();
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="h-title">{estacao.nome}</h1>
          <p className="text-sm text-muted">Pedidos por ordem de chegada</p>
        </div>
        <span className="flex flex-wrap items-center justify-end gap-2">
          <span className="pill text-sm">{emEspera === 0 ? "Nada em espera" : emEspera === 1 ? "1 em espera" : `${emEspera} em espera`}</span>
          {podeMexer && <ChamarEmpregado estacao={estacao} chamadas={chamadas} />}
        </span>
      </div>
      {podeMexer && <ChamadasFeitasAqui chamadas={chamadas} />}
      {erro && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{erro}</p>}
      {anulados.length > 0 && (
        <section aria-label="Anulados" className="grid gap-3 md:grid-cols-3">
          {anulados.map((t) => <Cartao key={t.lote} t={t} agora={agora} podeMexer={false} ocupado onAvancar={() => {}} />)}
        </section>
      )}
      {fila && fila.length === 0 ? (
        <p className="card p-8 text-center text-[15px] text-muted">Sem pedidos. Os novos aparecem aqui sozinhos, com um toque de aviso.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {colunas.map((c) => {
            const lista = (fila ?? []).filter((t) => t.estado === c.estado);
            return (
              <section key={c.estado} aria-label={c.titulo} className={lista.length === 0 ? "hidden md:block" : ""}>
                <h2 className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">{c.titulo} {lista.length > 0 && `· ${lista.length}`}</h2>
                <div className="space-y-3">
                  {lista.map((t) => (
                    <Cartao
                      key={t.lote}
                      t={t}
                      agora={agora}
                      podeMexer={podeMexer}
                      ocupado={ocupado}
                      onAvancar={(e) => avancar(t, e)}
                      // Pronto e por levar (o pago ao balcão entrega-o a própria estação): chamar quem trata da mesa.
                      chamar={t.estado === "pronto" && !t.pago && podeMexer ? <ChamarDoPedido pedido={t.pedido_id} estacao={estacao} chamadas={chamadas} /> : undefined}
                    />
                  ))}
                  {lista.length === 0 && <p className="rounded-2xl border border-dashed border-line p-4 text-center text-sm text-muted">Vazio</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Um ecrã novo por pedido: a aplicação guarda as páginas por onde se passou com o estado delas, e sem a chave a conta
 * de outra mesa abria com o resultado da anterior («Conta fechada») em vez do pagamento.
 */
export function PaginaEstacao() {
  const chave = useSearchParams().get("id") ?? "";
  return <Moldura papeis={["gerente", "empregado", "cozinha", "bar"]}>{(eu) => <Estacao key={chave} eu={eu} />}</Moldura>;
}
