"use client";

import { useState, type FormEvent } from "react";
import qrcode from "qrcode-generator";
import { requestErrorText } from "@/lib/request-error";
import { SITE_URL } from "@/lib/social";
import { pushToast } from "@/lib/toast";
import { COMPETITIONS } from "@/lib/survivor/competition";
import { venueHref } from "@/lib/survivor/venue";
import type { AdminVenue, VenueAdminView } from "@/lib/server/survivor/venues";

/** L'immagine da stampare: nome del locale, QR e codice. Sempre nero su bianco, per leggersi bene. */
function poster(venue: AdminVenue) {
  const qr = qrcode(0, "M");
  qr.addData(`${SITE_URL}${venueHref(venue.code)}`);
  qr.make();
  const width = 1200;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = 1500;
  const draw = canvas.getContext("2d")!;
  draw.fillStyle = "#fff";
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.fillStyle = "#000";
  draw.textAlign = "center";
  draw.font = "bold 72px sans-serif";
  draw.fillText("Inquadra e gioca", width / 2, 130, width - 120);
  draw.font = "48px sans-serif";
  draw.fillText(venue.name, width / 2, 210, width - 120);
  const modules = qr.getModuleCount();
  // Quadretti a pixel interi e bordo bianco largo: la fotocamera lo aggancia meglio.
  const cell = Math.floor(960 / modules);
  const left = Math.round((width - cell * modules) / 2);
  for (let row = 0; row < modules; row += 1) {
    for (let column = 0; column < modules; column += 1) {
      if (qr.isDark(row, column)) draw.fillRect(left + column * cell, 300 + row * cell, cell, cell);
    }
  }
  draw.font = "40px sans-serif";
  draw.fillText(`Codice invito: ${venue.code}`, width / 2, 1400, width - 120);
  return canvas.toDataURL("image/png");
}

export function VenueDesk({ initial }: { initial: VenueAdminView }) {
  const [view, setView] = useState(initial);
  const [name, setName] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/locali", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json() as VenueAdminView & { error?: string };
      if (!response.ok) throw new Error(data.error || "Operazione non riuscita.");
      setView(data);
      return true;
    } catch (error) {
      pushToast("err", requestErrorText(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await send({ action: "create", name })) setName("");
  }

  function toggle(venue: AdminVenue) {
    const next = open === venue.id ? null : venue.id;
    setOpen(next);
    setImage(next ? poster(venue) : null);
  }

  async function copy(venue: AdminVenue) {
    const url = `${SITE_URL}${venueHref(venue.code)}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast("ok", "Link copiato");
    } catch {
      window.prompt("Copia il link", url);
    }
  }

  return (
    <>
      <h2 className="sa-cap">Locali col QR</h2>
      <form className="sa-card amb-card" onSubmit={(event) => void add(event)}>
        <label>
          Nome del locale
          <input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="Bar Sport" maxLength={60} required />
        </label>
        <button type="submit" className="sa-btn sa-btn-gold" disabled={busy}>Aggiungi un locale</button>
      </form>
      {view.venues.map((venue) => {
        const total = venue.tournaments.reduce((sum, item) => sum + item.people.length, 0);
        return (
          <section key={venue.id} className="sa-card amb-card" aria-label={venue.name}>
            <div className="amb-row">
              <button type="button" className="amb-name" aria-expanded={open === venue.id} onClick={() => toggle(venue)}>
                <strong>{venue.name}</strong>
                {venue.active ? null : <small>Spento</small>}
              </button>
              <button type="button" className="amb-count" aria-expanded={open === venue.id} aria-label={`${total} persone portate da ${venue.name}`} onClick={() => toggle(venue)}>
                {total} <span aria-hidden="true">{open === venue.id ? "▾" : "▸"}</span>
              </button>
            </div>
            {open === venue.id ? (
              <>
                {venue.active && image ? (
                  <>
                    <img className="amb-qr" src={image} alt={`QR di ${venue.name}`} />
                    <div className="amb-actions">
                      <a className="sa-btn sa-btn-gold" href={image} download={`qr-${venue.code.toLowerCase()}.png`}>Scarica il QR</a>
                      <button type="button" className="sa-btn sa-btn-line" onClick={() => void copy(venue)}>Copia il link</button>
                    </div>
                  </>
                ) : null}
                {venue.tournaments.length === 0 ? <p className="sa-muted">Non ha ancora portato nessuno.</p> : venue.tournaments.map((item) => (
                  <div key={item.id} className="amb-card">
                    <div className="amb-row">
                      <div className="amb-name">
                        <strong>{item.people.length === 1 ? "1 persona" : `${item.people.length} persone`}</strong>
                        <small>{COMPETITIONS[item.competition].name} · {item.name}{item.isTest ? " (prova)" : ""}</small>
                      </div>
                      <button type="button" className="amb-flag amb-end" data-paid={item.paid} aria-pressed={item.paid} disabled={busy} onClick={() => void send({ action: "paid", id: venue.id, tournamentId: item.id, paid: !item.paid })}>
                        {item.paid ? "Pagato" : "Da pagare"}
                      </button>
                    </div>
                    <ul className="amb-people">
                      {item.people.map((person, index) => (
                        <li key={index} data-paid={person.paid}>
                          <span>{person.name}</span>
                          <em>{person.paid ? "Ha pagato" : "Non ha pagato"}</em>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <button
                  type="button"
                  className="sa-btn sa-btn-line"
                  disabled={busy}
                  onClick={() => { if (!venue.active || window.confirm(`Spegnere il QR di ${venue.name}? Chi lo inquadra non risulterà più portato dal locale.`)) void send({ action: "active", id: venue.id, active: !venue.active }); }}
                >
                  {venue.active ? "Spegni il QR" : "Riaccendi il QR"}
                </button>
              </>
            ) : null}
          </section>
        );
      })}
    </>
  );
}
