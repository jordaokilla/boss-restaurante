import { PROGRESSIER } from "@/lib/config";

/**
 * O service worker da aplicação, em /progressier.js (o nome e o sítio que o Progressier exige: a mesma raiz e o
 * mesmo ficheiro servem antes e depois de o ligar).
 *  - Sem Progressier: só guarda a página «Sem ligação» e mostra-a quando uma página não abre por falta de rede.
 *    Nada mais fica guardado no telemóvel: mesas, pedidos e contas vêm sempre do servidor.
 *  - Com Progressier: importa o service worker dele, que trata das notificações e da instalação.
 */
const proprio = `
const CACHE = "boss-restaurante-v1";
const OFFLINE = "/offline.html";
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, "/icone-192.png"])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});
`;

export function GET() {
  const corpo = PROGRESSIER
    ? `if (typeof importScripts === "function") {\n  importScripts(${JSON.stringify(PROGRESSIER.sw)});\n}\n`
    : proprio;
  return new Response(corpo, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Service-Worker-Allowed": "/",
    },
  });
}
