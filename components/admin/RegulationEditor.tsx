"use client";

import { useEffect, useState } from "react";
import { json, request, useSave } from "@/components/admin/save";
import { DownloadRegulation, RegulationView } from "@/components/rules/RegulationView";
import { readableError } from "@/lib/feedback";

type LeagueOption = { id: string; name: string };

type LoadedRegulation = {
  leagueId: string;
  leagueName: string;
  markdown: string;
  officialMarkdown: string;
  stored: boolean;
  schemaReady: boolean;
  updatedAt: string | null;
  canEdit: boolean;
};

export function RegulationEditor({ leagues }: { leagues: LeagueOption[] }) {
  const [leagueId, setLeagueId] = useState(leagues[0]?.id ?? "");
  const [loaded, setLoaded] = useState<{ id: string; data: LoadedRegulation | null; error: string | null }>({ id: "", data: null, error: null });
  const [draft, setDraft] = useState("");
  const [view, setView] = useState<"testo" | "anteprima">("testo");
  const { pending, run } = useSave();

  useEffect(() => {
    if (!leagueId) return;
    let cancelled = false;
    void request<LoadedRegulation>(`/api/leagues/${leagueId}/regulation`)
      .then((data) => {
        if (cancelled) return;
        setLoaded({ id: leagueId, data, error: null });
        setDraft(data.markdown);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setLoaded({ id: leagueId, data: null, error: readableError(cause, "Regolamento non disponibile.") });
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  const data = loaded.id === leagueId ? loaded.data : null;
  const error = loaded.id === leagueId ? loaded.error : null;
  const changed = Boolean(data && draft !== data.markdown);
  const league = leagues.find((item) => item.id === leagueId);

  function choose(id: string) {
    if (changed && !window.confirm("Cambiare lega senza salvare le modifiche?")) return;
    setLeagueId(id);
    setView("testo");
  }

  function save() {
    if (!window.confirm(`Salvare il regolamento di «${league?.name}»? I partecipanti leggono questo testo.`)) return;
    void run(async () => {
      const saved = await request<LoadedRegulation>(`/api/leagues/${leagueId}/regulation`, json({ markdown: draft }, "PUT"));
      setLoaded({ id: leagueId, data: saved, error: null });
      setDraft(saved.markdown);
      return "Regolamento salvato.";
    });
  }

  if (leagues.length === 0) return <p className="sa-muted">Il regolamento si modifica dalle leghe che hai creato.</p>;
  return (
    <div className="db gd adm">
      {leagues.length > 1 ? (
        <label className="gd-select">
          <span>Lega</span>
          <select value={leagueId} onChange={(event) => choose(event.target.value)}>
            {leagues.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      ) : <p className="sa-muted">{league?.name}</p>}
      {error ? <p className="gd-message" data-tone="bad" role="alert">{error}</p> : null}
      {!data && !error ? <div className="sa-skeleton" role="status" aria-label="Caricamento" /> : null}
      {data ? (
        <>
          {data.schemaReady ? null : <p className="gd-message" data-tone="bad">Il salvataggio non è disponibile: manca una modifica al database.</p>}
          <div className="gd-tabs" role="tablist" aria-label="Vista del regolamento">
            <button type="button" role="tab" aria-selected={view === "testo"} onClick={() => setView("testo")}>Testo</button>
            <button type="button" role="tab" aria-selected={view === "anteprima"} onClick={() => setView("anteprima")}>Anteprima</button>
          </div>
          {view === "testo" ? (
            <>
              <textarea className="adm-source" aria-label="Testo del regolamento" value={draft} onChange={(event) => setDraft(event.target.value)} spellCheck />
              <p className="db-note">
                {changed ? "Modifiche non salvate." : data.stored ? "Stai vedendo il testo salvato per questa lega." : "Stai vedendo il testo ufficiale: non è ancora stato modificato."}
              </p>
            </>
          ) : <div className="sa-card db-panel adm-legacy adm-preview-doc"><RegulationView markdown={draft} /></div>}
          <div className="gd-actions">
            <button
              className="sa-btn sa-btn-line"
              type="button"
              disabled={pending || draft === data.officialMarkdown}
              onClick={() => {
                if (window.confirm("Rimettere il testo ufficiale al posto di quello che vedi? Serve poi «Salva».")) setDraft(data.officialMarkdown);
              }}
            >
              Testo ufficiale
            </button>
            <button className="sa-btn sa-btn-gold" type="button" disabled={pending || !changed || !data.schemaReady} onClick={save}>Salva</button>
          </div>
          <div className="sa-card db-panel adm-legacy"><DownloadRegulation leagueId={leagueId} markdown={draft} /></div>
        </>
      ) : null}
    </div>
  );
}
