"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useShown } from "@/components/ShowMore";
import { leagueMatches, leagueStatus, type DirectoryLeague, type LeagueWeek } from "@/lib/admin-leagues";

const SEARCH_DELAY = 300;

type Filter = "all" | "attention" | "sandbox";

/** Squadre e persone si cercano sul server, poco dopo l'ultimo tasto. */
function usePeopleSearch(query: string) {
  const term = query.trim();
  const [result, setResult] = useState<{ term: string; found: Record<string, string[]>; failed: boolean }>({ term: "", found: {}, failed: false });
  useEffect(() => {
    if (term.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch(`/api/admin/leagues/search?q=${encodeURIComponent(term)}`)
        .then(async (response) => {
          if (!response.ok) throw new Error("ricerca non riuscita");
          return (await response.json()) as { found: Record<string, string[]> };
        })
        .then((body) => {
          if (!cancelled) setResult({ term, found: body.found, failed: false });
        })
        .catch(() => {
          if (!cancelled) setResult({ term, found: {}, failed: true });
        });
    }, SEARCH_DELAY);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [term]);
  const current = term.length >= 2 && result.term === term;
  return {
    found: current ? result.found : {},
    failed: current && result.failed,
    searching: term.length >= 2 && !current,
  };
}

export function LeagueDirectory({ week, leagues }: { week: LeagueWeek | null; leagues: DirectoryLeague[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const people = usePeopleSearch(query);
  const now = Date.now();

  const rows = leagues.map((league) => ({ league, status: leagueStatus(league, week, now) }));
  const attention = rows.filter((row) => row.status.attention).length;
  const tests = rows.filter((row) => row.league.sandbox).length;
  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "Tutte" },
    { id: "attention", label: attention > 0 ? `Da controllare · ${attention}` : "Da controllare" },
    ...(tests > 0 ? [{ id: "sandbox" as const, label: "Di prova" }] : []),
  ];

  // Prima quelle da guardare, poi in ordine di nome.
  const visible = useMemo(
    () => rows
      .filter((row) => (filter === "attention" ? row.status.attention : filter === "sandbox" ? row.league.sandbox : !row.league.sandbox || query.trim() !== ""))
      .filter((row) => leagueMatches(row.league, query) || Boolean(people.found[row.league.id]))
      .sort((left, right) => Number(right.status.attention) - Number(left.status.attention) || left.league.name.localeCompare(right.league.name, "it")),
    [rows, filter, query, people.found],
  );
  const list = useShown(visible);

  return (
    <div className="db gd adl">
      <input
        className="adl-search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Cerca lega, squadra, persona o codice"
        aria-label="Cerca lega, squadra, persona o codice"
        autoComplete="off"
      />
      <div className="gd-tabs" role="tablist" aria-label="Quali leghe mostrare">
        {filters.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}</button>
        ))}
      </div>
      {people.failed ? <p className="gd-message" data-tone="bad" role="alert">La ricerca tra squadre e persone non risponde: cerco solo tra nomi e codici.</p> : null}
      <section className="sa-card db-panel" aria-label="Leghe">
        {visible.length === 0 ? (
          <p className="sa-muted gd-empty" role="status">
            {people.searching ? "Cerco…" : query.trim() ? "Nessuna lega trovata." : filter === "attention" ? "Nessuna lega da controllare." : "Nessuna lega in questa stagione."}
          </p>
        ) : (
          <ul className="gd-list">
            {list.shown.map(({ league, status }) => (
              <li key={league.id}>
                <Link className="adl-row" href={league.sandbox ? "/admin/laboratorio" : `/admin/leghe/${league.id}`}>
                  <span className="gd-teams">
                    <strong>{league.name}</strong>
                    <small>
                      {league.teams} {league.teams === 1 ? "squadra" : "squadre"} · {league.sandbox ? "di prova" : `admin ${league.ownerName}`}
                      {people.found[league.id] ? ` · ${people.found[league.id].join(", ")}` : ""}
                    </small>
                  </span>
                  <span className="adl-pill" data-tone={status.tone}>{status.label}</span>
                  <span className="sa-chevron" aria-hidden="true">›</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {list.more}
      </section>
    </div>
  );
}
