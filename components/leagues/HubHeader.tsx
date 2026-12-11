"use client";

import { DeadlineCountdown } from "@/components/home/DeadlineCountdown";
import { BackLink } from "@/components/leagues/BackLink";
import { closingTime } from "@/components/leagues/hub-helpers";
import type { HubTab } from "@/lib/hub-tabs";
import type { LeagueHubData } from "@/lib/types";

/** L'intestazione della pagina, uguale al titolo della voce di menu. */
export function HubHeader({
  shownTab,
  hub,
  selected,
  canEdit,
  onHome,
}: {
  shownTab: HubTab;
  hub: LeagueHubData;
  selected: LeagueHubData["gameweeks"][number] | null;
  canEdit: boolean;
  onHome: () => void;
}) {
  return (
    <>
    {shownTab === "risultati" ? (
      <header>
        <h1 className="section-title">Risultati</h1>
      </header>
    ) : shownTab === "classifica" ? (
      <header>
        <h1 className="section-title">Classifica</h1>
      </header>
    ) : shownTab === "formazione" ? (
      <header className="lineup-head">
        <h1 className="section-title">Formazione</h1>
        {selected ? (
          <div className="lineup-head-row">
            <p className="small muted" suppressHydrationWarning>
              Giornata {selected.number}{canEdit ? ` · chiude ${closingTime(selected.deadlineAt)}` : ""}
            </p>
            {canEdit ? <DeadlineCountdown deadlineAt={selected.deadlineAt} label="" compact /> : null}
          </div>
        ) : null}
      </header>
    ) : shownTab === "coppa" ? (
      <header>
        <BackLink label={hub.league.name} onClick={() => onHome()} />
        <h1 className="section-title">Coppa</h1>
      </header>
    ) : shownTab === "regolamento" ? (
      <header>
        <BackLink label={hub.league.name} onClick={() => onHome()} />
        <h1 className="section-title">Regolamento</h1>
      </header>
    ) : shownTab === "bacheca" ? (
      <header>
        <BackLink label={hub.league.name} onClick={() => onHome()} />
        <h1 className="section-title">Bacheca</h1>
      </header>
    ) : shownTab === "lega" ? (
      <header>
        <BackLink label={hub.league.name} onClick={() => onHome()} />
        <h1 className="section-title">Impostazioni lega</h1>
      </header>
    ) : null}
    </>
  );
}
