"use client";

import { useState } from "react";
import { AdminSheet } from "@/components/admin/AdminSheet";
import { PlayerPicker, RoleChip } from "@/components/admin/PlayerSheet";
import { json, request, useSave } from "@/components/admin/save";
import { useShown } from "@/components/ShowMore";
import { availabilityState, outList, parseAvailabilityFile, type CurrentMark, type ListPlayer } from "@/lib/admin-players";
import type { AvailabilitySettings } from "@/lib/server/availability";
import { pushToast } from "@/lib/toast";

export type AvailabilityBoard = {
  settings: AvailabilitySettings;
  ready: boolean;
  aliasNames: Record<string, string>;
  matchday: number | null;
  marks: CurrentMark[];
};

const PROVIDERS: Record<AvailabilitySettings["provider"], string> = {
  fantacalcio: "Fantacalcio",
  "api-football": "API-Football",
  "external-json": "Indirizzo JSON",
  manual: "Solo a mano",
};

const WHEN = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });

type Unmatched = AvailabilitySettings["unmatched"][number];

function Source({ settings, reload }: { settings: AvailabilitySettings; reload: () => Promise<void> }) {
  const [draft, setDraft] = useState({ provider: settings.provider, leagueId: settings.leagueId, season: settings.season, jsonUrl: settings.jsonUrl });
  const { pending, run } = useSave();
  const dirty = draft.provider !== settings.provider || draft.leagueId !== settings.leagueId || draft.season !== settings.season || draft.jsonUrl !== settings.jsonUrl;

  async function upload(file: File) {
    await run(async () => {
      const rows = parseAvailabilityFile(file.name, await file.text());
      if (rows.length === 0) throw new Error("Nel file non c'è nessuna riga valida.");
      if (!window.confirm(`Caricare ${rows.length} stati a mano sulla giornata aperta?`)) throw new Error("Caricamento annullato.");
      const body = await request<{ written?: number; unmatched?: unknown[] }>("/api/admin/availability", json({ action: "upload", rows }));
      await reload();
      const missed = body.unmatched?.length ? ` Non riconosciuti: ${body.unmatched.length}.` : "";
      return `Caricati ${body.written ?? 0} stati.${missed}`;
    });
  }

  return (
    <section className="sa-card db-panel" aria-label="Fonte e file">
      <details className="adm-fold">
        <summary>Fonte e file</summary>
        <div>
          <label className="adm-field">
            <span>Da dove arrivano</span>
            <select value={draft.provider} onChange={(event) => setDraft({ ...draft, provider: event.target.value as AvailabilitySettings["provider"] })}>
              {Object.entries(PROVIDERS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          {draft.provider === "api-football" ? (
            <>
              <label className="adm-field"><span>Codice del campionato</span><input type="number" value={draft.leagueId} onChange={(event) => setDraft({ ...draft, leagueId: Number(event.target.value) })} /></label>
              <label className="adm-field"><span>Anno della stagione</span><input type="number" value={draft.season} onChange={(event) => setDraft({ ...draft, season: Number(event.target.value) })} /></label>
            </>
          ) : null}
          {draft.provider === "external-json" ? <label className="adm-field"><span>Indirizzo del file JSON</span><input type="url" value={draft.jsonUrl} onChange={(event) => setDraft({ ...draft, jsonUrl: event.target.value })} /></label> : null}
          {dirty ? (
            <button
              className="sa-btn sa-btn-gold"
              type="button"
              disabled={pending}
              onClick={() => void run(async () => {
                await request("/api/admin/availability", json({ action: "settings", ...draft }));
                await reload();
                return "Fonte salvata.";
              })}
            >
              Salva la fonte
            </button>
          ) : null}
          <label className="adm-field">
            <span>Carica un file CSV o JSON</span>
            <input
              type="file"
              accept=".csv,.json,application/json,text/csv"
              disabled={pending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void upload(file);
              }}
            />
          </label>
          <p className="db-note">CSV: nome, squadra, stato (injured, suspended, doubt…), percentuale, motivo; la prima riga sono i titoli.</p>
        </div>
      </details>
    </section>
  );
}

export function UnavailablePanel({ board, players, reload, onPick }: {
  board: AvailabilityBoard;
  players: ListPlayer[];
  reload: () => Promise<void>;
  onPick: (player: ListPlayer) => void;
}) {
  const { settings } = board;
  const [matching, setMatching] = useState<Unmatched | null>(null);
  const [adding, setAdding] = useState(false);
  const { pending, run } = useSave();
  const byPlayer = new Map(players.map((player) => [player.playerId, player]));
  const nameOf = (playerId: string) => byPlayer.get(playerId)?.name ?? "Calciatore fuori listone";
  const out = outList(board.marks, nameOf);
  const outShown = useShown(out, 30);
  const unmatched = useShown(settings.unmatched, 10);
  const aliases = useShown(settings.aliases, 20);

  function sync() {
    void run(async () => {
      const body = await request<{ reason?: string; written?: number; changed?: number }>("/api/admin/availability", json({ action: "sync" }));
      await reload();
      return body.reason ?? `Aggiornati: ${body.changed ?? 0} cambiamenti.`;
    });
  }

  async function associate(item: Unmatched, player: ListPlayer) {
    if (!window.confirm(`«${item.name}» (${item.club}) è ${player.name} del ${player.club}? L'abbinamento resta anche per le prossime giornate.`)) return;
    const ok = await run(async () => {
      await request("/api/admin/availability", json({ action: "alias", name: item.name, club: item.club, playerId: player.playerId }));
      await reload();
      return `Abbinato: ${item.name} è ${player.name}. Il prossimo aggiornamento lo scrive da solo.`;
    });
    if (ok) setMatching(null);
  }

  return (
    <>
      {!board.ready ? <p className="gd-message" data-tone="bad">Gli indisponibili non si possono usare: manca la tabella nel database.</p> : null}
      <section className="sa-card db-panel" aria-label="Aggiornamento">
        <div className="adm-row">
          <span className="gd-teams">
            <strong>{settings.lastSyncAt ? `Aggiornati ${WHEN.format(new Date(settings.lastSyncAt))}` : "Mai aggiornati"}</strong>
            <small>Fonte: {PROVIDERS[settings.provider]}{settings.lastSyncNote ? ` · ${settings.lastSyncNote}` : ""}</small>
          </span>
        </div>
        {settings.provider !== "manual" ? (
          <button className="sa-btn sa-btn-gold" type="button" disabled={pending} onClick={sync}>Aggiorna adesso</button>
        ) : null}
      </section>

      {settings.unmatched.length > 0 ? (
        <section className="sa-card db-panel" aria-label="Da abbinare">
          <header><h2 className="sa-cap sa-warn">Da abbinare · {settings.unmatched.length}</h2></header>
          <ul className="gd-list">
            {unmatched.shown.map((item) => (
              <li className="adm-row" key={`${item.name}-${item.club}`}>
                <button type="button" className="adm-open" aria-haspopup="dialog" onClick={() => setMatching(item)}>
                  <span className="gd-teams"><strong>{item.name}</strong><small>{item.club}{availabilityState(item.status) ? ` · ${availabilityState(item.status)!.label.toLowerCase()}` : ""}</small></span>
                  <span className="adm-edit">Abbina</span>
                </button>
              </li>
            ))}
          </ul>
          {unmatched.more}
        </section>
      ) : null}

      <section className="sa-card db-panel" aria-label="Stati della giornata">
        <header>
          <h2 className="sa-cap">{board.matchday === null ? "Nessuna giornata aperta" : `Giornata ${board.matchday} · ${out.length}`}</h2>
          {board.matchday !== null ? <button className="adm-add" type="button" onClick={() => setAdding(true)}>+ Segna</button> : null}
        </header>
        {out.length === 0 ? <p className="sa-muted gd-empty">Nessun indisponibile segnato.</p> : (
          <ul className="gd-list">
            {outShown.shown.map((mark) => {
              const player = byPlayer.get(mark.playerId);
              const state = availabilityState(mark.status);
              return (
                <li key={mark.playerId}>
                  <button type="button" className="adl-row adm-short" disabled={!player} aria-haspopup="dialog" onClick={() => player && onPick(player)}>
                    {player ? <RoleChip role={player.roleLabel} /> : null}
                    <span className="gd-teams">
                      <strong>{nameOf(mark.playerId)}</strong>
                      <small>{[player?.club, mark.reason, mark.probability === null ? "" : `${mark.probability}%`, mark.manual ? "a mano" : ""].filter(Boolean).join(" · ")}</small>
                    </span>
                    <span className="adl-pill" data-tone={state?.tone ?? "muted"}>{state?.label ?? mark.status}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {outShown.more}
      </section>

      <Source key={`${settings.provider}-${settings.leagueId}-${settings.season}-${settings.jsonUrl}`} settings={settings} reload={reload} />

      {settings.aliases.length > 0 ? (
        <section className="sa-card db-panel" aria-label="Abbinamenti salvati">
          <details className="adm-fold">
            <summary>Abbinamenti salvati · {settings.aliases.length}</summary>
            <div>
              <dl className="db-facts">
                {aliases.shown.map((alias) => (
                  <div key={`${alias.name}-${alias.club}-${alias.playerId}`}><dt>{alias.name} · {alias.club}</dt><dd>{board.aliasNames[alias.playerId] ?? "calciatore collegato"}</dd></div>
                ))}
              </dl>
              {aliases.more}
            </div>
          </details>
        </section>
      ) : null}

      {matching ? (
        <AdminSheet title={`Chi è «${matching.name}»?`} subtitle={`${matching.club}${matching.reason ? ` · ${matching.reason}` : ""}`} onClose={() => setMatching(null)}>
          <PlayerPicker players={players} initialQuery={matching.name.split(/\s+/)[0] ?? ""} onPick={(player) => void associate(matching, player).catch(() => pushToast("err", "Abbinamento non riuscito."))} />
        </AdminSheet>
      ) : null}
      {adding ? (
        <AdminSheet title="Segna un calciatore" subtitle={`Giornata ${board.matchday}`} onClose={() => setAdding(false)}>
          <PlayerPicker players={players} onPick={(player) => { setAdding(false); onPick(player); }} />
        </AdminSheet>
      ) : null}
    </>
  );
}
