"use client";
import { useState } from "react";
import { Utensils } from "lucide-react";

/**
 * Fotografia pequena de um artigo (vem do produto no BOSS: billing_products.image_url).
 * Carrega só quando aparece no ecrã. Sem fotografia (ou se a imagem falhar), mostra um quadrado neutro
 * quando `reservar` é verdadeiro, para a lista ficar alinhada; caso contrário não mostra nada.
 */
export function Miniatura({ src, tamanho = 40, reservar = false }: { src: string | null | undefined; tamanho?: number; reservar?: boolean }) {
  const [falhou, setFalhou] = useState(false);
  const estilo = { width: tamanho, height: tamanho };
  if (src && !falhou) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        width={tamanho}
        height={tamanho}
        style={estilo}
        onError={() => setFalhou(true)}
        className="shrink-0 rounded-lg bg-divider object-cover"
      />
    );
  }
  if (!reservar) return null;
  return (
    <span aria-hidden style={estilo} className="flex shrink-0 items-center justify-center rounded-lg bg-divider text-muted">
      <Utensils size={Math.round(tamanho * 0.42)} strokeWidth={1.75} />
    </span>
  );
}
