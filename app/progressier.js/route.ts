import { PROGRESSIER } from "@/lib/config";
import { servicoSemRede } from "@/lib/sem-rede/servico";

/**
 * O service worker da aplicação, em /progressier.js (o nome e o sítio que o Progressier exige: a mesma raiz e o
 * mesmo ficheiro servem antes e depois de o ligar).
 *  - Guarda as páginas da equipa e os ficheiros delas, para a aplicação abrir sem internet (lib/sem-rede/servico.ts).
 *    Os dados (sala, menu, pedidos) nunca passam por aqui: as cópias deles ficam na aplicação, por restaurante.
 *  - Com Progressier: importa também o service worker dele, que trata das notificações e da instalação.
 * A versão muda a cada publicação na Vercel, e com ela a gaveta das páginas.
 */
const VERSAO = process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "local";

export function GET() {
  const corpo = servicoSemRede({
    nome: "boss-restaurante",
    versao: VERSAO,
    paginas: ["/", "/entrar", "/sala", "/mesa", "/estacao", "/caixa", "/conta", "/pequeno-almoco"],
    semLigacao: "/offline.html",
    extras: ["/boss.png", "/icone-192.png", "/manifest.webmanifest"],
    importar: PROGRESSIER?.sw ?? null,
    // Chamar o empregado, pedir a conta e os outros avisos: ficam no ecrã até alguém lhes tocar e vibram com força.
    reforcarNotificacoes: true,
  });
  return new Response(corpo, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Service-Worker-Allowed": "/",
    },
  });
}
