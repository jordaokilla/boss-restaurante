import type { PorqueSemPin } from "./tipos";

/**
 * Porque é que uma pessoa não pode ter PIN (restaurante._pin_porque, na base). Só o Técnico e o Gestor têm PIN;
 * o Director, o Administrador, quem gere a empresa, quem tem acessos de menu dados à parte e o contabilista externo
 * entram sempre com o email, a palavra-passe e o segundo factor. Ficheiro igual no boss-loja.
 */
const NIVEL: Record<string, string> = { colaborador: "Técnico", chefe: "Gestor", director: "Director", admin: "Administrador" };

function nivelNoDepartamento(p: PorqueSemPin): string {
  const nivel = NIVEL[p.nivel ?? ""] ?? "Director";
  if (!p.departamento) return nivel;
  return p.departamento === "Financeiro" ? `${nivel} Financeiro` : `${nivel} de ${p.departamento}`;
}

const ENTRA = "entra sempre com o email, a palavra-passe e o segundo factor";

/** A frase do ecrã «O meu PIN». */
export function semPinTexto(p: PorqueSemPin | null | undefined): string {
  switch (p?.tipo) {
    case "nivel":
      return `No BOSS, a sua conta tem o nível ${nivelNoDepartamento(p)}, e com esse nível ${ENTRA}. Para usar PIN, peça a quem gere a empresa que mude o seu nível para Técnico ou Gestor, no BOSS, em Configurações › Equipa.`;
    case "departamento_extra":
      return `No BOSS, a sua conta tem um departamento adicional com o nível Director ou acima, e com esse acesso ${ENTRA}. Para usar PIN, peça a quem gere a empresa que o mude para Gestor ou o retire, no BOSS, em Configurações › Equipa.`;
    case "outra_empresa":
      return `A sua conta é Director ou Administrador noutra empresa do BOSS, e com esse acesso ${ENTRA}.`;
    case "menus":
      return `No BOSS, a sua conta tem acessos a menus dados à parte, e com eles ${ENTRA}. Para usar PIN, peça a quem gere a empresa que os retire.`;
    case "contabilista":
      return `A sua conta é de contabilista externo no BOSS, e com esse acesso ${ENTRA}.`;
    default:
      return `Quem gere a empresa no BOSS ${ENTRA}.`;
  }
}

/** A frase curta de Gestão › Equipa, por baixo do nome. */
export function semPinCurto(p: PorqueSemPin): string {
  switch (p.tipo) {
    case "nivel":
      return `Sem PIN: é ${nivelNoDepartamento(p)} no BOSS (o PIN é para Técnico ou Gestor)`;
    case "departamento_extra":
      return "Sem PIN: é Director num departamento adicional no BOSS";
    case "outra_empresa":
      return "Sem PIN: gere outra empresa no BOSS";
    case "menus":
      return "Sem PIN: tem acessos a menus dados à parte no BOSS";
    case "contabilista":
      return "Sem PIN: contabilista externo no BOSS";
    default:
      return "Sem PIN: gere a empresa no BOSS";
  }
}
