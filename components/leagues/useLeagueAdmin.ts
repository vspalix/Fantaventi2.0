"use client";

import { useState } from "react";
import { readJson, type LeagueAdminInput } from "@/components/leagues/hub-helpers";
import { readableError } from "@/lib/feedback";
import { pushToast } from "@/lib/toast";
import type { LeagueDetail, LeagueHubData, ScoringChoice } from "@/lib/types";

/** Le azioni dell'admin di lega: impostazioni, delegati e rimozione di una squadra. */
export function useLeagueAdmin({
  leagueId,
  applyHub,
  setPending,
  setError,
  setMessage,
  flight,
}: {
  leagueId: string;
  applyHub: (hub: LeagueHubData) => void;
  setPending: (pending: boolean) => void;
  setError: (error: string | null) => void;
  setMessage: (message: string | null) => void;
  flight: { current: boolean };
}) {
  const [scoringAsk, setScoringAsk] = useState<{ input: LeagueAdminInput; choice: ScoringChoice } | null>(null);

  /** Rilegge la lega dopo una modifica fatta fuori dalle impostazioni. */
  async function reloadHub() {
    const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${leagueId}/hub`));
    applyHub(body.hub);
  }

  async function saveLeagueAdmin(input: LeagueAdminInput) {
    if (flight.current) return;
    flight.current = true;
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const saved = await readJson<{ league?: LeagueDetail; needsScoringChoice?: ScoringChoice }>(await fetch(`/api/leagues/${leagueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }));
      // Non ha salvato niente: prima l'admin dice da quando valgono i bonus cambiati.
      if (saved.needsScoringChoice) {
        setScoringAsk({ input, choice: saved.needsScoringChoice });
        return;
      }
      const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${leagueId}/hub`));
      applyHub(body.hub);
      const done = input.regenerateCode
        ? "Nuovo codice invito generato."
        : input.scoringApply === "from-now"
          ? "Impostazioni salvate. I bonus cambiati valgono da ora."
          : input.scoringApply === "all"
            ? "Impostazioni salvate. Tutte le giornate sono ricalcolate."
            : "Impostazioni della lega salvate.";
      setScoringAsk(null);
      setMessage(done);
      pushToast("ok", done);
    } catch (reason) {
      setScoringAsk(null);
      const text = readableError(reason, "Salvataggio non riuscito.");
      setError(text);
      pushToast("err", text);
    } finally {
      flight.current = false;
      setPending(false);
    }
  }

  async function grantDelegate(userId: string) {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      await readJson(await fetch(`/api/leagues/${leagueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grantDelegateUserId: userId }),
      }));
      const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${leagueId}/hub`));
      applyHub(body.hub);
      setMessage("Admin delegato nominato. Il laboratorio globale resta del super admin.");
    } catch (reason) {
      setError(readableError(reason, "Nomina non riuscita."));
    } finally {
      setPending(false);
    }
  }

  async function revokeDelegate(userId: string) {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      await readJson(await fetch(`/api/leagues/${leagueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revokeDelegateUserId: userId }),
      }));
      const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${leagueId}/hub`));
      applyHub(body.hub);
      setMessage("Admin delegato rimosso.");
    } catch (reason) {
      setError(readableError(reason, "Revoca non riuscita."));
    } finally {
      setPending(false);
    }
  }

  async function remove(fantasyTeamId: string) {
    setPending(true);
    setError(null);
    try {
      await readJson(await fetch(`/api/leagues/${leagueId}/members`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fantasyTeamId }),
      }));
      const body = await readJson<{ hub: LeagueHubData }>(await fetch(`/api/leagues/${leagueId}/hub`));
      applyHub(body.hub);
    } catch (reason) {
      setError(readableError(reason, "Rimozione non riuscita."));
    } finally {
      setPending(false);
    }
  }

  return { scoringAsk, setScoringAsk, reloadHub, saveLeagueAdmin, grantDelegate, revokeDelegate, remove };
}
