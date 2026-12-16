"use client";

import { useRef, useState } from "react";
import { BusyLabel } from "@/components/BusyLabel";
import { useShown } from "@/components/ShowMore";
import { romeDay, TEST_EMAIL_SUFFIX } from "@/lib/admin-dashboard";
import { daysSince, queryUsers, type UserQuery } from "@/lib/user-query";
import { adminRecoveryLink } from "@/lib/password-recovery";
import type { PlatformUserRow } from "@/lib/server/platform-users";

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Richiesta non riuscita.");
  return body;
}

function accessText(user: PlatformUserRow, today: string) {
  const ago = daysSince(user.lastAccess, today);
  if (ago === null) return "Mai entrato";
  return ago <= 0 ? "Ultimo accesso oggi" : ago === 1 ? "Ultimo accesso ieri" : `Ultimo accesso ${ago} giorni fa`;
}

function isTest(user: PlatformUserRow) {
  return user.email.toLowerCase().endsWith(TEST_EMAIL_SUFFIX);
}

export function UserDesk({ initial, currentUserId }: { initial: PlatformUserRow[]; currentUserId: string }) {
  const [users, setUsers] = useState(initial);
  const [error, setError] = useState<{ userId: string; text: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [testsOpen, setTestsOpen] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const flight = useRef(false);
  const [reset, setReset] = useState<{ userId: string; link: string; copied: boolean } | null>(null);
  const roleMissing = users.length > 0 && users.every((user) => user.platformRole === "unknown");
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const [query, setQuery] = useState<UserQuery>("all");
  const [days, setDays] = useState("10");
  const today = romeDay(Date.now());
  // I più recenti per primi.
  const byNewest = [...users].sort((left, right) => (right.createdAt ?? "").localeCompare(left.createdAt ?? ""));
  const found = needle
    ? byNewest.filter((user) => [user.firstName, user.lastName, user.displayName, user.email, user.phone, ...user.teamNames].join(" ").toLowerCase().includes(needle))
    : byNewest;
  const realCount = users.filter((user) => !isTest(user)).length;
  const tests = found.filter(isTest);
  const wantedDays = Math.max(1, Math.floor(Number(days)) || 1);
  const listed = queryUsers(found.filter((user) => !isTest(user)), query, wantedDays, today);
  const { shown, more } = useShown(listed, 50, "altri");
  const shownTests = useShown(tests, 50, "altri");
  // Chi cerca un utente di test lo vede senza aprire l'elenco a mano.
  const showTests = testsOpen || (needle !== "" && tests.length > 0);

  async function reload() {
    const body = await readJson<{ users: PlatformUserRow[] }>(await fetch("/api/admin/users"));
    setUsers(body.users);
  }

  async function resetPassword(user: PlatformUserRow) {
    if (flight.current) return;
    flight.current = true;
    setPendingId(user.id);
    setError(null);
    setReset(null);
    try {
      const body = await readJson<{ tokenHash: string }>(await fetch(`/api/admin/users/${user.id}`, { method: "POST" }));
      setReset({
        userId: user.id,
        link: adminRecoveryLink(window.location.origin, body.tokenHash),
        copied: false,
      });
      await reload();
    } catch (reason) {
      setError({ userId: user.id, text: reason instanceof Error ? reason.message : "Reset non riuscito." });
    } finally {
      flight.current = false;
      setPendingId(null);
    }
  }

  async function copyLink() {
    if (!reset) return;
    try {
      await navigator.clipboard.writeText(reset.link);
      setReset({ ...reset, copied: true });
    } catch {
      setError({ userId: reset.userId, text: "Copia non riuscita: tieni premuto sul link e copialo a mano." });
    }
  }

  async function setRole(user: PlatformUserRow, platformRole: "member" | "super_admin") {
    if (flight.current || user.id === currentUserId) return;
    flight.current = true;
    const label = user.email || user.displayName || user.id;
    const confirmed = window.confirm(
      platformRole === "super_admin"
        ? `Rendere ${label} super admin? Avrà laboratorio, voti, registro e le stesse azioni tue.`
        : `Togliere il super admin a ${label}? Resta un giocatore normale.`,
    );
    if (!confirmed) {
      flight.current = false;
      return;
    }
    setPendingId(user.id);
    setError(null);
    try {
      await readJson(await fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platformRole }),
      }));
      await reload();
    } catch (reason) {
      setError({ userId: user.id, text: reason instanceof Error ? reason.message : "Cambio ruolo non riuscito." });
    } finally {
      flight.current = false;
      setPendingId(null);
    }
  }

  async function remove(user: PlatformUserRow) {
    if (flight.current) return;
    flight.current = true;
    const label = user.email || user.displayName || user.id;
    if (!window.confirm(`Eliminare l'account di ${label}? Rosa e iscrizioni di questa persona vengono cancellate.`)) {
      flight.current = false;
      return;
    }
    setPendingId(user.id);
    setError(null);
    try {
      await readJson(await fetch(`/api/admin/users/${user.id}`, { method: "DELETE" }));
      await reload();
    } catch (reason) {
      setError({ userId: user.id, text: reason instanceof Error ? reason.message : "Eliminazione non riuscita." });
    } finally {
      flight.current = false;
      setPendingId(null);
    }
  }

  function row(user: PlatformUserRow) {
    const open = openId === user.id;
    const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.displayName || "Senza nome";
    // Chi è trovato per nome utente o squadra deve vedere perché.
    const matches = needle
      ? [
        user.displayName.toLowerCase().includes(needle) ? `Nome utente: ${user.displayName}` : "",
        ...user.teamNames.filter((team) => team.toLowerCase().includes(needle)).map((team) => `Squadra: ${team}`),
      ].filter(Boolean).join(" · ")
      : "";
    return (
      <li key={user.id} data-open={open}>
        <button className="user-head" type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : user.id)}>
          <span className="user-name">
            <strong>{name}</strong>
            {user.platformRole === "super_admin" ? <span className="user-tag">super admin</span> : null}
          </span>
          <span className="user-mail">{user.email || "—"}</span>
          {user.createdAt ? <span className="user-mail">Iscritto il {new Date(user.createdAt).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" })}</span> : null}
          <span className="user-mail">{accessText(user, today)}{user.visitDays > 0 ? ` · ${user.visitDays} ${user.visitDays === 1 ? "giorno" : "giorni"} su 30` : ""}</span>
          {matches ? <span className="user-mail">{matches}</span> : null}
        </button>
        {open ? (
          <div className="user-panel">
            <p className="small muted">Nome utente: {user.displayName || "—"}</p>
            <p className="small muted">{user.teamNames.length > 1 ? "Squadre" : "Squadra"}: {user.teamNames.join(", ") || "—"}</p>
            <p className="small muted">Telefono: {user.phone || "—"}</p>
            {user.mustResetPassword ? <p className="small muted">Nuova password al prossimo accesso.</p> : null}
            <div className="user-actions">
              <button className="ghost" type="button" disabled={pendingId !== null} aria-busy={pendingId === user.id} onClick={() => void resetPassword(user)}>
                <BusyLabel pending={pendingId === user.id} idle="Reimposta password" busy="Attendi..." />
              </button>
              {user.id !== currentUserId && user.platformRole !== "unknown" ? (
                <button
                  className="ghost"
                  type="button"
                  disabled={pendingId !== null}
                  aria-busy={pendingId === user.id}
                  onClick={() => void setRole(user, user.platformRole === "super_admin" ? "member" : "super_admin")}
                >
                  <BusyLabel
                    pending={pendingId === user.id}
                    idle={user.platformRole === "super_admin" ? "Togli super admin" : "Rendi super admin"}
                    busy="Attendi..."
                  />
                </button>
              ) : null}
              {user.id !== currentUserId ? (
                <button className="danger" type="button" disabled={pendingId !== null} aria-busy={pendingId === user.id} onClick={() => void remove(user)}>
                  <BusyLabel pending={pendingId === user.id} idle="Elimina" busy="Attendi..." />
                </button>
              ) : null}
            </div>
            {error?.userId === user.id ? <p className="banner">{error.text}</p> : null}
            {reset?.userId === user.id ? (
              <div className="user-link" role="status">
                <p className="small muted">Mandalo solo a questa persona: apre la pagina per scegliere la nuova password. Vale una volta sola e scade.</p>
                <input readOnly aria-label="Link per la nuova password" value={reset.link} onFocus={(event) => event.target.select()} />
                <button className="primary" type="button" onClick={() => void copyLink()}>{reset.copied ? "Link copiato" : "Copia il link"}</button>
              </div>
            ) : null}
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div className="stack">
      {roleMissing ? <p className="banner">Per nominare un super admin esegui platform_access.sql nell&apos;editor SQL.</p> : null}
      {users.length > 8 ? (
        <input type="search" aria-label="Cerca un utente" placeholder="Nome utente, squadra o email" value={search} onChange={(event) => setSearch(event.target.value)} />
      ) : null}
      <div className="sv-chips" role="group" aria-label="Filtra gli utenti">
        {([["all", "Tutti"], ["inactive", "Non entrano da…"], ["frequent", "I più assidui"]] as const).map(([id, text]) => (
          <button key={id} type="button" className="chip" aria-pressed={query === id} data-active={query === id} onClick={() => setQuery(id)}>{text}</button>
        ))}
      </div>
      {query === "inactive" ? (
        <div className="sv-chips" role="group" aria-label="Da quanto">
          {[["10", "10 giorni"], ["30", "30 giorni"], ["180", "6 mesi"]].map(([value, text]) => (
            <button key={value} type="button" className="chip" data-active={days === value} onClick={() => setDays(value)}>{text}</button>
          ))}
          <label className="user-days">
            <input inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value.replace(/\D/g, ""))} aria-label="Numero di giorni" />
            giorni
          </label>
        </div>
      ) : null}
      <p className="small muted user-count">{query === "all" ? (realCount === 1 ? "1 utente" : `${realCount} utenti`) : `${listed.length} su ${realCount}`}. Tocca un nome per le azioni.</p>
      {shown.length > 0 ? (
        <ul className="user-list">{shown.map(row)}</ul>
      ) : (
        <p className="muted">{needle ? "Nessun utente vero con questo nome." : query === "all" ? "Nessun utente registrato." : "Nessuno corrisponde."}</p>
      )}
      {more}
      {users.length > realCount ? (
        <div className="user-tests">
          <button className="ghost user-tests-toggle" type="button" aria-expanded={showTests} disabled={needle !== "" && tests.length > 0} onClick={() => setTestsOpen(!testsOpen)}>
            <span>Utenti di test ({needle ? tests.length : users.length - realCount})</span>
            <span aria-hidden="true">{showTests ? "▲" : "▼"}</span>
          </button>
          {showTests ? (
            <>
              <ul className="user-list">{shownTests.shown.map(row)}</ul>
              {shownTests.more}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
