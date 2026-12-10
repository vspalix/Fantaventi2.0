"use client";

import { useState } from "react";
import { matchingRecipients, toggleGroup, type Recipient, type RecipientList } from "@/lib/admin-messages";

/** «Scelgo io»: si spuntano le persone una per una o un gruppo alla volta. */
export function RecipientPicker({ list, selected, onChange }: {
  list: RecipientList;
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
}) {
  const [search, setSearch] = useState("");
  const shown = matchingRecipients(list.people, search);
  const groups = [
    { id: "push", name: "Con notifiche accese", ids: list.people.filter((person) => person.devices > 0).map((person) => person.id) },
    { id: "survivor", name: "In gioco in Survivor", ids: list.people.filter((person) => person.survivor).map((person) => person.id) },
    { id: "lms", name: "In gioco in Last Man Standing", ids: list.people.filter((person) => person.lms).map((person) => person.id) },
    ...list.leagues.map((league) => ({
      id: league.id,
      name: league.name,
      ids: list.people.filter((person) => person.leagueIds.includes(league.id)).map((person) => person.id),
    })),
  ].filter((group) => group.ids.length > 0);

  const flip = (person: Recipient) => {
    const next = new Set(selected);
    if (!next.delete(person.id)) next.add(person.id);
    onChange(next);
  };

  return (
    <div className="adm-pick">
      <div className="adm-pick-groups" role="group" aria-label="Spunta un gruppo">
        {groups.map((group) => (
          <button
            key={group.id}
            type="button"
            aria-pressed={group.ids.every((id) => selected.has(id))}
            onClick={() => onChange(toggleGroup(selected, group.ids))}
          >
            {group.name} ({group.ids.length})
          </button>
        ))}
        {selected.size > 0 ? <button type="button" onClick={() => onChange(new Set())}>Togli tutti</button> : null}
      </div>
      <label className="adm-field">
        <span>Cerca<small>{selected.size === 1 ? "1 scelta" : `${selected.size} scelte`}</small></span>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} autoComplete="off" placeholder="Nome o email" />
      </label>
      <ul className="adm-pick-list">
        {shown.map((person) => (
          <li key={person.id}>
            <label>
              <input type="checkbox" checked={selected.has(person.id)} onChange={() => flip(person)} />
              <span>
                <strong>{person.name}</strong>
                <small>{person.email}</small>
              </span>
              <em data-on={person.devices > 0}>{person.devices > 0 ? "notifiche sì" : "notifiche no"}</em>
            </label>
          </li>
        ))}
        {shown.length === 0 ? <li className="db-note">Nessun nome corrisponde.</li> : null}
      </ul>
    </div>
  );
}
