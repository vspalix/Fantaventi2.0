"use client";

import { useEffect, useRef, useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import {
  messageIssue,
  messageLimits,
  reachText,
  resultText,
  type Audience,
  type MessageChannels,
  type SendResult,
} from "@/lib/admin-messages";
import { readableError } from "@/lib/feedback";
import { pushToast } from "@/lib/toast";

export type MessageSetup = {
  audience: Audience | null;
  leagues: { id: string; name: string }[];
  pushReady: boolean;
  emailReady: boolean;
};

const CHANNELS: { id: keyof MessageChannels; label: string }[] = [
  { id: "push", label: "Telefono" },
  { id: "inbox", label: "Campanella" },
  { id: "email", label: "Email" },
];

/** Scrivi una volta, scegli a chi e dove: notifica, campanella ed email partono insieme. */
export function MessageComposer({ setup }: { setup: MessageSetup }) {
  const [scope, setScope] = useState<"all" | "league">("all");
  const [leagueId, setLeagueId] = useState(setup.leagues[0]?.id ?? "");
  const [channels, setChannels] = useState<MessageChannels>({ push: setup.pushReady, inbox: true, email: false });
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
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
  const audience = !target ? setup.audience : fetched.key === target ? fetched.audience : null;

  const limits = messageLimits(channels);
  const issue = messageIssue({ title, message, channels });
  const league = setup.leagues.find((item) => item.id === leagueId);
  const ready = !issue && (scope === "all" || Boolean(league));

  async function send(test: boolean) {
    if (flight.current || !ready) return;
    flight.current = true;
    try {
      const whom = scope === "league" ? `a «${league?.name}»` : "a tutti";
      const reach = audience ? `\n${reachText(channels, audience)}.` : "";
      if (!test && !window.confirm(`Inviare «${title.trim()}» ${whom}?${reach}\nNon si può annullare.`)) return;
      setPending(test ? "test" : "send");
      setNotice(null);
      const response = await fetch("/api/admin/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, message, channels, leagueId: scope === "league" ? leagueId : null, test, confirm: !test }),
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
      </div>
      {scope === "league" ? (
        <label className="gd-select">
          <span>Lega</span>
          <select value={leagueId} onChange={(event) => setLeagueId(event.target.value)}>
            {setup.leagues.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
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
        {audience ? reachText(channels, audience) || "Nessun canale scelto" : "Conto i destinatari…"}
      </p>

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
        <button className="sa-btn sa-btn-line" type="button" disabled={!ready || pending !== null} aria-busy={pending === "test"} onClick={() => void send(true)}>
          <BusyLabel pending={pending === "test"} idle="Prova a me" busy="Invio…" />
        </button>
        <button className="sa-btn sa-btn-gold" type="button" disabled={!ready || pending !== null} aria-busy={pending === "send"} onClick={() => void send(false)}>
          <BusyLabel pending={pending === "send"} idle="Invia" busy="Invio…" />
        </button>
      </div>
    </section>
  );
}
