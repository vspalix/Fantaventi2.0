"use client";

import { useState } from "react";
import { AdminSheet, Switch } from "@/components/admin/AdminSheet";
import { useShown } from "@/components/ShowMore";
import type { Announcement, AnnouncementKind } from "@/lib/announcements";
import { readableError } from "@/lib/feedback";
import type { HomeSettings } from "@/lib/server/home-promo";
import type { PlatformNews } from "@/lib/server/news";
import type { SponsorItem, SponsorStrip } from "@/lib/server/sponsors";
import { pushToast } from "@/lib/toast";

export type InAppSetup = {
  announcements: Announcement[] | null;
  news: PlatformNews[] | null;
  promo: HomeSettings | null;
  sponsors: SponsorStrip | null;
};

const IMAGE_LIMIT = 120_000;
const KINDS: { id: AnnouncementKind; label: string }[] = [
  { id: "text", label: "Testo" },
  { id: "image", label: "Immagine" },
  { id: "both", label: "Entrambi" },
];

async function request<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Operazione non riuscita.");
  return body;
}

const json = (body: unknown, method = "POST"): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Un salvataggio alla volta, con l'esito sempre detto. */
function useSave() {
  const [pending, setPending] = useState(false);
  async function run(task: () => Promise<string>) {
    if (pending) return false;
    setPending(true);
    try {
      pushToast("ok", await task());
      return true;
    } catch (reason) {
      pushToast("err", readableError(reason, "Operazione non riuscita."));
      return false;
    } finally {
      setPending(false);
    }
  }
  return { pending, run };
}

/** Immagine da un indirizzo https oppure da un file piccolo. */
function ImageField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > IMAGE_LIMIT) {
      pushToast("err", "Il file supera i 120 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result ?? ""));
    reader.readAsDataURL(file);
  }
  return (
    <>
      {value ? <img className="adm-preview" src={value} alt="Anteprima" /> : null}
      <label className="adm-field">
        <span>Scegli un file (fino a 120 KB)</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => onFile(event.target.files?.[0])} />
      </label>
      <label className="adm-field">
        <span>Oppure un indirizzo https</span>
        <input type="url" placeholder="https://" value={value.startsWith("data:") ? "" : value} onChange={(event) => onChange(event.target.value)} />
      </label>
      {value ? <button className="sa-text-btn" type="button" onClick={() => onChange("")}>Togli l&apos;immagine</button> : null}
    </>
  );
}

const headline = (item: Announcement) => item.title || (item.kind === "image" ? "Locandina" : item.body || "Avviso");

function AnnouncementEditor({ item, onSaved, onClose }: { item: Announcement | null; onSaved: () => Promise<void>; onClose: () => void }) {
  const initial = {
    kind: item?.kind ?? ("text" as AnnouncementKind),
    title: item?.title ?? "",
    text: item?.body ?? "",
    imageUrl: item?.imageUrl ?? "",
    ctaLabel: item?.ctaLabel ?? "",
    ctaHref: item?.ctaHref ?? "",
    oncePerUser: item?.oncePerUser ?? true,
    isActive: item?.isActive ?? true,
  };
  const [draft, setDraft] = useState(initial);
  const { pending, run } = useSave();
  const set = (patch: Partial<typeof initial>) => setDraft((current) => ({ ...current, ...patch }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const complete = draft.kind === "text" ? Boolean(draft.title.trim() || draft.text.trim()) : Boolean(draft.imageUrl);

  async function save() {
    if (draft.isActive && !item?.isActive && !window.confirm("Mostrare l'annuncio a tutti all'apertura dell'app?")) return;
    const ok = await run(async () => {
      await request("/api/admin/announcements", json({ ...draft, id: item?.id }));
      await onSaved();
      return draft.isActive ? "Annuncio pubblicato." : "Annuncio salvato, spento.";
    });
    if (ok) onClose();
  }

  return (
    <AdminSheet title={item ? "Modifica annuncio" : "Nuovo annuncio"} subtitle="Compare all'apertura dell'app" dirty={dirty} onClose={onClose}>
      <div className="gd-choice" role="group" aria-label="Tipo di annuncio">
        {KINDS.map((kind) => <button key={kind.id} type="button" aria-pressed={draft.kind === kind.id} onClick={() => set({ kind: kind.id })}>{kind.label}</button>)}
      </div>
      {draft.kind !== "image" ? (
        <>
          <label className="adm-field"><span>Titolo</span><input value={draft.title} maxLength={80} onChange={(event) => set({ title: event.target.value })} /></label>
          <label className="adm-field"><span>Testo</span><textarea rows={3} value={draft.text} maxLength={600} onChange={(event) => set({ text: event.target.value })} /></label>
        </>
      ) : null}
      {draft.kind !== "text" ? <ImageField value={draft.imageUrl} onChange={(imageUrl) => set({ imageUrl })} /> : null}
      {draft.kind === "both" ? (
        <>
          <label className="adm-field"><span>Testo del pulsante</span><input value={draft.ctaLabel} maxLength={40} onChange={(event) => set({ ctaLabel: event.target.value })} /></label>
          <label className="adm-field"><span>Link del pulsante</span><input type="url" placeholder="https://" value={draft.ctaHref} onChange={(event) => set({ ctaHref: event.target.value })} /></label>
        </>
      ) : null}
      <label className="adm-row"><span className="gd-teams"><strong>Una sola volta a persona</strong></span><Switch label="Una sola volta a persona" checked={draft.oncePerUser} onChange={(oncePerUser) => set({ oncePerUser })} /></label>
      <label className="adm-row"><span className="gd-teams"><strong>Acceso</strong></span><Switch label="Annuncio acceso" checked={draft.isActive} onChange={(isActive) => set({ isActive })} /></label>
      <button className="sa-btn sa-btn-gold" type="button" disabled={pending || !complete || !dirty} onClick={() => void save()}>Salva l&apos;annuncio</button>
    </AdminSheet>
  );
}

function Announcements({ initial }: { initial: Announcement[] }) {
  const [rows, setRows] = useState(initial);
  const [editing, setEditing] = useState<Announcement | "new" | null>(null);
  const { pending, run } = useSave();
  const list = useShown(rows, 5);
  const reload = async () => setRows((await request<{ announcements: Announcement[] }>("/api/admin/announcements")).announcements);

  async function toggle(row: Announcement, isActive: boolean) {
    if (isActive && !window.confirm(`Mostrare «${headline(row)}» a tutti all'apertura dell'app?`)) return;
    const flip = (value: boolean) => setRows((current) => current.map((item) => (item.id === row.id ? { ...item, isActive: value } : item)));
    flip(isActive);
    const ok = await run(async () => {
      await request("/api/admin/announcements", json({ toggle: true, id: row.id, isActive }));
      return isActive ? "Annuncio acceso." : "Annuncio spento.";
    });
    if (!ok) flip(!isActive);
  }

  const active = rows.filter((row) => row.isActive).length;
  return (
    <section className="sa-card db-panel" aria-label="Annunci">
      <header>
        <h2 className="sa-cap">Annunci</h2>
        <span className="sa-muted db-sub">{active === 0 ? "nessuno acceso" : `${active} ${active === 1 ? "acceso" : "accesi"}`}</span>
        <button className="adm-add" type="button" onClick={() => setEditing("new")}>+ Nuovo</button>
      </header>
      {rows.length === 0 ? <p className="sa-muted gd-empty">Nessun annuncio.</p> : (
        <ul className="gd-list">
          {list.shown.map((row) => (
            <li className="adm-row" key={row.id}>
              <button type="button" className="adm-open" aria-haspopup="dialog" onClick={() => setEditing(row)}>
                <span className="gd-teams"><strong>{headline(row)}</strong><small>{row.oncePerUser ? "Una volta a persona" : "A ogni apertura"}</small></span>
              </button>
              <Switch label={`Annuncio ${headline(row)}`} checked={row.isActive} disabled={pending} onChange={(isActive) => void toggle(row, isActive)} />
            </li>
          ))}
        </ul>
      )}
      {list.more}
      {editing ? <AnnouncementEditor item={editing === "new" ? null : editing} onSaved={reload} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}

function NewsEditor({ item, onSaved, onClose }: { item: PlatformNews | null; onSaved: () => Promise<void>; onClose: () => void }) {
  const initial = {
    title: item?.title ?? "",
    body: item?.body ?? "",
    linkUrl: item?.linkUrl ?? "",
    linkLabel: item?.linkLabel ?? "",
    pinned: item?.pinned ?? false,
    published: item?.published ?? true,
  };
  const [draft, setDraft] = useState(initial);
  const { pending, run } = useSave();
  const set = (patch: Partial<typeof initial>) => setDraft((current) => ({ ...current, ...patch }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const complete = draft.title.trim().length >= 2 && draft.body.trim().length >= 2;

  async function save() {
    if (draft.published && !item?.published && !window.confirm("Pubblicare la news nella home di tutti?")) return;
    const ok = await run(async () => {
      await request("/api/admin/news", json({ ...draft, id: item?.id }));
      await onSaved();
      return draft.published ? "News pubblicata." : "Bozza salvata.";
    });
    if (ok) onClose();
  }

  async function remove() {
    if (!item || !window.confirm(`Eliminare «${item.title}»? Non si può recuperare.`)) return;
    const ok = await run(async () => {
      await request("/api/admin/news", json({ id: item.id }, "DELETE"));
      await onSaved();
      return "News eliminata.";
    });
    if (ok) onClose();
  }

  return (
    <AdminSheet title={item ? "Modifica news" : "Nuova news"} subtitle="Compare in home" dirty={dirty} onClose={onClose}>
      <label className="adm-field"><span>Titolo</span><input value={draft.title} maxLength={80} onChange={(event) => set({ title: event.target.value })} /></label>
      <label className="adm-field"><span>Testo</span><textarea rows={4} value={draft.body} maxLength={400} onChange={(event) => set({ body: event.target.value })} /></label>
      <label className="adm-field"><span>Link (facoltativo)</span><input type="url" placeholder="https://" value={draft.linkUrl} onChange={(event) => set({ linkUrl: event.target.value })} /></label>
      {draft.linkUrl ? <label className="adm-field"><span>Scritta del link</span><input value={draft.linkLabel} maxLength={40} placeholder="Apri" onChange={(event) => set({ linkLabel: event.target.value })} /></label> : null}
      <label className="adm-row"><span className="gd-teams"><strong>In evidenza</strong></span><Switch label="In evidenza" checked={draft.pinned} onChange={(pinned) => set({ pinned })} /></label>
      <label className="adm-row"><span className="gd-teams"><strong>Pubblicata</strong></span><Switch label="News pubblicata" checked={draft.published} onChange={(published) => set({ published })} /></label>
      <button className="sa-btn sa-btn-gold" type="button" disabled={pending || !complete || !dirty} onClick={() => void save()}>Salva la news</button>
      {item ? <button className="sa-btn sa-btn-danger" type="button" disabled={pending} onClick={() => void remove()}>Elimina</button> : null}
    </AdminSheet>
  );
}

function News({ initial }: { initial: PlatformNews[] }) {
  const [rows, setRows] = useState(initial);
  const [editing, setEditing] = useState<PlatformNews | "new" | null>(null);
  const { pending, run } = useSave();
  const list = useShown(rows, 5);
  const reload = async () => setRows((await request<{ news: PlatformNews[] }>("/api/admin/news")).news);

  async function toggle(row: PlatformNews, published: boolean) {
    if (published && !window.confirm(`Pubblicare «${row.title}» nella home di tutti?`)) return;
    const flip = (value: boolean) => setRows((current) => current.map((item) => (item.id === row.id ? { ...item, published: value } : item)));
    flip(published);
    const ok = await run(async () => {
      await request("/api/admin/news", json({ id: row.id, title: row.title, body: row.body, linkUrl: row.linkUrl ?? "", linkLabel: row.linkLabel ?? "", pinned: row.pinned, published }));
      return published ? "News pubblicata." : "News nascosta.";
    });
    if (!ok) flip(!published);
  }

  const online = rows.filter((row) => row.published).length;
  return (
    <section className="sa-card db-panel" aria-label="News">
      <header>
        <h2 className="sa-cap">News</h2>
        <span className="sa-muted db-sub">{online} in home</span>
        <button className="adm-add" type="button" onClick={() => setEditing("new")}>+ Nuova</button>
      </header>
      {rows.length === 0 ? <p className="sa-muted gd-empty">Nessuna news.</p> : (
        <ul className="gd-list">
          {list.shown.map((row) => (
            <li className="adm-row" key={row.id}>
              <button type="button" className="adm-open" aria-haspopup="dialog" onClick={() => setEditing(row)}>
                <span className="gd-teams"><strong>{row.title}</strong><small>{row.published ? "In home" : "Bozza"}{row.pinned ? " · in evidenza" : ""}</small></span>
              </button>
              <Switch label={`News ${row.title}`} checked={row.published} disabled={pending} onChange={(published) => void toggle(row, published)} />
            </li>
          ))}
        </ul>
      )}
      {list.more}
      {editing ? <NewsEditor item={editing === "new" ? null : editing} onSaved={reload} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}

type PromoDraft = { imageUrl: string; href: string; label: string; probabiliHref: string };

const promoDraft = (promo: HomeSettings): PromoDraft => ({
  imageUrl: promo.banner?.imageUrl ?? "",
  href: promo.banner?.href ?? "",
  label: promo.banner?.label ?? "",
  probabiliHref: promo.probabiliHref,
});

function Banner({ initial }: { initial: HomeSettings }) {
  const [saved, setSaved] = useState(() => promoDraft(initial));
  const [draft, setDraft] = useState(saved);
  const [open, setOpen] = useState(false);
  const { pending, run } = useSave();
  const set = (patch: Partial<PromoDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  async function save() {
    const ok = await run(async () => {
      await request("/api/admin/promo", json(draft));
      setSaved(draft);
      return "Salvato: in home al prossimo caricamento.";
    });
    if (ok) setOpen(false);
  }

  return (
    <section className="sa-card db-panel" aria-label="Banner e link della home">
      <header>
        <h2 className="sa-cap">Banner</h2>
        <span className="sa-muted db-sub">{saved.imageUrl ? "in home" : "nessuno"}</span>
        <button className="adm-add" type="button" onClick={() => { setDraft(saved); setOpen(true); }}>Modifica</button>
      </header>
      {saved.imageUrl ? <img className="adm-preview" src={saved.imageUrl} alt={saved.label || "Banner in home"} /> : <p className="sa-muted gd-empty">Nessuna immagine nella dashboard.</p>}
      {open ? (
        <AdminSheet title="Banner" subtitle="Immagine a metà della dashboard" dirty={dirty} onClose={() => setOpen(false)}>
          <ImageField value={draft.imageUrl} onChange={(imageUrl) => set({ imageUrl })} />
          <label className="adm-field"><span>Link del banner</span><input type="url" placeholder="https://" value={draft.href} onChange={(event) => set({ href: event.target.value })} /></label>
          <label className="adm-field"><span>Etichetta</span><input value={draft.label} maxLength={40} onChange={(event) => set({ label: event.target.value })} /></label>
          <label className="adm-field"><span>Link delle probabili formazioni (tasto in home)</span><input type="url" value={draft.probabiliHref} onChange={(event) => set({ probabiliHref: event.target.value })} /></label>
          <button className="sa-btn sa-btn-gold" type="button" disabled={pending || !dirty} onClick={() => void save()}>Salva</button>
        </AdminSheet>
      ) : null}
    </section>
  );
}

function Sponsors({ initial }: { initial: SponsorStrip }) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [open, setOpen] = useState(false);
  const { pending, run } = useSave();
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const update = (id: string, patch: Partial<SponsorItem>) => setDraft((current) => ({ ...current, items: current.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) }));
  // Un logo senza nome non verrebbe salvato: meglio dirlo prima.
  const unnamed = draft.items.some((item) => !item.label.trim());

  async function upload(id: string, file: File) {
    await run(async () => {
      const form = new FormData();
      form.set("file", file);
      const body = await request<{ imageUrl?: string }>("/api/admin/sponsors", { method: "POST", body: form });
      if (!body.imageUrl) throw new Error("Caricamento non riuscito.");
      update(id, { imageUrl: body.imageUrl });
      return "Logo caricato: premi Salva per pubblicarlo.";
    });
  }

  async function save() {
    const ok = await run(async () => {
      const body = await request<{ sponsors: SponsorStrip }>("/api/admin/sponsors", json(draft));
      setSaved(body.sponsors);
      return "Sponsor aggiornati.";
    });
    if (ok) setOpen(false);
  }

  return (
    <section className="sa-card db-panel" aria-label="Sponsor">
      <header>
        <h2 className="sa-cap">Sponsor</h2>
        <span className="sa-muted db-sub">{saved.items.length === 0 ? "nessuno" : `${saved.items.length} in striscia`}</span>
        <button className="adm-add" type="button" onClick={() => { setDraft(saved); setOpen(true); }}>Modifica</button>
      </header>
      {saved.items.length === 0 ? <p className="sa-muted gd-empty">La striscia dei loghi è vuota.</p> : (
        <ul className="adm-logos">
          {saved.items.map((item) => <li key={item.id}>{item.imageUrl ? <img src={item.imageUrl} alt={item.label} /> : <span>{item.label}</span>}</li>)}
        </ul>
      )}
      {open ? (
        <AdminSheet title="Sponsor" subtitle="Striscia di loghi che scorre in home" dirty={dirty} onClose={() => setOpen(false)}>
          <div className="adm-hours">
            <button type="button" aria-label="Giro più veloce" disabled={draft.scrollSeconds <= 4} onClick={() => setDraft({ ...draft, scrollSeconds: Math.max(4, draft.scrollSeconds - 1) })}>−</button>
            <span><b>{draft.scrollSeconds}</b> secondi per un giro</span>
            <button type="button" aria-label="Giro più lento" disabled={draft.scrollSeconds >= 90} onClick={() => setDraft({ ...draft, scrollSeconds: Math.min(90, draft.scrollSeconds + 1) })}>+</button>
          </div>
          {draft.items.map((item, position) => (
            <fieldset className="adm-sponsor" key={item.id}>
              <legend>Sponsor {position + 1}</legend>
              <label className="adm-field"><span>Nome</span><input value={item.label} maxLength={48} onChange={(event) => update(item.id, { label: event.target.value })} /></label>
              <label className="adm-field"><span>Link</span><input type="url" placeholder="https://" value={item.href} onChange={(event) => update(item.id, { href: event.target.value })} /></label>
              {item.imageUrl ? <img className="adm-logo" src={item.imageUrl} alt="" /> : null}
              <label className="adm-field"><span>Logo PNG o JPEG</span><input type="file" accept="image/png,image/jpeg" disabled={pending} onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(item.id, file); }} /></label>
              <button className="sa-text-btn" type="button" onClick={() => setDraft({ ...draft, items: draft.items.filter((row) => row.id !== item.id) })}>Togli questo sponsor</button>
            </fieldset>
          ))}
          <button className="sa-btn sa-btn-line" type="button" onClick={() => setDraft({ ...draft, items: [...draft.items, { id: crypto.randomUUID(), label: "", imageUrl: "", href: "" }] })}>Aggiungi uno sponsor</button>
          {unnamed ? <p className="db-note">Dai un nome a ogni sponsor.</p> : null}
          <button className="sa-btn sa-btn-gold" type="button" disabled={pending || !dirty || unnamed} onClick={() => void save()}>Salva</button>
        </AdminSheet>
      ) : null}
    </section>
  );
}

const Missing = ({ name }: { name: string }) => <p className="gd-message" data-tone="bad">{name}: non disponibile adesso. Ricarica tra poco.</p>;

/** Tutto quello che chi apre l'app vede senza che gli arrivi una notifica. */
export function InAppPanel({ setup }: { setup: InAppSetup }) {
  return (
    <>
      {setup.announcements ? <Announcements initial={setup.announcements} /> : <Missing name="Annunci" />}
      {setup.news ? <News initial={setup.news} /> : <Missing name="News" />}
      {setup.promo ? <Banner initial={setup.promo} /> : <Missing name="Banner" />}
      {setup.sponsors ? <Sponsors initial={setup.sponsors} /> : <Missing name="Sponsor" />}
    </>
  );
}
