// Avvisi di giornata: chi li riceve e quando. Nessun database, nessun invio.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { alertWindowOpen, startNoticeDue, startNoticeGroups, survivorInGame, survivorMissing, survivorPending, survivorReminderText } from "@/lib/server/matchday-notices";
import type { Snapshot } from "@/lib/survivor/engine";

export function runMatchdayNoticeChecks() {
  const cases: { name: string; pass: boolean; detail: string }[] = [];
  const same = (name: string, got: unknown, want: unknown) => {
    const detail = `atteso ${JSON.stringify(want)}, avuto ${JSON.stringify(got)}`;
    cases.push({ name, pass: JSON.stringify(got) === JSON.stringify(want), detail });
  };
  const at = (iso: string) => new Date(iso).getTime();
  const kickoff = at("2026-12-04T20:45:00+01:00");

  same("Inizio: non prima della chiusura", startNoticeDue(kickoff, kickoff - 60_000), false);
  same("Inizio: alla chiusura", startNoticeDue(kickoff, kickoff + 5 * 60_000), true);
  same("Inizio: non dopo tre ore", startNoticeDue(kickoff, kickoff + 4 * 3_600_000), false);
  same("Inizio: solo il giorno della prova", startNoticeDue(at("2026-12-12T15:00:00+01:00"), at("2026-12-12T15:05:00+01:00")), false);

  const groups = startNoticeGroups(14, ["anna", "bruno", "bruno"], ["bruno", "carla"]);
  same("Inizio: una sola notifica a testa", groups.map((group) => group.userIds), [["anna"], ["carla"], ["bruno"]]);
  same("Inizio: ognuno apre il suo gioco", groups.map((group) => group.payload.url), ["/leghe", "/survivor", "/giochi"]);

  const player = (id: string) => ({ id, userId: id === "finto" ? null : id, name: id, email: null, inviteCode: id, enteredAt: 0 });
  const route = (id: string, extra: Partial<Snapshot["paths"][number]> = {}) => ({ id: `p-${id}`, playerId: id, slot: 1, status: "alive" as const, eliminatedTurn: null, paid: true, excluded: false, removed: false, unclaimed: false, ...extra });
  const snapshot: Snapshot = {
    tournament: { id: "t", seasonId: "s", name: "Torneo", startMatchday: 14, status: "open", prizeText: "", isTest: false, result: null },
    clubs: [],
    turns: [{ id: "t1", number: 1, matchday: 14, deadlineAt: kickoff, lockedAt: null, settledAt: null, matches: [{ id: "m", homeClubId: "a", awayClubId: "b", homeGoals: null, awayGoals: null, finished: false, held: false, kickoffAt: kickoff }] }],
    players: ["anna", "bruno", "carla", "dario", "finto"].map(player),
    paths: [route("anna"), route("bruno"), route("carla", { status: "out", eliminatedTurn: 0 }), route("dario", { excluded: true }), route("finto")],
    picks: [{ id: "x", pathId: "p-bruno", turnId: "t1", clubId: "a", cycle: 0, outcome: "pending" }],
    rebuys: [],
  };
  const soon = kickoff - 2 * 3_600_000;
  same("Survivor: in gioco senza finti, usciti ed esclusi", survivorInGame(snapshot), ["anna", "bruno"]);
  same("Survivor: solo chi non ha scelto", survivorPending(snapshot, soon)?.userIds, ["anna"]);
  same("Survivor: non troppo presto", survivorPending(snapshot, kickoff - 6 * 3_600_000), null);
  same("Survivor: non a turno chiuso", survivorPending(snapshot, kickoff + 1), null);
  same("Survivor: non nei tornei di prova", survivorPending({ ...snapshot, tournament: { ...snapshot.tournament, isTest: true } }, soon), null);
  same("Survivor: chi manca senza guardare l'orario", survivorMissing(snapshot, kickoff - 6 * 3_600_000)?.userIds, ["anna"]);
  same("Survivor: anticipo cambiato dall'admin", survivorPending(snapshot, kickoff - 4 * 3_600_000, 300)?.userIds, ["anna"]);
  same("Survivor: con anticipo corto non è ancora ora", survivorPending(snapshot, soon, 60), null);
  same("Survivor: ultima chiamata a 30 minuti", alertWindowOpen(kickoff - 29 * 60_000, kickoff, 30), true);
  same("Survivor: niente avviso a 3 minuti dalla chiusura", alertWindowOpen(kickoff - 3 * 60_000, kickoff, 30), false);
  same("Survivor: niente ultima chiamata a 2 ore", alertWindowOpen(soon, kickoff, 30), false);
  same("Survivor: testi con {closing} e {game}", survivorReminderText(kickoff, soon, "premier", { title: "{game}!", body: "Chiude {closing}", lastTitle: "x", lastBody: "y" }).title, "Last Man Standing!");
  same("Survivor: ultima chiamata apre il gioco giusto", survivorReminderText(kickoff, soon, "premier", null, true).url, "/last-man-standing");

  const failures = cases.filter((item) => !item.pass).map((item) => `${item.name}: ${item.detail}`);
  return { total: cases.length, passed: cases.length - failures.length, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = runMatchdayNoticeChecks();
  console.log(`Avvisi di giornata: ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  if (result.failures.length > 0) process.exit(1);
}
