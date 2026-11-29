"use client";

import { useEffect, useState } from "react";
import type { PlayerFormData } from "@/lib/player-form";

/** Sotto questa età non si richiede di nuovo. */
const FRESH_MS = 5 * 60 * 1000;

let kept: { data: PlayerFormData; at: number } | null = null;
let loading: Promise<PlayerFormData | null> | null = null;

function load() {
  if (kept && Date.now() - kept.at < FRESH_MS) return Promise.resolve(kept.data);
  loading ??= fetch("/api/players/form", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) return null;
      const data = await response.json() as PlayerFormData;
      kept = { data, at: Date.now() };
      return data;
    })
    // Sono informazioni in più: senza, la scelta funziona lo stesso. I guasti li segnala l'API.
    .catch(() => null)
    .finally(() => { loading = null; });
  return loading;
}

/** Media, ultimi voti e prossima partita: si leggono solo quando servono. */
export function usePlayerForm(enabled: boolean) {
  const [data, setData] = useState<PlayerFormData | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void load().then((result) => {
      if (!cancelled && result) setData(result);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return data;
}
