"use client";

import { useEffect, useState } from "react";
import { AdminSheet } from "@/components/admin/AdminSheet";
import { json, request, useSave } from "@/components/admin/save";
import { TeamBadge } from "@/components/TeamBadge";
import { SERIE_A_CLUBS, type ClubBadgeOverride } from "@/lib/club-colors";
import { readableError } from "@/lib/feedback";
import { pushToast } from "@/lib/toast";

const FILE_LIMIT = 40_000;

const official = (code: string): ClubBadgeOverride | null => {
  const club = SERIE_A_CLUBS.find((item) => item.code === code);
  return club ? { code: club.code, primary: club.colors[0], secondary: club.colors[1], logoUrl: null } : null;
};
const clubName = (code: string) => SERIE_A_CLUBS.find((item) => item.code === code)?.name ?? code;

function BadgeEditor({ row, onSaved, onClose }: { row: ClubBadgeOverride; onSaved: (row: ClubBadgeOverride) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(row);
  const { pending, run } = useSave();
  const dirty = JSON.stringify(draft) !== JSON.stringify(row);

  function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > FILE_LIMIT) {
      pushToast("err", "Il file supera i 40 KB: scegline uno più leggero o incolla un indirizzo.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setDraft((current) => ({ ...current, logoUrl: String(reader.result ?? "") }));
    reader.readAsDataURL(file);
  }

  async function save() {
    const ok = await run(async () => {
      await request("/api/admin/club-badges", json(draft));
      onSaved(draft);
      return `${clubName(row.code)} salvato: si vede al prossimo caricamento.`;
    });
    if (ok) onClose();
  }

  return (
    <AdminSheet title={clubName(row.code)} subtitle="Due colori, oppure un logo piccolo" dirty={dirty} onClose={onClose}>
      <div className="adm-badge-preview">
        <TeamBadge teamName={draft.code} colors={[draft.primary, draft.secondary]} logoUrl={draft.logoUrl} size={64} />
      </div>
      <div className="adm-grid">
        <label className="adm-field"><span>Primo colore</span><input type="color" value={draft.primary} onChange={(event) => setDraft({ ...draft, primary: event.target.value })} /></label>
        <label className="adm-field"><span>Secondo colore</span><input type="color" value={draft.secondary} onChange={(event) => setDraft({ ...draft, secondary: event.target.value })} /></label>
      </div>
      <label className="adm-field"><span>Logo da un file (fino a 40 KB)</span><input type="file" accept="image/png,image/svg+xml,image/webp,image/jpeg" onChange={(event) => onFile(event.target.files?.[0])} /></label>
      <label className="adm-field">
        <span>Oppure un indirizzo https</span>
        <input type="url" placeholder="https://" value={draft.logoUrl && !draft.logoUrl.startsWith("data:") ? draft.logoUrl : ""} onChange={(event) => setDraft({ ...draft, logoUrl: event.target.value || null })} />
      </label>
      <button
        className="sa-btn sa-btn-line"
        type="button"
        onClick={() => {
          const value = official(row.code);
          if (value) setDraft(value);
        }}
      >
        Torna ai colori ufficiali
      </button>
      <button className="sa-btn sa-btn-gold" type="button" disabled={pending || !dirty} onClick={() => void save()}>Salva</button>
    </AdminSheet>
  );
}

export function BadgeDesk() {
  const [rows, setRows] = useState<ClubBadgeOverride[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void request<{ clubs?: ClubBadgeOverride[] }>("/api/admin/club-badges")
      .then((body) => {
        if (!cancelled) setRows(body.clubs ?? SERIE_A_CLUBS.flatMap((club) => official(club.code) ?? []));
      })
      .catch((reason) => {
        if (!cancelled) setError(readableError(reason, "Colori non disponibili."));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const current = rows?.find((row) => row.code === editing) ?? null;
  return (
    <div className="db gd adm">
      {error ? <p className="gd-message" data-tone="bad" role="alert">{error}</p> : null}
      {!rows && !error ? <div className="sa-skeleton" role="status" aria-label="Caricamento" /> : null}
      {rows ? (
        <ul className="adm-clubs">
          {rows.map((row) => (
            <li key={row.code}>
              <button type="button" aria-haspopup="dialog" onClick={() => setEditing(row.code)}>
                <TeamBadge teamName={row.code} colors={[row.primary, row.secondary]} logoUrl={row.logoUrl} size={28} />
                <span>{clubName(row.code)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {current ? (
        <BadgeEditor
          row={current}
          onSaved={(saved) => setRows((list) => list?.map((row) => (row.code === saved.code ? saved : row)) ?? list)}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}
