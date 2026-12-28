"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { BellRing, ChevronRight, ReceiptText } from "lucide-react";
import { chamadasDeMesa, mesaAberta, ouvirChamadas, semChamadas } from "@/lib/avisosDaSala";
import { nomeDoPedido } from "@/lib/formato";
import { ir } from "@/lib/semRede";

/**
 * Faixa com as mesas que chamaram o empregado ou pediram a conta: o som diz que há alguém à espera, a faixa diz onde,
 * e um toque abre essa mesa. Na própria mesa não aparece (o ecrã da mesa já o diz).
 */
export function ChamadasDeMesa() {
  const router = useRouter();
  const caminho = usePathname();
  const parametros = useSearchParams();
  const chamadas = useSyncExternalStore(ouvirChamadas, chamadasDeMesa, semChamadas);
  const aberta = caminho === "/mesa" || caminho === "/conta" ? parametros.get("p") : null;
  useEffect(() => {
    if (aberta) mesaAberta(aberta);
  }, [aberta, chamadas]);

  const outras = chamadas.filter((c) => c.pedido.id !== aberta);
  if (!outras.length) return null;
  return (
    <section aria-label="Mesas a chamar" role="alert" className="border-b border-line bg-strong text-on-strong print:hidden">
      <ul className="container-x flex max-h-44 flex-wrap gap-2 overflow-y-auto py-2.5">
        {outras.map((c) => {
          const url = `/mesa?p=${c.pedido.id}`;
          const Icone = c.tipo === "conta" ? ReceiptText : BellRing;
          return (
            <li key={c.chave} className="w-full sm:w-auto">
              <a
                href={url}
                className="btn btn-primary w-full justify-between sm:w-auto"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                  e.preventDefault();
                  ir(router, url);
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icone size={18} aria-hidden className="shrink-0" />
                  <span className="truncate">{nomeDoPedido(c.pedido)} {c.tipo === "conta" ? "pediu a conta" : "chamou o empregado"}</span>
                </span>
                <span className="flex shrink-0 items-center text-sm">Abrir<ChevronRight size={16} aria-hidden /></span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
