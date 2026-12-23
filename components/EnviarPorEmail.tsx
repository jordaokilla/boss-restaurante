"use client";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Mail } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { mensagem } from "@/lib/api";

// Enviar a factura por e-mail ao cliente, ao lado de «Imprimir». Igual em todos os módulos do BOSS (cópia em cada
// aplicação): a base confere a pessoa como o talão do módulo (<esquema>.factura_email) e a função
// factura-email-enviar envia o e-mail com a ligação segura para descarregar o documento. O e-mail vem preenchido com
// o da ficha do cliente, se houver; fica na ficha só quando o cliente tem NIF próprio e ainda não tinha e-mail.
// Quem o usa passa key={chave}, para outro documento começar do início.

type Dados = { numero: string | null; cliente: string | null; email: string | null };
type Pedido = { pedido: string; email: string; numero: string | null; guardado: boolean };
type Estado = "fechado" | "aberto" | "a_enviar" | "enviado";

async function erroDaFuncao(error: unknown): Promise<string> {
  const ctx = (error as { context?: unknown })?.context;
  if (ctx instanceof Response) {
    try {
      const corpo = (await ctx.clone().json()) as { error?: string; message?: string };
      if (corpo?.error || corpo?.message) return String(corpo.error ?? corpo.message);
    } catch {
      // sem corpo legível: cai na mensagem geral
    }
  }
  return mensagem(error);
}

export function EnviarPorEmail({ esquema, chave, className = "btn btn-ghost w-full" }: { esquema: string; chave: string; className?: string }) {
  const [estado, setEstado] = useState<Estado>("fechado");
  const [email, setEmail] = useState("");
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (estado === "aberto") campo.current?.focus();
  }, [estado]);

  async function abrir() {
    setErro(null);
    setAviso(null);
    setEstado("aberto");
    if (dados) return;
    const { data, error } = await supabase().schema(esquema).rpc("factura_email", { [parametro(esquema)]: chave, p_email: null });
    if (error) {
      setErro(mensagem(error));
      return;
    }
    const d = data as Dados;
    setDados(d);
    if (d?.email) setEmail((actual) => actual || d.email || "");
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setAviso(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setErro("Escreva um e-mail válido (ex.: nome@empresa.ao).");
      return;
    }
    setEstado("a_enviar");
    try {
      const { data: pedido, error } = await supabase().schema(esquema).rpc("factura_email", { [parametro(esquema)]: chave, p_email: email.trim() });
      if (error) throw new Error(mensagem(error));
      const p = pedido as Pedido;
      const { data, error: falha } = await supabase().functions.invoke("factura-email-enviar", { body: { pedido: p.pedido } });
      if (falha) throw new Error(await erroDaFuncao(falha));
      const r = data as { sent?: boolean; message?: string };
      if (!r?.sent) throw new Error(r?.message ?? "O e-mail não saiu. Confirme o endereço com o cliente.");
      setEmail(p.email);
      setAviso(p.guardado ? "O e-mail ficou também na ficha do cliente." : null);
      setEstado("enviado");
    } catch (err) {
      setErro(err instanceof Error ? err.message : mensagem(err));
      setEstado("aberto");
    }
  }

  if (estado === "fechado") {
    return (
      <button type="button" className={className} onClick={abrir}>
        <Mail size={18} aria-hidden />
        Enviar por e-mail
      </button>
    );
  }

  if (estado === "enviado") {
    return (
      <div className="space-y-2 text-left">
        <p className="flex items-start gap-2 rounded-xl bg-success-soft px-4 py-3 text-sm text-success" role="status">
          <CheckCircle2 size={18} aria-hidden className="mt-0.5 shrink-0" />
          <span>
            Factura enviada para <strong className="break-all">{email}</strong>. O cliente recebe a ligação para a descarregar.
            {aviso && <> {aviso}</>}
          </span>
        </p>
        <button type="button" className="btn btn-ghost w-full" onClick={() => { setErro(null); setEstado("aberto"); }}>
          Enviar para outro e-mail
        </button>
      </div>
    );
  }

  return (
    <form className="card space-y-3 p-4 text-left" onSubmit={enviar} noValidate>
      <div>
        <label htmlFor={`email-${chave}`} className="field-label">E-mail do cliente</label>
        <input
          ref={campo}
          id={`email-${chave}`}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          className="field"
          placeholder="nome@empresa.ao"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={estado === "a_enviar"}
        />
        <p className="hint">
          {dados?.cliente && dados.email ? `E-mail da ficha de ${dados.cliente}. Pode mudá-lo.` : "O cliente recebe a factura com a ligação para a descarregar."}
        </p>
      </div>
      {erro && <p className="text-sm font-medium text-danger" role="alert">{erro}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => { setErro(null); setEstado("fechado"); }} disabled={estado === "a_enviar"}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary" disabled={estado === "a_enviar"}>
          <Mail size={18} aria-hidden />
          {estado === "a_enviar" ? "A enviar…" : "Enviar"}
        </button>
      </div>
    </form>
  );
}

/** O nome do identificador em cada módulo: o mesmo do talão. */
function parametro(esquema: string): string {
  switch (esquema) {
    case "loja": return "p_venda";
    case "restaurante": return "p_factura";
    case "hotel": return "p_invoice";
    case "saude": return "p_conta";
    case "educacao": return "p_pagamento";
    case "condominio": return "p_recebimento";
    default: throw new Error(`Módulo sem envio por e-mail: ${esquema}`);
  }
}
