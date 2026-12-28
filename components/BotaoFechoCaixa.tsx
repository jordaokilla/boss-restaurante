"use client";
import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { mensagem } from "@/lib/api";
import { imprimirFechoDaCaixa } from "@/lib/imprimirFechoCaixa";
import { imprimeNaMoldura } from "@/lib/imprimirTalao";

/**
 * Imprime o resumo do fecho de uma caixa (talão de 80 ou 58 mm). Com `logo`, manda imprimir uma vez ao aparecer, mas só
 * no computador: no telemóvel a impressão passa pela folha de partilha, que só abre com um toque.
 */
export function BotaoFechoCaixa({ caixa, largura, logo = false, className = "btn btn-primary", texto = "Imprimir o resumo" }: { caixa: string; largura: 58 | 80; logo?: boolean; className?: string; texto?: string }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const feito = useRef(false);

  const imprimir = async () => {
    setOcupado(true);
    setErro(null);
    try {
      await imprimirFechoDaCaixa(caixa, largura);
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setOcupado(false);
    }
  };

  useEffect(() => {
    if (!logo || feito.current || !imprimeNaMoldura()) return;
    feito.current = true;
    const t = setTimeout(() => void imprimir(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logo, caixa]);

  return (
    <>
      <button type="button" className={className} disabled={ocupado} onClick={() => void imprimir()}>
        <Printer size={18} aria-hidden />
        {ocupado ? "A preparar o resumo…" : texto}
      </button>
      {erro && <p className="mt-2 text-sm font-medium text-danger" role="alert">{erro}</p>}
    </>
  );
}
