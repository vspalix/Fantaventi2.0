"use client";

import { useState } from "react";
import { json, request, useSave } from "@/components/admin/save";
import { DEFAULT_BRAND_ACCENT, DEFAULT_ICON_192, DEFAULT_ICON_512, type BrandSettings } from "@/lib/brand";

type Slot = "logo" | "icon192" | "icon512";

const SLOTS: { id: Slot; title: string; hint: string }[] = [
  { id: "logo", title: "Logo", hint: "Intestazione, accesso e locandina" },
  { id: "icon192", title: "Icona piccola", hint: "192×192, app e schermata Home" },
  { id: "icon512", title: "Icona grande", hint: "512×512, app e schermata Home" },
];

const HEX = /^#[0-9a-fA-F]{6}$/;

export function BrandDesk({ initial }: { initial: BrandSettings }) {
  const [brand, setBrand] = useState(initial);
  const [accent, setAccent] = useState(initial.accentColor || DEFAULT_BRAND_ACCENT);
  const { pending, run } = useSave();
  const shown = HEX.test(accent) ? accent : DEFAULT_BRAND_ACCENT;
  const changed = accent.toLowerCase() !== (brand.accentColor || DEFAULT_BRAND_ACCENT).toLowerCase();

  const image: Record<Slot, string> = {
    logo: brand.logoUrl || DEFAULT_ICON_192,
    icon192: brand.icon192Url || DEFAULT_ICON_192,
    icon512: brand.icon512Url || DEFAULT_ICON_512,
  };

  function apply(next: BrandSettings) {
    setBrand(next);
    setAccent(next.accentColor || DEFAULT_BRAND_ACCENT);
  }

  async function save(init: RequestInit, done: string) {
    await run(async () => {
      const body = await request<{ brand?: BrandSettings }>("/api/admin/brand", init);
      if (!body.brand) throw new Error("Salvataggio non riuscito.");
      apply(body.brand);
      return done;
    });
  }

  function upload(slot: Slot, title: string, file: File) {
    if (!window.confirm(`Pubblicare «${file.name}» come ${title.toLowerCase()}? Lo vedono tutti.`)) return;
    const data = new FormData();
    data.set("slot", slot);
    data.set("file", file);
    void save({ method: "POST", body: data }, "Immagine pubblicata.");
  }

  return (
    <div className="db gd adm">
      {!brand.ready ? <p className="gd-message" data-tone="bad">Logo e colore non si possono salvare: manca una modifica al database.</p> : null}
      <section className="sa-card db-panel" aria-label="Immagini">
        <header><h2 className="sa-cap">Immagini</h2></header>
        <ul className="gd-list">
          {SLOTS.map((slot) => (
            <li className="adm-row" key={slot.id}>
              <img className="adm-brand-image" src={image[slot.id]} alt={`${slot.title} attuale`} />
              <span className="gd-teams"><strong>{slot.title}</strong><small>{slot.hint}</small></span>
              <label className="adm-upload">
                Cambia
                <input
                  type="file"
                  accept="image/png,image/svg+xml,image/webp"
                  disabled={pending || !brand.ready}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) upload(slot.id, slot.title, file);
                  }}
                />
              </label>
            </li>
          ))}
        </ul>
        <p className="db-note">PNG, SVG o WebP, fino a 2 MB.</p>
      </section>

      <section className="sa-card db-panel" aria-label="Colore principale">
        <header><h2 className="sa-cap">Colore principale</h2></header>
        <div className="adm-colour">
          <input type="color" aria-label="Scegli il colore" value={shown} onChange={(event) => setAccent(event.target.value)} />
          <label className="adm-field"><span>Codice</span><input value={accent} spellCheck={false} onChange={(event) => setAccent(event.target.value.trim())} /></label>
          <span className="adm-sample" style={{ background: shown }} aria-hidden="true">Aa</span>
        </div>
        <button
          className="sa-btn sa-btn-gold"
          type="button"
          disabled={pending || !brand.ready || !changed || !HEX.test(accent)}
          onClick={() => {
            if (window.confirm("Cambiare il colore principale del sito per tutti?")) void save(json({ accentColor: accent }), "Colore aggiornato.");
          }}
        >
          Salva il colore
        </button>
        <button
          className="sa-btn sa-btn-line"
          type="button"
          disabled={pending || !brand.ready}
          onClick={() => {
            if (window.confirm("Riportare logo, icone e colore a quelli di partenza?")) void save(json({ reset: true }), "Ripristinato.");
          }}
        >
          Torna a quelli di partenza
        </button>
      </section>
    </div>
  );
}
