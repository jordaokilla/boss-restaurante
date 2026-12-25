"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "./config";
import { sessaoPinGuardada } from "./terminal";
import { BILHETE_LOCAL } from "./pinSemRede";

let conta: SupabaseClient | null = null;

/**
 * Cliente da conta BOSS (email e palavra-passe, segundo factor). É o único com `auth`: entrar, sair (sempre só neste
 * aparelho), segundo factor.
 */
export function supabaseConta(): SupabaseClient {
  if (!conta) {
    conta = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "boss-restaurante" },
    });
  }
  return conta;
}

// Bilhete do PIN em uso neste separador (lib/terminal.ts). Nulo = não há sessão do PIN.
let bilhete: string | null | undefined;
let clientePin: SupabaseClient | null = null;
let clienteLocal: SupabaseClient | null = null;

function bilheteActual(): string | null {
  if (bilhete === undefined) bilhete = typeof window === "undefined" ? null : sessaoPinGuardada()?.bilhete.access_token ?? null;
  return bilhete;
}

/** Há uma sessão do PIN neste separador (a base é que diz se ainda vale). */
export function emSessaoPin(): boolean {
  return !!bilheteActual();
}

/**
 * Troca o bilhete do PIN (entrada, renovação) ou acaba com ele (nulo). O cliente do PIN não tem `auth`: usa o bilhete
 * tal como está (sem renovação pelo Auth, que o recusa) e passa-o também ao tempo real.
 */
export function definirBilhetePin(novo: string | null) {
  bilhete = novo;
  if (novo === BILHETE_LOCAL) return;
  // A sessão sem internet confirmou-se no servidor (ou acabou): o cliente que não sai do aparelho já não serve.
  if (clienteLocal) {
    void clienteLocal.removeAllChannels();
    clienteLocal = null;
  }
  if (!novo && clientePin) {
    void clientePin.removeAllChannels();
    clientePin = null;
  } else if (novo && clientePin) {
    void clientePin.realtime.setAuth(novo);
  }
}

/**
 * Cliente para os dados: o do PIN quando há uma sessão do PIN, senão o da conta. Numa sessão do PIN aberta sem internet
 * (BILHETE_LOCAL), um cliente que nunca chega ao servidor: cada pedido falha como falta de rede, por isso a aplicação
 * usa as cópias e a fila espera, até a sessão se confirmar no servidor (lib/sessao.tsx).
 */
export function supabase(): SupabaseClient {
  if (bilheteActual() === BILHETE_LOCAL) {
    if (!clienteLocal) {
      clienteLocal = createClient(SUPABASE_URL, SUPABASE_KEY, {
        accessToken: async () => null,
        global: { fetch: () => Promise.reject(new TypeError("Failed to fetch")) },
        realtime: { params: { eventsPerSecond: 1 } },
      });
    }
    return clienteLocal;
  }
  if (bilheteActual()) {
    if (!clientePin) {
      clientePin = createClient(SUPABASE_URL, SUPABASE_KEY, { accessToken: async () => bilheteActual() });
    }
    return clientePin;
  }
  return supabaseConta();
}

let anon: SupabaseClient | null = null;

/** Cliente sem sessão, para o menu público (o cliente do restaurante não tem login). */
export function supabasePublico(): SupabaseClient {
  if (!anon) {
    anon = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, storageKey: "boss-restaurante-publico" },
    });
  }
  return anon;
}
