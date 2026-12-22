# Peça comum «sem internet»

Esta pasta não importa nada do Hotel. É feita para ser copiada tal como está para os outros verticais Next.js do BOSS
(Restaurante, Saúde, Educação, Condomínio, Loja). A ligação a cada aplicação fica num ficheiro próprio (aqui `lib/semRede.ts`).

| Ficheiro | O que faz |
| --- | --- |
| `armazem.ts` | IndexedDB «boss-sem-rede» (cópias e fila). Se o navegador não tiver IndexedDB, guarda em memória. |
| `ligacao.ts` | Sabe se há internet. Quando falha, sonda o servidor com espera crescente (2 a 30 s) e avisa quando volta. |
| `copias.ts` | Cópias de leitura por âmbito (pessoa + casa), válidas 3 dias. |
| `fila.ts` | Fila de acções. Cada acção tem um número único (uuid) e a hora em que foi feita. Envia por ordem; em falha de rede pára e espera. |
| `servico.ts` | Gera o service worker: páginas pela rede (4 s) e, sem rede, pela cópia; ficheiros do Next guardados de uma vez. Importa o do Progressier. |
| `navegacao.ts` | Sem internet, os links fazem uma carga completa, que o service worker serve da cache. |
| `react.ts` | `useLigacao`, `useFila`, `lerComCopia`. |

## Como ligar num vertical

1. Em `lib/semRede.ts` da aplicação:
   - `definirAmbito(\`<vertical>:${user}:${casa}\`)` depois do login.
   - `definirSonda(...)` para `${SUPABASE_URL}/auth/v1/health`.
   - `registarEnviador(tipo, fn)` para cada acção. A resposta é `feito`, `aviso` ou `recusado`.
2. No servidor, cada acção sem internet tem uma função que recebe `p_envio` (o uuid) e `p_feita_em`. A função grava em
   `<esquema>.envios` para que um repetido devolva a primeira resposta. Modelo: `hotel.limpeza_sem_rede` (migração
   `20270420090000_hotel_sem_rede.sql` no appbossao).
3. Em `app/progressier.js/route.ts`: `servicoSemRede({ nome, versao, paginas, semLigacao, extras, importar })`.
4. Mostrar a faixa (`FaixaSemRede`) e o aviso «a mostrar a cópia das …» nos ecrãs que lêem cópias.

## Cuidados

- **Facturas:** não pôr facturas na fila enquanto não estiverem confirmados o prazo, as séries e a assinatura em contingência exigidos pela AGT.
- **Saúde:** os dados clínicos não devem ficar em cópia no aparelho. Guardar só a agenda do dia, sem notas clínicas. Apagar tudo ao sair (`apagarCopias`, `apagarFila`).
- **Sair da sessão:** se houver acções por enviar, pedir confirmação antes de apagar.
- **Imagens:** use `unoptimized` nas imagens fixas da moldura, ou guarde-as em `extras`, porque `/_next/image` só fica na cache depois de ser pedido.
