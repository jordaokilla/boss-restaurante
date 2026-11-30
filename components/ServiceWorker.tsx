"use client";
import { useEffect } from "react";

/** Regista o service worker (/progressier.js) para a aplicação se poder instalar no telemóvel. Só em produção. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/progressier.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
  }, []);
  return null;
}
