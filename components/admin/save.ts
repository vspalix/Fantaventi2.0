"use client";

import { useRef, useState } from "react";
import { readableError } from "@/lib/feedback";
import { pushToast } from "@/lib/toast";

// Salvataggi dell'area admin: stesse regole in tutte le pagine nuove.

export async function request<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Operazione non riuscita.");
  return body;
}

export const json = (body: unknown, method = "POST"): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Un salvataggio alla volta, con l'esito sempre detto. */
export function useSave() {
  const [pending, setPending] = useState(false);
  const flight = useRef(false);
  async function run(task: () => Promise<string>) {
    if (flight.current) return false;
    flight.current = true;
    setPending(true);
    try {
      pushToast("ok", await task());
      return true;
    } catch (reason) {
      pushToast("err", readableError(reason, "Operazione non riuscita."));
      return false;
    } finally {
      flight.current = false;
      setPending(false);
    }
  }
  return { pending, run };
}
