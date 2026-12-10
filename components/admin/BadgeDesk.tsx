"use client";

import { useEffect, useState } from "react";
import { AdminSheet } from "@/components/admin/AdminSheet";
import { json, request, useSave } from "@/components/admin/save";
import { TeamBadge } from "@/components/TeamBadge";
import { ADMIN_BADGES, type ClubBadgeOverride } from "@/lib/club-colors";
import { clubOfFile } from "@/lib/club-logo-files";
import { readableError } from "@/lib/feedback";
import { pushToast } from "@/lib/toast";

const FILE_LIMIT = 40_000;
/** Lato massimo di uno stemma caricato: basta per lo schermo più fitto e pesa pochi KB. */
const LOGO_SIDE = 128;

const asDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result ?? ""));
  reader.onerror = () => reject(new Error("File non leggibile."));
  reader.readAsDataURL(file);
});

/** Un SVG leggero resta com'è; le altre immagini si rimpiccioliscono da sole. */
async function logoData(file: File): Promise<string> {
  if (file.type === "image/svg+xml" && file.size <= FILE_LIMIT) return asDataUrl(file);
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const width = image.naturalWidth || LOGO_SIDE;
    const height = image.naturalHeight || LOGO_SIDE;
    const scale = Math.min(1, LOGO_SIDE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } catch {
    throw new Error(`«${file.name}» non è un'immagine che il telefono sa aprire.`);
  } finally {
    URL.revokeObjectURL(address);
  }
}

const official = (code: string): ClubBadgeOverride | null => {
  const club = ADMIN_BADGES.find((item) => item.code === code);
  return club ? { code: club.code, primary: club.colors[0], secondary: club.colors[1], logoUrl: null } : null;
};
const clubName = (code: string) => ADMIN_BADGES.find((item) => item.code === code)?.name ?? code;

function BadgeEditor({ row, onSaved, onClose }: { row: ClubBadgeOverride; onSaved: (row: ClubBadgeOverride) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(row);
  const { pending, run } = useSave();
  const dirty = JSON.stringify(draft) !== JSON.stringify(row);

  function onFile(file: File | undefined) {
    if (!file) return;
    void logoData(file)
      .then((logoUrl) => setDraft((current) => ({ ...current, logoUrl })))
      .catch((reason) => pushToast("err", (reason as Error).message));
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
      <label className="adm-field"><span>Logo da un file</span><input type="file" accept="image/png,image/svg+xml,image/webp,image/jpeg" onChange={(event) => onFile(event.target.files?.[0])} /></label>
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
        if (!cancelled) setRows(body.clubs ?? ADMIN_BADGES.flatMap((club) => official(club.code) ?? []));
      })
      .catch((reason) => {
        if (!cancelled) setError(readableError(reason, "Colori non disponibili."));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [uploading, setUploading] = useState(false);

  async function onFiles(files: File[]) {
    if (!rows || files.length === 0) return;
    const known = files.flatMap((file) => {
      const row = rows.find((item) => item.code === clubOfFile(file.name));
      return row ? [{ file, row }] : [];
    });
    const skipped = files.filter((file) => !known.some((item) => item.file === file)).map((file) => file.name);
    const list = known.map((item) => clubName(item.row.code)).join(", ");
    if (known.length === 0) return pushToast("err", "Nessun file riconosciuto: chiamali come le squadre, per esempio «liverpool.png».");
    if (!window.confirm(`Caricare ${known.length} stemmi (${list})?${skipped.length > 0 ? ` Non riconosciuti: ${skipped.join(", ")}.` : ""}`)) return;
    setUploading(true);
    let done = 0;
    try {
      for (const { file, row } of known) {
        const next = { ...row, logoUrl: await logoData(file) };
        await request("/api/admin/club-badges", json(next));
        setRows((current) => current?.map((item) => (item.code === next.code ? next : item)) ?? current);
        done += 1;
      }
      pushToast("ok", `${done} stemmi caricati: si vedono entro pochi minuti.`);
    } catch (reason) {
      pushToast("err", `Caricati ${done} su ${known.length}. ${readableError(reason, "Riprova.")}`);
    } finally {
      setUploading(false);
    }
  }

  const current = rows?.find((row) => row.code === editing) ?? null;
  return (
    <div className="db gd adm">
      {error ? <p className="gd-message" data-tone="bad" role="alert">{error}</p> : null}
      {!rows && !error ? <div className="sa-skeleton" role="status" aria-label="Caricamento" /> : null}
      {rows ? (
        <label className="adm-field">
          <span>{uploading ? "Carico gli stemmi…" : "Carica più stemmi insieme: ogni file con il nome della squadra"}</span>
          <input type="file" multiple disabled={uploading} accept="image/png,image/svg+xml,image/webp,image/jpeg" onChange={(event) => { void onFiles([...(event.target.files ?? [])]); event.target.value = ""; }} />
        </label>
      ) : null}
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
