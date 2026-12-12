"use client";

import { LeagueAdminPanel } from "@/components/leagues/LeagueAdminPanel";
import { LeagueRulesReadout } from "@/components/leagues/LeagueRulesReadout";
import { ScoringChoiceDialog } from "@/components/leagues/ScoringChoiceDialog";
import type { useLeagueAdmin } from "@/components/leagues/useLeagueAdmin";
import type { LeagueHubData } from "@/lib/types";

/** La scheda «Impostazioni lega»: pannello dell'admin, oppure le regole in sola lettura. */
export function LeagueSettingsTab({
  hub,
  pending,
  admin,
}: {
  hub: LeagueHubData;
  pending: boolean;
  admin: ReturnType<typeof useLeagueAdmin>;
}) {
  const { scoringAsk, setScoringAsk, saveLeagueAdmin, grantDelegate, revokeDelegate, remove } = admin;
  return (
    <>
      {hub.league.isManager ? (
        <LeagueAdminPanel
          key={`${hub.league.id}-${hub.league.joinCode}-${hub.league.rules.format}-${hub.league.delegates.map((delegate) => delegate.userId).join(",")}`}
          league={hub.league}
          pending={pending}
          onSave={saveLeagueAdmin}
          onRemove={remove}
          onGrant={grantDelegate}
          onRevoke={revokeDelegate}
        />
      ) : <LeagueRulesReadout league={hub.league} />}
      {scoringAsk ? (
        <ScoringChoiceDialog
          choice={scoringAsk.choice}
          lastMatchday={scoringAsk.input.endMatchday}
          pending={pending}
          onPick={(scoringApply) => void saveLeagueAdmin({ ...scoringAsk.input, scoringApply })}
          onCancel={() => setScoringAsk(null)}
        />
      ) : null}
    </>
  );
}
