"use client";

import Link from "next/link";
import { ChampionshipCard } from "@/components/leagues/ChampionshipCard";
import { CopyInviteLink } from "@/components/leagues/CopyInviteLink";
import { hasHeadToHead, startedChampionship } from "@/lib/league-rules";
import type { HubTab } from "@/lib/hub-tabs";
import type { LeagueDetail } from "@/lib/types";
import { gameModeLabel, isDirectCup } from "@/lib/league-rules";

/** La pagina della lega: il codice per invitare e le sue sezioni. */
export function LeagueLanding({
  league,
  needsRoster,
  onOpen,
  onChanged,
}: {
  league: LeagueDetail;
  needsRoster: boolean;
  onOpen: (tab: HubTab) => void;
  onChanged: () => Promise<void>;
}) {
  const role = league.isOwner ? "admin di lega" : league.isManager ? "admin delegato" : null;
  const rows: { tab: HubTab; icon: string; title: string; detail: string }[] = [
    { tab: "squadre", icon: String(league.participants.length), title: "Squadre", detail: "Rose e formazioni di tutti" },
    ...(league.rules.format === "hybrid" ? [{ tab: "coppa" as const, icon: "♛", title: "Coppa", detail: "Tabellone e risultati" }] : []),
    { tab: "bacheca", icon: "★", title: "Bacheca", detail: "Premi di giornata e messaggi" },
    { tab: "regolamento", icon: "§", title: "Regolamento", detail: "Le regole di questa lega" },
    {
      tab: "lega",
      icon: "⚙",
      title: "Impostazioni lega",
      detail: league.isManager ? "Partecipanti, punteggi e mercato" : "Le scelte di chi la amministra",
    },
  ];
  return (
    <>
      <header>
        <h1 className="section-title">{league.name}</h1>
        <p className="small muted">
          {[
            gameModeLabel(league.rules),
            // Nell'eliminazione diretta l'ultima giornata dipende da quante squadre si iscrivono.
            isDirectCup(league.rules) && league.rules.cup.seeds.length === 0
              ? `dalla giornata ${league.startMatchday}`
              : `giornate ${league.startMatchday}–${league.endMatchday}`,
            league.rules.visibility === "public" ? "pubblica" : "privata",
            role,
          ].filter(Boolean).join(" · ")}
        </p>
      </header>
      {needsRoster ? (
        <section className="card stack roster-todo">
          <h2>Primo passo: la rosa</h2>
          <p>Scegli 20 calciatori, uno per ogni club di Serie A. Poi schieri la formazione.</p>
          <Link className="primary" href="/rosa?componi=1">Crea la tua rosa</Link>
        </section>
      ) : null}
      {/* Dal via del campionato non entra più nessuno: il codice invito non serve. */}
      {startedChampionship(league.rules) ? null : (
        <section className="card lega-invite">
          <div>
            <p className="small muted">Codice invito</p>
            <p className="lega-code">{league.joinCode}</p>
          </div>
          <CopyInviteLink code={league.joinCode} />
        </section>
      )}
      {hasHeadToHead(league.rules) ? <ChampionshipCard league={league} onChanged={onChanged} /> : null}
      <section className="card lega-rows">
        {rows.map((row) => (
          <button className="lega-row" type="button" key={row.tab} onClick={() => onOpen(row.tab)}>
            <span className="lega-ico" aria-hidden="true">{row.icon}</span>
            <span className="lega-text">
              <strong>{row.title}</strong>
              <small>{row.detail}</small>
            </span>
            <span className="lega-go" aria-hidden="true">›</span>
          </button>
        ))}
        <Link className="lega-row" href="/faq">
          <span className="lega-ico" aria-hidden="true">?</span>
          <span className="lega-text">
            <strong>FAQ</strong>
            <small>Le domande più frequenti</small>
          </span>
          <span className="lega-go" aria-hidden="true">›</span>
        </Link>
      </section>
      <Link className="ghost" href="/leghe">Le mie leghe: cambia, entra o crea</Link>
    </>
  );
}
