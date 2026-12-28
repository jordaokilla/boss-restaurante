/**
 * O service worker que deixa a aplicação abrir sem internet. Gera o texto do ficheiro servido em /progressier.js.
 *
 *  - Ao instalar, guarda as páginas da equipa (`paginas`) e os ficheiros de que elas precisam (/_next/static/…).
 *  - Abrir uma página: vai à rede (até 4 s); sem rede, serve a cópia guardada dessa página (sem olhar para o «?…»),
 *    e só sem cópia mostra a página «Sem ligação» (`semLigacao`).
 *  - Ficheiros /_next/static/… (nunca mudam de conteúdo): do aparelho, senão da rede, e ficam guardados.
 *  - Tudo o resto (dados, login, pedidos RSC) segue para a rede sem passar por aqui.
 *  - Com `importar` (o service worker do Progressier), importa-o depois: as notificações continuam a funcionar e os
 *    pedidos que esta peça trata não chegam lá.
 * Cada versão da aplicação tem a sua gaveta (`versao`); ao activar, as antigas apagam-se.
 */
export interface OpcoesServico {
  nome: string;
  versao: string;
  paginas: string[];
  semLigacao: string;
  extras?: string[];
  importar?: string | null;
  /**
   * Notificações push mais insistentes: ficam no ecrã até alguém lhes tocar, voltam a tocar e a vibrar mesmo quando
   * substituem uma anterior, e vibram com força onde o aparelho deixa. Envolve o showNotification antes de importar
   * o service worker do Progressier, que o chama com o conteúdo do aviso.
   */
  reforcarNotificacoes?: boolean;
}

export function servicoSemRede(o: OpcoesServico): string {
  const config = JSON.stringify({
    gaveta: `${o.nome}-${o.versao}`,
    prefixo: `${o.nome}-`,
    paginas: o.paginas,
    semLigacao: o.semLigacao,
    extras: o.extras ?? [],
  });
  const corpo = `
const C = ${config};
const ESTATICO = /\\/_next\\/static\\/[^"'\\\\)\\s]+/g;
const IMAGEM = /\\/_next\\/image\\?[^"'\\\\)\\s]+/g;

async function guardarPagina(cache, url) {
  const r = await fetch(url, { cache: "no-store", credentials: "same-origin" });
  if (!r.ok) return;
  const html = await r.clone().text();
  await cache.put(url, r);
  // Os ficheiros da página e as imagens optimizadas pelo Next (o logótipo do cabeçalho, por exemplo).
  const imagens = (html.match(IMAGEM) || []).map((u) => u.replace(/&amp;/g, "&"));
  const ficheiros = [...new Set([...(html.match(ESTATICO) || []), ...imagens])];
  await Promise.all(ficheiros.map((f) => cache.match(f).then((ja) => ja || fetch(f).then((x) => x.ok && cache.put(f, x)).catch(() => {}))));
}

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(C.gaveta);
    await Promise.all([...C.extras, C.semLigacao].map((u) => fetch(u, { cache: "no-store" }).then((r) => r.ok && cache.put(u, r)).catch(() => {})));
    for (const p of C.paginas) { try { await guardarPagina(cache, p); } catch (_) {} }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter((k) => k.startsWith(C.prefixo) && k !== C.gaveta).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

function comPrazo(p, ms) {
  return new Promise((ok, falha) => { const t = setTimeout(() => falha(new Error("prazo")), ms); p.then((r) => { clearTimeout(t); ok(r); }, (x) => { clearTimeout(t); falha(x); }); });
}

async function abrirPagina(pedido) {
  const cache = await caches.open(C.gaveta);
  const url = new URL(pedido.url);
  const chave = url.pathname;
  try {
    const r = await comPrazo(fetch(pedido), 4000);
    if (r.ok && C.paginas.includes(chave)) cache.put(chave, r.clone()).catch(() => {});
    return r;
  } catch (_) {
    return (await cache.match(chave)) || (await cache.match(C.semLigacao)) || Response.error();
  }
}

async function ficheiroEstatico(pedido) {
  const cache = await caches.open(C.gaveta);
  const ja = await cache.match(pedido.url);
  if (ja) return ja;
  const r = await fetch(pedido);
  if (r.ok) cache.put(pedido.url, r.clone()).catch(() => {});
  return r;
}

self.addEventListener("fetch", (e) => {
  const pedido = e.request;
  if (pedido.method !== "GET") return;
  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin) return;
  if (pedido.mode === "navigate") {
    e.respondWith(abrirPagina(pedido));
    e.stopImmediatePropagation();
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname === "/_next/image" || C.extras.includes(url.pathname)) {
    e.respondWith(ficheiroEstatico(pedido));
    e.stopImmediatePropagation();
  }
});

self.addEventListener("message", (e) => {
  if (e.data === "guardar-paginas") {
    e.waitUntil(caches.open(C.gaveta).then(async (cache) => { for (const p of C.paginas) { try { await guardarPagina(cache, p); } catch (_) {} } }));
  }
});
`;
  const reforcar = o.reforcarNotificacoes ? `
(function () {
  var R = self.ServiceWorkerRegistration && self.ServiceWorkerRegistration.prototype;
  if (!R || R.__bossReforco) return;
  var original = R.showNotification;
  R.showNotification = function (titulo, opcoes) {
    var o = Object.assign({}, opcoes || {});
    o.requireInteraction = true;
    o.silent = false;
    o.renotify = true;
    if (!o.tag) o.tag = "boss-" + Date.now();
    o.vibrate = [600, 150, 600, 150, 600, 150, 900];
    return original.call(this, titulo, o);
  };
  R.__bossReforco = true;
})();
` : "";
  const importar = o.importar ? `\nif (typeof importScripts === "function") {\n  importScripts(${JSON.stringify(o.importar)});\n}\n` : "";
  return corpo + reforcar + importar;
}
