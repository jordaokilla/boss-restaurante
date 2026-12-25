"use client";
import { useEffect, useState } from "react";
import { CloudOff } from "lucide-react";
import { mensagem } from "@/lib/api";
import { FORMA, kz, quantidade } from "@/lib/formato";
import { repartir, type Parte } from "@/lib/partes";
import { consumosDaConta, cobrarLocal, type PedidoLocal } from "@/lib/semRede";
import { MENCAO, clientesGuardados, dadosDoTalaoSemInternet, ouvirProntidao, preverFactura, prontidao, type FacturaSemInternet, type Prontidao } from "@/lib/contingencia";
import { problemaDoNif, soNif, type Consumo, type LinhaDaFactura } from "@/lib/contingenciaContas";
import { imprimirTalaoSemInternet } from "@/lib/imprimirTalao";
import type { Eu, Forma, Pedido } from "@/lib/tipos";
import { Carregar } from "@/components/Moldura";
import { Dividir, parteNova } from "@/components/Dividir";

const FORMAS = Object.keys(FORMA) as Forma[];

/** Imprime o talão de uma factura emitida neste aparelho. Devolve o erro (o talão não saiu) ou nulo. */
export async function imprimirFacturaSemInternet(eu: Eu, f: FacturaSemInternet): Promise<string | null> {
  try {
    const dados = await dadosDoTalaoSemInternet(eu, f);
    await imprimirTalaoSemInternet(dados, eu.restaurante?.largura_talao ?? 80, `${f.full_number.replace(/\s+/g, "-")}.pdf`);
    return null;
  } catch (e) {
    return (e as Error)?.message || "Não foi possível imprimir.";
  }
}

/**
 * Cobrar a conta sem internet (lib/contingencia.ts): a Factura-Recibo sai deste aparelho e segue para o BOSS e para a
 * AGT quando a ligação voltar. Uma pessoa paga, ou a conta divide-se; com NIF, o cliente fica criado no BOSS ao chegar.
 */
export function CobrarSemRede({ eu, local, doBoss, onPaga }: {
  eu: Eu; local: PedidoLocal | null; doBoss: { pedido: Pedido; copiaEm: number | null } | null;
  onPaga: (r: { local: PedidoLocal; factura: FacturaSemInternet; erroImpressao: string | null }) => void;
}) {
  const [pronto, setPronto] = useState<Prontidao | null>(null);
  const [conta, setConta] = useState<{ consumos: Consumo[]; linhas: LinhaDaFactura[]; total: number } | { problema: string } | null>(null);
  const [modo, setModo] = useState<"uma" | "dividir">("uma");
  const [forma, setForma] = useState<Forma | null>(null);
  const [partes, setPartes] = useState<Parte[]>([parteNova(), parteNova()]);
  const [comNif, setComNif] = useState(false);
  const [nif, setNif] = useState("");
  const [nome, setNome] = useState("");
  const [guardados, setGuardados] = useState<{ nome: string; nif: string }[]>([]);
  const [procura, setProcura] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    const ler = () => void prontidao(eu).then((p) => vivo && setPronto(p));
    ler();
    void clientesGuardados(eu).then((c) => vivo && setGuardados(c));
    const largar = ouvirProntidao(ler);
    return () => { vivo = false; largar(); };
  }, [eu]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const c = await consumosDaConta(eu, local, doBoss);
      if (!c.consumos) return vivo && setConta({ problema: c.problema });
      try {
        const p = await preverFactura(eu, c.consumos);
        if (vivo) setConta({ consumos: c.consumos, linhas: p.linhas, total: p.total });
      } catch (e) {
        if (vivo) setConta({ problema: mensagem(e) });
      }
    })();
    return () => { vivo = false; };
  }, [eu, local, doBoss]);

  if (!pronto || !conta) return <Carregar />;
  if (!pronto.pode) return <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{pronto.motivo}</p>;
  if ("problema" in conta) return <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{conta.problema}</p>;

  const contas = repartir(Math.round(conta.total * 100), partes);
  const problemaNif = comNif ? (soNif(nif) ? problemaDoNif(nif, nome) : "Escreva o NIF do cliente.") : null;
  const termo = procura.trim().toLowerCase();
  const achados = termo.length < 2 ? [] : guardados.filter((c) => c.nome.toLowerCase().includes(termo) || soNif(c.nif).includes(soNif(termo))).slice(0, 6);
  const pagamentoPronto = modo === "uma" ? !!forma : contas.problema === null && partes.every((p) => p.forma);

  async function emitir() {
    if (ocupado || "problema" in conta!) return;
    setOcupado(true);
    setErro(null);
    try {
      const c = conta as { consumos: Consumo[]; total: number };
      const pagamentos = modo === "uma"
        ? [{ forma: forma!, valor: c.total }]
        : partes.map((p, i) => ({ forma: p.forma!, valor: contas.valores[i]! / 100 }));
      const r = await cobrarLocal({
        eu, local, doBoss, consumos: c.consumos, pagamentos,
        cliente: comNif ? { nif: soNif(nif), nome: nome.trim() } : null,
      });
      const erroImpressao = await imprimirFacturaSemInternet(eu, r.factura);
      onPaga({ ...r, erroImpressao });
    } catch (e) {
      setErro(mensagem(e));
      setOcupado(false);
    }
  }

  return (
    <div className="space-y-4">
      <ul className="card divide-y divide-divider px-4">
        {conta.linhas.map((l) => (
          <li key={`${l.produto}|${l.nome}|${l.preco}`} className="flex justify-between gap-3 py-2.5 text-[15px]">
            <span>{quantidade(l.quantidade)} × {l.nome}</span>
            <span className="shrink-0 font-medium">{kz(Math.round((l.subtotal + l.iva) * 100) / 100)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-3 py-3 font-display text-lg font-bold">
          <span>Total</span>
          <span>{kz(conta.total)}</span>
        </li>
      </ul>

      <div className="flex gap-1.5" role="group" aria-label="Como se paga">
        <button type="button" className={`tab ${modo === "uma" ? "tab-on" : ""}`} aria-pressed={modo === "uma"} onClick={() => setModo("uma")}>Uma pessoa paga</button>
        <button type="button" className={`tab ${modo === "dividir" ? "tab-on" : ""}`} aria-pressed={modo === "dividir"} onClick={() => setModo("dividir")}>Dividir a conta</button>
      </div>

      {modo === "dividir" ? (
        <Dividir partes={partes} contas={contas} onMudar={setPartes} />
      ) : (
        <fieldset>
          <legend className="field-label">Como foi pago</legend>
          <div className="grid grid-cols-3 gap-2">
            {FORMAS.map((f) => (
              <label key={f} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border px-1 text-center text-sm font-semibold ${forma === f ? "border-strong bg-strong text-on-strong" : "border-line bg-surface"}`}>
                <input type="radio" name="forma-sem-rede" className="sr-only" checked={forma === f} onChange={() => setForma(f)} />
                {FORMA[f]}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {comNif ? (
        <div className="card space-y-3 p-3.5">
          {guardados.length > 0 && (
            <div>
              <label className="field-label" htmlFor="sr-procura">Cliente guardado</label>
              <input id="sr-procura" className="field" placeholder="Nome ou NIF" autoComplete="off" value={procura} onChange={(e) => setProcura(e.target.value)} />
              {achados.length > 0 && (
                <ul className="mt-1.5 divide-y divide-divider rounded-xl border border-line">
                  {achados.map((c) => (
                    <li key={c.nif}>
                      <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm" onClick={() => { setNif(c.nif); setNome(c.nome); setProcura(""); }}>
                        <span className="font-medium">{c.nome}</span>
                        <span className="shrink-0 text-muted">{c.nif}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {termo.length >= 2 && achados.length === 0 && <p className="mt-1.5 text-xs text-muted">Nenhum cliente guardado com esse nome ou NIF. Escreva-o em baixo: fica criado no BOSS quando a ligação voltar.</p>}
            </div>
          )}
          <div>
            <label className="field-label" htmlFor="sr-nif">NIF do cliente</label>
            <input id="sr-nif" className="field" inputMode="text" autoComplete="off" value={nif} onChange={(e) => setNif(e.target.value)} maxLength={20} />
          </div>
          <div>
            <label className="field-label" htmlFor="sr-nome">Nome (pessoa ou empresa)</label>
            <input id="sr-nome" className="field" autoComplete="off" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} />
          </div>
          <p className="text-xs text-muted">Sem internet, o BOSS não confirma o NIF. Confira-o com o cliente; um cliente novo fica criado no BOSS quando a ligação voltar.</p>
          {problemaNif && (soNif(nif) || nome) && <p className="text-sm font-medium text-danger" role="alert">{problemaNif}</p>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setComNif(false); setNif(""); setNome(""); }}>Sem NIF (consumidor final)</button>
        </div>
      ) : (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setComNif(true)}>Factura com NIF</button>
      )}

      {pronto.avisar && <p className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-text">{pronto.avisar}</p>}
      <p className="flex gap-2 text-sm text-muted">
        <CloudOff size={16} aria-hidden className="mt-0.5 shrink-0" />
        <span>A Factura-Recibo sai deste aparelho com a menção «{MENCAO.replace(/\.$/, "")}» e segue para o BOSS e para a AGT quando a ligação voltar. {local?.tipo === "balcao" || doBoss?.pedido.tipo === "balcao" ? "" : "A mesa fica livre."}</span>
      </p>
      {erro && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger" role="alert">{erro}</p>}
      <button type="button" className="btn btn-primary w-full" disabled={ocupado || !pagamentoPronto || !!problemaNif} onClick={emitir}>
        {ocupado ? "A emitir a factura…" : `Emitir factura · ${kz(conta.total)}`}
      </button>
    </div>
  );
}
