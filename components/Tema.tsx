"use client";
import { useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

type Tema = "claro" | "escuro";
const CHAVE = "boss-tema";
// A cor da barra do telemóvel em cada tema (a mesma do fundo).
const BARRA: Record<Tema, string> = { claro: "#f4f3ef", escuro: "#1c1917" };

/**
 * Corre antes de a página aparecer, para não piscar: põe no <html> o tema que a pessoa escolheu neste aparelho.
 * Sem escolha, fica o tema do telemóvel ou do computador. Também acerta a cor da barra do telemóvel, mesmo quando o
 * Next volta a pôr as etiquetas theme-color ao mudar de página.
 */
export const SCRIPT_DO_TEMA = `try{var d=document.documentElement,t=localStorage.getItem("${CHAVE}");if(t==="claro"||t==="escuro")d.dataset.tema=t;var f=function(){var x=d.dataset.tema;if(x!=="claro"&&x!=="escuro")return;var c=x==="claro"?"${BARRA.claro}":"${BARRA.escuro}";document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){if(m.getAttribute("content")!==c)m.setAttribute("content",c)})};new MutationObserver(f).observe(document.head,{childList:true});document.addEventListener("DOMContentLoaded",f)}catch(e){}`;

function escolhido(): Tema | null {
  const t = document.documentElement.dataset.tema;
  return t === "claro" || t === "escuro" ? t : null;
}
function actual(): Tema {
  return escolhido() ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro");
}
function acertarBarra(t: Tema) {
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", BARRA[t]));
}

const ouvintes = new Set<() => void>();
function subscrever(f: () => void) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  ouvintes.add(f);
  mq.addEventListener("change", f);
  return () => {
    ouvintes.delete(f);
    mq.removeEventListener("change", f);
  };
}

/** Botão para passar do tema escuro ao claro e vice-versa. A escolha fica guardada neste aparelho. */
export function BotaoTema({ classe = "" }: { classe?: string }) {
  const tema = useSyncExternalStore(subscrever, actual, () => "claro" as Tema);
  useEffect(() => {
    const t = escolhido();
    if (t) acertarBarra(t);
  }, []);
  const outro: Tema = tema === "escuro" ? "claro" : "escuro";
  const mudar = () => {
    document.documentElement.dataset.tema = outro;
    try {
      localStorage.setItem(CHAVE, outro);
    } catch {
      // sem armazenamento (modo privado): vale só até fechar
    }
    acertarBarra(outro);
    ouvintes.forEach((f) => f());
  };
  return (
    <button type="button" onClick={mudar} className={`btn btn-ghost btn-sm shrink-0 ${classe}`} aria-label={`Mudar para o tema ${outro}`} title={`Tema ${outro}`}>
      {outro === "claro" ? <Sun size={15} aria-hidden /> : <Moon size={15} aria-hidden />}
      <span className="hidden sm:inline">{outro === "claro" ? "Claro" : "Escuro"}</span>
    </button>
  );
}
