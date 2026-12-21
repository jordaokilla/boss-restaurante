// Provas da entrada com PIN, feitas pela API como a aplicação as faz: logins reais com a palavra-passe, a função
// `restaurante-pin` com a origem da aplicação e o bilhete do PIN na API de dados.
// Uso: URL=https://<projecto>.supabase.co CHAVE=<chave publicável> SENHA=<senha das contas de teste> node base-de-testes/provas_pin.mjs
// Só na base de testes, com as contas da empresa «Muxima PIN (teste)» (gerente.ilha, ana e carla @muxima.teste, todas
// do estabelecimento Muxima Ilha). Muda os PIN destas contas e regista um aparelho que desliga no fim.
// ORIGEM: a origem que a função aceita (por omissão https://rest.boss.ao; o Node pode enviá-la, um navegador não).
const URL = process.env.URL, CHAVE = process.env.CHAVE, SENHA = process.env.SENHA;
const ORIGEM = process.env.ORIGEM ?? "https://rest.boss.ao";
if (!URL || !CHAVE || !SENHA) { console.error("Faltam URL, CHAVE ou SENHA."); process.exit(2); }
if (URL.includes("dobrnawzvftlquhyonkn")) { console.error("Esta é a base do BOSS. As provas do PIN só correm na base de testes."); process.exit(2); }

let passou = 0, falhou = 0;
const ok = (cond, nome, extra = "") => { cond ? passou++ : falhou++; console.log(`${cond ? "✓" : "✗"} ${nome}${cond ? "" : "  → " + extra}`); };
const j = (x) => JSON.stringify(x);

async function entrar(email) {
  const r = await fetch(`${URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: CHAVE, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: SENHA }) });
  const d = await r.json();
  if (!d.access_token) throw new Error(`login ${email}: ${j(d)}`);
  return d.access_token;
}
const ler = async (r) => { const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null; } catch { d = t; } return { d, estado: r.status, erro: r.ok ? null : d?.message ?? String(t), codigo: d?.code }; };
function cliente(token) {
  const h = { apikey: CHAVE, "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  return {
    rpc: async (fn, args = {}) => ler(await fetch(`${URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { ...h, "Content-Profile": "restaurante" }, body: JSON.stringify(args) })),
    pub: async (tabela) => ler(await fetch(`${URL}/rest/v1/${tabela}?select=id&limit=1`, { headers: h })),
    authUser: async () => ler(await fetch(`${URL}/auth/v1/user`, { headers: h })),
  };
}
async function funcao(corpo, { origem = ORIGEM, bilhete } = {}) {
  const r = await fetch(`${URL}/functions/v1/restaurante-pin`, {
    method: "POST",
    headers: { apikey: CHAVE, "Content-Type": "application/json", ...(origem ? { Origin: origem } : {}), ...(bilhete ? { Authorization: `Bearer ${bilhete}` } : {}) },
    body: JSON.stringify(corpo),
  });
  return ler(r);
}

const gerente = cliente(await entrar("gerente.ilha@muxima.teste"));
const ana = cliente(await entrar("ana@muxima.teste"));
const carla = cliente(await entrar("carla@muxima.teste"));
const dono = cliente(await entrar("dono@muxima.teste"));
const ID = { ana: "58a6189d-bc49-4b29-a6eb-8f271c1d42bf", carla: "1c81e1c6-8950-4cf3-9544-12dced1322ee", gerente: "5baa1489-36e1-440e-b5ef-f2e8646c5ce1" };
const PIN = { ana: "4831", carla: "7395", gerente: "5082" };

// --- O meu PIN (com a palavra-passe)
let r = await ana.rpc("pin_estado");
ok(r.d?.pode === true, "O meu PIN: a empregada pode ter PIN", j(r));
r = await ana.rpc("pin_criar", { p_pin: "1234" });
ok(/fácil de adivinhar/.test(r.erro ?? ""), "O meu PIN: 1234 é recusado por ser fácil (o ecrã avisa antes com pinFraco)", j(r));
r = await ana.rpc("pin_criar", { p_pin: PIN.ana });
ok(r.d?.tem_pin === true, "O meu PIN: a empregada cria o seu PIN", j(r));
ok((await carla.rpc("pin_criar", { p_pin: PIN.carla })).d?.tem_pin === true, "O meu PIN: a Carla (duas casas) cria o seu PIN");
ok((await gerente.rpc("pin_criar", { p_pin: PIN.gerente })).d?.tem_pin === true, "O meu PIN: um gerente do restaurante com nível de colaborador no BOSS também pode ter PIN");
r = await dono.rpc("pin_estado");
ok(r.d?.pode === false && r.d?.motivo === "gere_empresa", "O meu PIN: quem gere a empresa não tem PIN (o ecrã explica porquê)", j(r));

// --- Gestão › Aparelhos: activar este aparelho
r = await gerente.rpc("terminais_lista");
ok(r.d?.so_leitura === false && Array.isArray(r.d?.equipa), "Aparelhos: o gerente com a palavra-passe pode gerir", j(r).slice(0, 200));
r = await gerente.rpc("terminal_registar", { p_nome: "Provas da PWA" });
const segredo = r.d?.segredo;
const terminalId = r.d?.id;
ok(/^[0-9a-f]{64}$/.test(segredo ?? "") && r.d?.casa === "Muxima Ilha", "Aparelhos: «Activar a entrada por PIN neste aparelho» devolve o segredo uma vez, na casa do gerente", j(r));

// --- A entrada no aparelho
r = await funcao({ accao: "nomes", terminal: segredo }, { origem: "https://outro-site.example" });
ok(r.estado === 403, "Função: outra origem é recusada", j(r));
r = await funcao({ accao: "nomes", terminal: segredo });
const pessoas = r.d?.pessoas ?? [];
ok(r.d?.terminal?.casa === "Muxima Ilha" && pessoas.some((p) => p.id === ID.ana) && pessoas.some((p) => p.id === ID.carla), "Equipa: a Ana e a Carla aparecem no aparelho da Ilha", j(r));
ok(typeof r.d?.terminal?.bloqueio_minutos === "number" && typeof r.d?.terminal?.bloquear_apos_pedido === "boolean", "Equipa: o aparelho diz quando sai sozinho", j(r.d?.terminal));
ok(!pessoas.some((p) => p.id === "4fe445f5-c009-4ff4-82f0-8f54c5b5d3a3"), "Equipa: o Beto (só Talatona) não aparece na Ilha");
r = await funcao({ accao: "entrar", terminal: segredo, pessoa: ID.ana, pin: "4832" });
ok(r.d?.erro === "Não foi possível entrar. Confirme o PIN e tente de novo." && !("bloqueado_ate" in (r.d ?? {})), "PIN errado: a frase genérica (o ecrã acrescenta «faltam N tentativas»)", j(r));
r = await funcao({ accao: "entrar", terminal: segredo, pessoa: ID.ana, pin: PIN.ana });
const bilhete = r.d?.sessao?.access_token;
ok(!!bilhete && !r.d.sessao.refresh_token && typeof r.d.sessao.expires_at === "number", "PIN certo: só um bilhete de acesso, sem bilhete de renovação", j(r).slice(0, 200));

const comPin = cliente(bilhete);
r = await comPin.rpc("eu");
ok(r.d?.user_id === ID.ana && r.d?.casa?.nome === "Muxima Ilha", "Com o PIN: a aplicação carrega a pessoa na casa do aparelho", j(r).slice(0, 200));
ok((await comPin.rpc("pin_sessao_actual")).d === true, "Com o PIN: pin_sessao_actual diz que a sessão é do PIN (o ecrã não pede segundo factor)");
r = await comPin.pub("profiles");
ok(r.estado === 403 && r.codigo === "PT403", "Com o PIN: o esquema public do BOSS é recusado (o ecrã esconde mudar de casa e o atalho para o BOSS)", j(r));
r = await comPin.authUser();
ok(r.estado === 403 || r.estado === 401, "Com o PIN: o Auth recusa o bilhete (não muda palavra-passe nem email)", j(r));
r = await comPin.rpc("pin_criar", { p_pin: "6193" });
ok(/palavra-passe/.test(r.erro ?? ""), "Com o PIN: não se muda o PIN (o ecrã esconde «O meu PIN»)", j(r));
r = await funcao({ accao: "renovar", terminal: segredo }, { bilhete });
ok(r.d?.aguarde === true, "Renovar logo a seguir: «aguarde» (o ecrã só renova 8 minutos antes do fim)", j(r));
r = await funcao({ accao: "renovar", terminal: segredo });
ok(r.d?.sessao_terminada === true, "Renovar sem bilhete: a sessão não continua", j(r));

// --- Trocar de pessoa: «Sair» termina a sessão no servidor
ok((await comPin.rpc("pin_sessao_terminar")).d === true, "Trocar: a sessão do PIN termina no servidor");
r = await comPin.rpc("eu");
ok(r.estado === 401 && r.codigo === "PT401", "Trocar: o bilhete deixa logo de valer (o ecrã volta à equipa)", j(r));
r = await funcao({ accao: "nomes", terminal: segredo });
ok((r.d?.pessoas ?? []).some((p) => p.id === ID.ana), "Trocar: o aparelho continua activado e a equipa continua lá");

// --- Um gerente que entrou com o PIN só vê a gestão dos aparelhos
r = await funcao({ accao: "entrar", terminal: segredo, pessoa: ID.gerente, pin: PIN.gerente });
const gerentePin = cliente(r.d?.sessao?.access_token);
r = await gerentePin.rpc("terminais_lista");
ok(r.d?.so_leitura === true, "Gerente com o PIN: Aparelhos só para ver (so_leitura)", j(r).slice(0, 200));
r = await gerentePin.rpc("terminal_registar", { p_nome: "Não devia" });
ok(/palavra-passe/.test(r.erro ?? ""), "Gerente com o PIN: não activa aparelhos", j(r));
r = await gerentePin.rpc("pin_desbloquear", { p_user: ID.carla });
ok(/palavra-passe/.test(r.erro ?? ""), "Gerente com o PIN: não desbloqueia", j(r));
await gerentePin.rpc("pin_sessao_terminar");

// --- Força bruta: 5 erros bloqueiam; o gerente vê e desbloqueia
let ultimo = null;
for (let i = 0; i < 5; i++) ultimo = await funcao({ accao: "entrar", terminal: segredo, pessoa: ID.carla, pin: "0918" });
ok(typeof ultimo.d?.bloqueado_ate === "string" && new Date(ultimo.d.bloqueado_ate) > new Date(), "Bloqueio: ao 5.º PIN errado a pessoa fica bloqueada (com a hora)", j(ultimo));
r = await funcao({ accao: "entrar", terminal: segredo, pessoa: ID.carla, pin: PIN.carla });
ok(!!r.d?.bloqueado_ate && !r.d?.sessao, "Bloqueio: nem o PIN certo entra enquanto dura", j(r));
r = await gerente.rpc("terminais_lista");
const carlaNaLista = r.d?.equipa?.find((p) => p.user_id === ID.carla);
ok(!!carlaNaLista?.bloqueado_ate && carlaNaLista.bloqueada_em >= 1, "Equipa: o gerente vê quem está bloqueado e até quando", j(carlaNaLista));
ok(r.d?.tentativas?.some((a) => a.resultado === "pin_errado" && a.pessoa === "Carla Duas Casas"), "Registo: as tentativas erradas aparecem com o nome");
ok((await gerente.rpc("pin_desbloquear", { p_user: ID.carla })).d === true, "Equipa: o gerente desbloqueia");
r = await funcao({ accao: "entrar", terminal: segredo, pessoa: ID.carla, pin: PIN.carla });
ok(!!r.d?.sessao?.access_token, "Desbloqueada: entra com o PIN", j(r).slice(0, 200));
await cliente(r.d?.sessao?.access_token).rpc("pin_sessao_terminar");

// --- Aparelhos: mudar, apagar o PIN de alguém, desligar
r = await gerente.rpc("terminal_mudar", { p_terminal: terminalId, p_nome: "Provas da PWA", p_bloqueio_minutos: 5, p_bloquear_apos_pedido: true });
ok(r.d?.bloqueio_minutos === 5 && r.d?.bloquear_apos_pedido === true, "Aparelhos: mudar o tempo para sair sozinho e sair depois de cada pedido", j(r));
ok((await gerente.rpc("pin_apagar", { p_user: ID.ana })).d === true, "Equipa: o gerente apaga o PIN da Ana");
r = await funcao({ accao: "nomes", terminal: segredo });
ok(!(r.d?.pessoas ?? []).some((p) => p.id === ID.ana), "Equipa: sem PIN, a Ana deixa de aparecer no aparelho");
ok((await ana.rpc("pin_estado")).d?.tem_pin === false, "O meu PIN: a Ana vê que já não tem PIN (cria outro)");
r = await gerente.rpc("terminal_desligar", { p_terminal: terminalId });
ok(r.d?.id === terminalId, "Aparelhos: desligar", j(r));
r = await funcao({ accao: "nomes", terminal: segredo });
ok(r.d?.terminal_invalido === true, "Desligado: o aparelho volta ao email e palavra-passe", j(r));

console.log(`\n${passou} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
