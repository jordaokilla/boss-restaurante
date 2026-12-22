/**
 * Sem internet, a navegação normal do Next.js (pedidos RSC) não chega ao servidor. Enquanto não há ligação, um toque
 * numa ligação interna passa a abrir a página inteira, que o service worker serve do aparelho.
 */
import { estaLigado } from "./ligacao";

let instalada = false;

export function instalarNavegacaoSemRede() {
  if (instalada || typeof document === "undefined") return;
  instalada = true;
  document.addEventListener(
    "click",
    (e) => {
      if (estaLigado() || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      e.preventDefault();
      e.stopPropagation();
      window.location.assign(url.href);
    },
    true,
  );
}
