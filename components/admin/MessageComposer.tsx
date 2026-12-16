"use client";

import { useEffect, useRef, useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import {
  DEFAULT_MESSAGE_LINK,
  MESSAGE_LINKS,
  messageIssue,
  messageLimits,
  messagePreset,
  reachText,
  resultText,
  selectedAudience,
  type Audience,
  type MessageChannels,
  type RecipientList,
  type SendResult,
} from "@/lib/admin-messages";
import { readableError } from "@/lib/feedback";
import { pushToast } from "@/lib/toast";
import { RecipientPicker } from "./RecipientPicker";

export type MessageSetup = {
  audience: Audience | null;
  leagues: { id: string; name: string }[];
  pushReady: boolean;
  emailReady: boolean;
  /** Il gruppo già spuntato quando si arriva da «chi non ha scelto». */
  preset?: string | null;
};

const CHANNELS: { id: keyof MessageChannels; label: string }[] = [
  { id: "push", label: "Telefono" },
  { id: "inbox", label: "Campanella" },
  { id: "email", label: "Email" },
];

/** Scrivi una volta, scegli a chi e dove: notifica, campanella ed email partono insieme. */
export function MessageComposer({ setup }: { setup: MessageSetup }) {
  const [preset] = useState(() => messagePreset(setup.preset));
  const [scope, setScope] = useState<"all" | "league" | "pick">(preset ? "pick" : "all");
  const [list, setList] = useState<RecipientList | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [leagueId, setLeagueId] = useState(setup.leagues[0]?.id ?? "");
  const [channels, setChannels] = useState<MessageChannels>({ push: setup.pushReady, inbox: true, email: false });
  const [link, setLink] = useState<string>(preset?.link ?? DEFAULT_MESSAGE_LINK);
  const [title, setTitle] = useState(preset?.title ?? "");
  const [message, setMessage] = useState(preset?.message ?? "");
  const [pending, setPending] = useState<"test" | "send" | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [fetched, setFetched] = useState<{ key: string; audience: Audience | null }>({ key: "", audience: setup.audience });
  const flight = useRef(false);

  const target = scope === "league" ? leagueId : "";
  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    void fetch(`/api/admin/messages?leagueId=${encodeURIComponent(target)}`)
      .then(async (response) => (response.ok ? ((await response.json()) as Audience) : null))
      .catch(() => null)
      .then((audience) => {
        if (!cancelled) setFetched({ key: target, audience });
      });
    return () => {
      cancelled = true;
    };
  }, [target]);
  // L'elenco delle persone si legge solo se serve.
  const wantsList = scope === "pick" && !list;
  useEffect(() => {
    if (!wantsList) return;
    let cancelled = false;
    setListFailed(false);
    void fetch("/api/admin/messages?persone=1")
      .then(async (response) => (response.ok ? ((await response.json()) as RecipientList) : null))
      .catch(() => null)
      .then((found) => {
        if (cancelled) return;
        if (found) {
          setList(found);
          if (preset) setSelected(new Set(found.people.filter((person) => person[preset.flag]).map((person) => person.id)));
        } else setListFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [wantsList, preset]);

  const audience = scope === "pick"
    ? list ? selectedAudience(list.people, selected) : null
    : !target ? setup.audience : fetched.key === target ? fetched.audience : null;
  const userIds = scope === "pick" ? [...selected] : null;

  const limits = messageLimits(channels);
  const issue = messageIssue({ title, message, channels, userIds });
  const league = setup.leagues.find((item) => item.id === leagueId);
  const ready = !issue && (scope !== "league" || Boolean(league));
  // Per la prova a sé non serve aver già spuntato qualcuno.
  const testReady = !messageIssue({ title, message, channels }) && (scope !== "league" || Boolean(league));

  async function send(test: boolean) {
    if (flight.current || !(test ? testReady : ready)) return;
    flight.current = true;
    try {
      const names = list?.people.filter((person) => selected.has(person.id)).map((person) => person.name) ?? [];
      const whom = scope === "league" ? `a «${league?.name}»`
        : scope === "pick" ? `a ${names.slice(0, 8).join(", ")}${names.length > 8 ? ` e altri ${names.length - 8}` : ""}`
        : "a tutti";
      const reach = audience ? `\n${reachText(channels, audience)}.` : "";
      if (!test && !window.confirm(`Inviare «${title.trim()}» ${whom}?${reach}\nNon si può annullare.`)) return;
      setPending(test ? "test" : "send");
      setNotice(null);
      const response = await fetch("/api/admin/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, message, channels, link, leagueId: scope === "league" ? leagueId : null, userIds: test ? null : userIds, test, confirm: !test }),
      });
      const body = (await response.json().catch(() => ({}))) as SendResult & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Invio non riuscito.");
      const text = resultText(body, channels, test);
      setNotice({ tone: body.pushFailed ? "bad" : "ok", text });
      pushToast(body.pushFailed ? "err" : "ok", text);
      // Dopo l'invio vero il modulo si svuota: premendo due volte non parte il doppione.
      if (!test) {
        setTitle("");
        setMessage("");
        setSelected(new Set());
      }
    } catch (reason) {
      const text = readableError(reason, "Invio non riuscito.");
      setNotice({ tone: "bad", text });
      pushToast("err", text);
    } finally {
      flight.current = false;
      setPending(null);
    }
  }

  const disabled = (id: keyof MessageChannels) => (id === "push" && !setup.pushReady) || (id === "email" && !setup.emailReady);

  return (
    <section className="sa-card db-panel adm-compose" aria-label="Nuovo messaggio">
      <div className="gd-choice" role="group" aria-label="A chi">
        <button type="button" aria-pressed={scope === "all"} onClick={() => setScope("all")}>A tutti</button>
        <button type="button" aria-pressed={scope === "league"} disabled={setup.leagues.length === 0} onClick={() => setScope("league")}>A una lega</button>
        <button type="button" aria-pressed={scope === "pick"} onClick={() => setScope("pick")}>Scelgo io</button>
      </div>
      {scope === "league" ? (
        <label className="gd-select">
          <span>Lega</span>
          <select value={leagueId} onChange={(event) => setLeagueId(event.target.value)}>
            {setup.leagues.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      ) : null}

      {scope === "pick" ? (
        list
          ? <RecipientPicker list={list} selected={selected} onLink={setLink} onChange={(next) => { setSelected(next); setNotice(null); }} />
          : <p className="db-note" role="status">{listFailed ? "Elenco non disponibile. Ricarica la pagina." : "Carico le persone…"}</p>
      ) : null}

      <div className="adm-channels" role="group" aria-label="Dove arriva">
        {CHANNELS.map((channel) => (
          <button
            key={channel.id}
            type="button"
            aria-pressed={channels[channel.id]}
            disabled={disabled(channel.id)}
            title={disabled(channel.id) ? "Non configurato sul server" : undefined}
            onClick={() => setChannels((current) => ({ ...current, [channel.id]: !current[channel.id] }))}
          >
            {channels[channel.id] ? "✓ " : ""}{channel.label}
          </button>
        ))}
      </div>
      <p className="db-note" aria-live="polite">
        {audience ? reachText(channels, audience) || "Nessun canale scelto" : scope === "pick" ? "" : "Conto i destinatari…"}
      </p>
      {CHANNELS.some((channel) => disabled(channel.id)) ? (
        // Il suggerimento al passaggio del mouse non si vede sul telefono: lo si scrive.
        <p className="db-note">{CHANNELS.filter((channel) => disabled(channel.id)).map((channel) => channel.label).join(" e ")}: non ancora attivo sul sito.</p>
      ) : null}

      {channels.push ? (
        <label className="gd-select">
          <span>Toccando la notifica si apre</span>
          <select value={link} onChange={(event) => setLink(event.target.value)}>
            {MESSAGE_LINKS.map((item) => <option key={item.path} value={item.path}>{item.label}</option>)}
          </select>
        </label>
      ) : null}
      <label className="adm-field">
        <span>Titolo<small data-over={title.length > limits.title}>{title.length}/{limits.title}</small></span>
        <input value={title} onChange={(event) => { setTitle(event.target.value); setNotice(null); }} autoComplete="off" />
      </label>
      <label className="adm-field">
        <span>Messaggio<small data-over={message.length > limits.message}>{message.length}/{limits.message}</small></span>
        <textarea rows={3} value={message} onChange={(event) => { setMessage(event.target.value); setNotice(null); }} />
      </label>

      {notice ? <p className="gd-message" data-tone={notice.tone} role={notice.tone === "bad" ? "alert" : "status"}>{notice.text}</p> : null}
      {issue && (title || message) ? <p className="db-note">{issue}</p> : null}
      <div className="gd-actions">
        <button className="sa-btn sa-btn-line" type="button" disabled={!testReady || pending !== null} aria-busy={pending === "test"} onClick={() => void send(true)}>
          <BusyLabel pending={pending === "test"} idle="Prova a me" busy="Invio…" />
        </button>
        <button className="sa-btn sa-btn-gold" type="button" disabled={!ready || pending !== null} aria-busy={pending === "send"} onClick={() => void send(false)}>
          <BusyLabel pending={pending === "send"} idle="Invia" busy="Invio…" />
        </button>
      </div>
    </section>
  );
}
