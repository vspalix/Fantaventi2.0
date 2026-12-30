// Regole di Survivor e scelta del gioco all'ingresso. Dati inventati, niente database.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gameLanding } from "../lib/game-choice";
import { cleanBank, cleanPayLink, cleanTelegramLink, comingSoon, DEFAULT_HIDDEN, gameOfPath, landingGames, safeGamePath, LIST_VERSION, parseHidden, telegramToShow, visibleGames } from "../lib/games";
import { requestErrorText } from "../lib/request-error";
import { untilText } from "../lib/survivor/when";
import { cleanLinkCode, friendCookie, friendHref } from "../lib/survivor/invite";
import { boardView, matchViews, pathHistory } from "../lib/survivor/board";
import { playersOf } from "../lib/survivor/players";
import { autoClub, missingPicks, settlement, withAutoPicks, type Snapshot, type Turn } from "../lib/survivor/engine";
import { parseSkyScores, skyTurns, withSkyScores } from "../lib/survivor/sky";
import { finishedScores, readScores } from "../lib/server/provisional-votes";
import {
  beforeStart,
  clubChoices,
  isReferralSlot,
  movedKickoffs,
  nextPaidSlot,
  nextReferralSlot,
  pickOutcome,
  pickProblem,
  rebuyProblem,
  referralUnlocks,
  survivesTurn,
  tournamentVerdict,
  turnDeadline,
  type StandingPath,
  type SurvivorMatch,
} from "../lib/survivor/rules";

type Case = { name: string; pass: boolean; detail: string };

const CLUBS = Array.from({ length: 20 }, (_, index) => `c${index + 1}`);

function match(home: string, away: string, score: [number, number] | null, held = false): SurvivorMatch {
  return {
    homeClubId: home,
    awayClubId: away,
    homeGoals: score?.[0] ?? null,
    awayGoals: score?.[1] ?? null,
    finished: score !== null,
    held,
  };
}

function path_(id: string, userId: string, extra: Partial<StandingPath> = {}): StandingPath {
  return { pathId: id, userId, alive: true, excluded: false, eliminatedTurn: null, canRebuy: false, ...extra };
}

const out = (id: string, userId: string, turn: number, canRebuy = false) =>
  path_(id, userId, { alive: false, eliminatedTurn: turn, canRebuy });

export function runSurvivorChecks() {
  const cases: Case[] = [];
  const same = (name: string, got: unknown, want: unknown) => cases.push({
    name,
    pass: JSON.stringify(got) === JSON.stringify(want),
    detail: JSON.stringify(got),
  });

  same("Chiusura: prima partita, senza le rinviate", turnDeadline([
    { kickoffAt: 100, held: true }, { kickoffAt: 300, held: false }, { kickoffAt: 200, held: false },
  ]), 200);
  same("Chiusura: nessuna partita", turnDeadline([]), null);

  same("Senza rete (iPhone): messaggio in italiano", requestErrorText(new TypeError("Load failed")), "Connessione assente. Riprova.");
  same("Risposta illeggibile: niente testo tecnico", requestErrorText(new SyntaxError("Unexpected token <")), "Qualcosa non ha funzionato. Riprova.");
  same("Il messaggio del server resta", requestErrorText(new Error("Le scelte di questo turno sono chiuse.")), "Le scelte di questo turno sono chiuse.");

  const day = 86_400_000;
  same("Partita spostata di settimane: trovata", movedKickoffs([0, day, day, 2 * day, 30 * day]), [false, false, false, false, true]);
  same("Turno normale su quattro giorni: niente spostate", movedKickoffs([0, day, 2 * day, 3 * day]), [false, false, false, false]);
  same("Anticipo di settimane: trovato", movedKickoffs([0, 20 * day, 21 * day, 21 * day]), [true, false, false, false]);

  {
    const turnMatches = [
      { id: "m1", ...match("c1", "c2", null, true), kickoffAt: 100 },
      { id: "m2", ...match("c3", "c4", [1, 0]), kickoffAt: 100 },
    ];
    const snapshotWith = (heldSeen: string[]): Snapshot => {
      const turn: Turn = { id: "t1", number: 1, matchday: 1, deadlineAt: 100, lockedAt: null, settledAt: null, matches: turnMatches, heldSeen };
      return {
        tournament: { id: "x", seasonId: "s", name: "T", startMatchday: 1, status: "open", prizeText: "", isTest: false, result: null },
        clubs: ["c1", "c2", "c3", "c4"].map((id) => ({ id, code: id, name: id, short: id })),
        turns: [turn],
        players: [],
        paths: [{ id: "p", playerId: "u", slot: 1, status: "alive", eliminatedTurn: null, paid: true, excluded: false, removed: false, unclaimed: false }],
        picks: [{ id: "k", pathId: "p", turnId: "t1", clubId: "c1", cycle: 0, outcome: "pending" }],
        rebuys: [],
      };
    };
    const early = snapshotWith(["c1", "c2"]);
    const late = snapshotWith([]);
    same("Rinviata prima della chiusura: serve la scelta d'ufficio", missingPicks(early, early.turns[0]).map((row) => row.clubId), ["c3"]);
    same("Rinviata prima della chiusura: a video la scelta è sostituita", withAutoPicks(early, 200).picks.map((pick) => pick.clubId), ["c3"]);
    same("Rinviata prima della chiusura: non si passa gratis", settlement(early, early.turns[0], 200)?.eliminated, ["p"]);
    same("Rinviata dopo la chiusura: la scelta resta", missingPicks(late, late.turns[0]), []);
    same("Rinviata dopo la chiusura: si passa", settlement(late, late.turns[0], 200), { outcomes: [{ pickId: "k", outcome: "postponed" }], eliminated: [] });

    // Ultima partita finita ma ancora senza dato ufficiale: il risultato letto subito basta per chiudere la giornata.
    const provisional = (score: [number, number] | null): Snapshot => {
      const base = snapshotWith([]);
      const matches = [{ id: "m3", homeClubId: "c1", awayClubId: "c2", homeGoals: null, awayGoals: null, finished: false, held: false, kickoffAt: 100, live: score }];
      return { ...base, turns: [{ ...base.turns[0], matches }] };
    };
    same("Risultato letto a fine partita: la giornata si chiude", settlement(provisional([2, 0]), provisional([2, 0]).turns[0], 200), { outcomes: [{ pickId: "k", outcome: "won" }], eliminated: [] });
    same("Risultato letto a fine partita: chi perde cade", settlement(provisional([0, 1]), provisional([0, 1]).turns[0], 200)?.eliminated, ["p"]);
    same("Nessun risultato: si aspetta", settlement(provisional(null), provisional(null).turns[0], 200), null);
  }

  same("Squadre usate: non tornano", clubChoices(CLUBS, ["c1", "c2"]).available.length, 18);
  same("Dopo 20 squadre si ricomincia", clubChoices(CLUBS, CLUBS), { cycle: 1, available: CLUBS });
  same("Secondo giro: vale solo ciò che è usato nel giro", clubChoices(CLUBS, [...CLUBS, "c5"]).available.includes("c1"), true);

  const matches = [match("c1", "c2", null), match("c3", "c4", null, true)];
  const base = { pathAlive: true, excluded: false, now: 10, deadline: 20, allClubIds: CLUBS, used: [] as string[], matches };
  same("Scelta valida", pickProblem({ ...base, clubId: "c1" }), null);
  same("Scelta alla chiusura: rifiutata", pickProblem({ ...base, clubId: "c1", now: 20 }) !== null, true);
  same("Squadra già usata: rifiutata", pickProblem({ ...base, clubId: "c1", used: ["c1"] }) !== null, true);
  same("Partita già rinviata: rifiutata", pickProblem({ ...base, clubId: "c3" }) !== null, true);
  same("Squadra che non gioca: rifiutata", pickProblem({ ...base, clubId: "c9" }) !== null, true);
  same("Percorso eliminato: rifiutato", pickProblem({ ...base, clubId: "c1", pathAlive: false }) !== null, true);
  same("Percorso escluso: rifiutato", pickProblem({ ...base, clubId: "c1", excluded: true }) !== null, true);

  same("Vittoria in casa", pickOutcome("c1", [match("c1", "c2", [2, 1])]), "won");
  same("Vittoria fuori", pickOutcome("c2", [match("c1", "c2", [0, 1])]), "won");
  same("Il pareggio non basta", pickOutcome("c1", [match("c1", "c2", [1, 1])]), "lost");
  same("Partita non finita", pickOutcome("c1", [match("c1", "c2", null)]), "pending");
  same("Rinviata dopo la scelta: si passa", survivesTurn(pickOutcome("c1", [match("c1", "c2", null, true)])), true);
  same("Nessuna squadra libera: eliminato", survivesTurn(null), false);

  const rebuy = { pathAlive: false, excluded: false, pastRebuys: [] as number[], nextDeadline: 100, now: 10 };
  for (const turn of [1, 2, 3, 4]) {
    same(`Rebuy al turno ${turn}: libero anche dopo altri`, rebuyProblem({ ...rebuy, eliminatedTurn: turn, pastRebuys: [1, 2, 3].filter((past) => past < turn) }), null);
  }
  same("Turno 5 dopo quattro rebuy: ancora liberi", rebuyProblem({ ...rebuy, eliminatedTurn: 5, pastRebuys: [1, 2, 3, 4] }), null);
  same("Turno 6, primo rebuy dopo i liberi: si può", rebuyProblem({ ...rebuy, eliminatedTurn: 6, pastRebuys: [1, 2, 3, 4, 5] }), null);
  same("Turno 7, primo rebuy dopo i liberi: si può", rebuyProblem({ ...rebuy, eliminatedTurn: 7 }), null);
  same("Secondo rebuy tra 6 e 7: no", rebuyProblem({ ...rebuy, eliminatedTurn: 7, pastRebuys: [6] }) !== null, true);
  same("Turno 8: mai più", rebuyProblem({ ...rebuy, eliminatedTurn: 8 }) !== null, true);
  same("Rebuy dopo la chiusura successiva: no", rebuyProblem({ ...rebuy, eliminatedTurn: 2, now: 100 }) !== null, true);
  same("Rebuy di un percorso vivo: no", rebuyProblem({ ...rebuy, eliminatedTurn: null, pathAlive: true }) !== null, true);
  same("Rebuy di un percorso escluso: no", rebuyProblem({ ...rebuy, eliminatedTurn: 2, excluded: true }) !== null, true);

  same("Primo percorso a pagamento", nextPaidSlot([]), 1);
  same("Secondo percorso a pagamento, con un regalo già presente", nextPaidSlot([1, 4]), 2);
  same("Terzo percorso a pagamento", nextPaidSlot([1, 2, 4]), 3);
  same("Nessun quarto percorso a pagamento", nextPaidSlot([1, 2, 3]), null);
  same("Primo posto regalo: il 4", nextReferralSlot([1, 2, 3]), 4);
  same("Secondo posto regalo: il 5", nextReferralSlot([1, 4]), 5);
  same("Mai più di due regali", nextReferralSlot([1, 4, 5]), null);
  same("Solo 4 e 5 sono regali", [1, 2, 3, 4, 5, 6].map(isReferralSlot), [false, false, false, true, true, false]);
  same("Prima dell'inizio", beforeStart(10, 20), true);
  same("A torneo iniziato", beforeStart(20, 20), false);

  const invite = { inviterUserId: "a", inviteeUserId: "b", inviteeEnteredAt: 10 as number | null, firstDeadline: 20, inviterSlots: [1] };
  same("Referral: l'amico entra prima dell'inizio", referralUnlocks(invite), true);
  same("Referral: registrato ma non entrato", referralUnlocks({ ...invite, inviteeEnteredAt: null }), false);
  same("Referral: entrato a torneo iniziato", referralUnlocks({ ...invite, inviteeEnteredAt: 20 }), false);
  same("Referral: un regalo già avuto, il secondo si sblocca", referralUnlocks({ ...invite, inviterSlots: [1, 4] }), true);
  same("Referral: i due regali già avuti", referralUnlocks({ ...invite, inviterSlots: [1, 4, 5] }), false);
  same("Referral: nessuno invita se stesso", referralUnlocks({ ...invite, inviteeUserId: "a" }), false);
  same("Link d'invito: il codice viaggia con l'indirizzo", friendHref("serie-a", "MARIOROSSI-1"), "/survivor/invito/MARIOROSSI-1");
  same("Link d'invito: Last Man ha il suo", friendHref("premier", "MARIOROSSI-1"), "/last-man-standing/invito/MARIOROSSI-1");
  same("Link d'invito: codice ripulito", cleanLinkCode(" mariorossi-1 "), "MARIOROSSI-1");
  same("Link d'invito: codice strano ignorato", cleanLinkCode("a;b=c"), null);
  same("Link d'invito: un cookie per gioco", friendCookie("serie-a") === friendCookie("premier"), false);

  same("Due giocatori vivi: si continua", tournamentVerdict([path_("1", "a"), path_("2", "b")], false), { state: "running" });
  same("Un solo vivo ma c'è chi può rientrare: si aspetta", tournamentVerdict([path_("1", "a"), out("2", "b", 2, true)], false), { state: "waiting_rebuys" });
  same("Un solo vivo: vince", tournamentVerdict([path_("1", "a"), out("2", "b", 8)], false), { state: "winner", pathIds: ["1"] });
  same("Vivi solo i percorsi di una persona: vince", tournamentVerdict([path_("1", "a"), path_("2", "a"), out("3", "b", 9)], false), { state: "winner", pathIds: ["1", "2"] });
  same("Tutti caduti insieme: si divide solo tra gli ultimi", tournamentVerdict([out("1", "a", 9), out("2", "b", 9), out("3", "c", 4)], false), { state: "split", pathIds: ["1", "2"] });
  same("Tutti caduti ma si può rientrare: si aspetta", tournamentVerdict([out("1", "a", 3, true), out("2", "b", 3, true)], false), { state: "waiting_rebuys" });
  same("L'escluso non conta", tournamentVerdict([path_("1", "a"), path_("2", "b", { excluded: true })], false), { state: "winner", pathIds: ["1"] });
  same("Finiti i turni con due vivi: decide l'admin", tournamentVerdict([path_("1", "a"), path_("2", "b")], true), { state: "out_of_turns", pathIds: ["1", "2"] });

  const listed = [{ id: "m1", home: "inter", away: "milan" }, { id: "m2", home: "roma", away: "como" }];
  const page = [
    { homeSlug: "inter", awaySlug: "milan", homeGoals: 2, awayGoals: 0, status: 4 },
    { homeSlug: "roma", awaySlug: "como", homeGoals: 1, awayGoals: 0, status: 2 },
  ];
  same("Gol provvisori: solo a partita finita", finishedScores(listed, page, 4), { m1: [2, 0] });
  same("Gol provvisori salvati e riletti", readScores(JSON.stringify({ votes: [], scores: { m1: [2, 0], m2: [1] } })), { m1: [2, 0] });
  same("Lettura vecchia senza gol", [readScores(JSON.stringify({ votes: [] })), readScores("non è json")], [{}, {}]);

  const close = Date.UTC(2026, 11, 11, 19, 44);
  same("Si cambia fino a: oggi", untilText(close, Date.UTC(2026, 11, 11, 8)), "alle 20:44 di oggi");
  same("Si cambia fino a: domani, contando i giorni italiani", untilText(close, Date.UTC(2026, 11, 9, 23, 30)), "alle 20:44 di domani");
  same("Si cambia fino a: il nome del giorno", untilText(close, Date.UTC(2026, 11, 7, 8)), "alle 20:44 di venerdì");
  same("Si cambia fino a: oltre sei giorni c'è la data", untilText(close, Date.UTC(2026, 11, 1, 8)), "alle 20:44 di venerdì 11 dicembre");

  same("Prima volta: si sceglie", gameLanding(undefined), "chooser");
  same("Scelto Survivor: si resta lì", gameLanding("survivor"), "survivor");
  same("Scelto FantaVenti: si resta lì", gameLanding("fantaventi"), "fantaventi");
  same(
    "Dopo l'iscrizione si torna solo alla prima pagina di un gioco",
    ["/survivor", "/last-man-standing", "/", "//sito.it", "/survivor/regolamento", "https://x.it/survivor"].map(safeGamePath),
    ["/survivor", "/last-man-standing", null, null, null, null],
  );
  same("Le pagine delle leghe sono di FantaVenti", [gameOfPath("/leghe/abc"), gameOfPath("/survivor"), gameOfPath("/account")], ["fantaventi", "survivor", null]);
  same("Valore sconosciuto: si risceglie", gameLanding("altro"), "chooser");
  same("Un solo gioco visibile: ci si va senza scegliere", gameLanding(undefined, ["survivor"]), "survivor");
  same("Il cookie su un gioco nascosto si ignora", gameLanding("fantaventi", ["survivor"]), "survivor");
  same("Due giochi visibili e cookie valido", gameLanding("fantaventi", ["fantaventi", "survivor"]), "fantaventi");

  same("Utente: FantaVenti nascosto, vede gli altri", visibleGames(["fantaventi"], false), ["survivor", "lms", "player-survivor"]);
  same("Super admin: vede tutto anche se nascosto", visibleGames(["fantaventi"], true), ["fantaventi", "survivor", "lms", "player-survivor"]);
  same("Niente nascosto: quattro giochi", visibleGames([], false), ["fantaventi", "survivor", "lms", "player-survivor"]);
  same("Tutti nascosti: l'utente non vede nulla", visibleGames(["fantaventi", "survivor", "lms", "player-survivor"], false), []);
  same("Tutti nascosti: il super admin vede tutto", visibleGames(["fantaventi", "survivor"], true), ["fantaventi", "survivor", "lms", "player-survivor"]);
  same("Pagina iniziale: nulla nascosto, quattro card", landingGames([]), ["fantaventi", "survivor", "lms", "player-survivor"]);
  same("Pagina iniziale: Last Man Standing nascosto, resta il resto", landingGames(["lms"]), ["fantaventi", "survivor", "player-survivor"]);
  same("Pagina iniziale: Survivor nascosto, resta il resto", landingGames(["survivor"]), ["fantaventi", "lms", "player-survivor"]);
  same("Pagina iniziale: tutti nascosti, nessuna card", landingGames(["fantaventi", "survivor", "lms", "player-survivor"]), []);
  same("Pagina iniziale: FantaVenti nascosto toglie solo la sua card", landingGames(["fantaventi"]), ["survivor", "lms", "player-survivor"]);
  same("Pagina iniziale: Player Survivor spento di partenza non compare", landingGames(DEFAULT_HIDDEN), ["fantaventi", "survivor", "lms"]);
  same("Pagina iniziale: Player Survivor acceso compare", landingGames(parseHidden([LIST_VERSION])), ["fantaventi", "survivor", "lms", "player-survivor"]);
  same("Con Last Man Standing «Coming soon» si va dritti a Survivor", gameLanding("lms", ["survivor", "lms"]), "survivor");
  same("Last Man Standing lo apre solo il super admin", [comingSoon("lms"), comingSoon("lms", true), comingSoon("survivor")], [true, false, false]);
  same("Nessun gioco visibile: si va alla scelta", gameLanding("survivor", []), "chooser");
  same("Valori salvati strani si ignorano", parseHidden(["fantaventi", "x", 3, LIST_VERSION]), ["fantaventi"]);
  same("Valore non lista: restano nascosti i giochi che nascono nascosti", parseHidden("fantaventi"), ["player-survivor"]);
  same("Mai salvato niente: Player Survivor nasce nascosto", parseHidden(undefined), ["player-survivor"]);
  same("Elenco vecchio (senza versione): Player Survivor resta nascosto", parseHidden(["lms"]), ["lms", "player-survivor"]);
  same("Elenco vecchio vuoto: Player Survivor resta nascosto", parseHidden([]), ["player-survivor"]);
  same("Elenco nuovo vuoto: Player Survivor aperto", parseHidden([LIST_VERSION]), []);
  same("Elenco nuovo: vale solo quello che dice", parseHidden(["fantaventi", LIST_VERSION]), ["fantaventi"]);
  same("Utente: Player Survivor nascosto di partenza", visibleGames(parseHidden(undefined), false), ["fantaventi", "survivor", "lms"]);
  same("Super admin: vede Player Survivor anche se nascosto", visibleGames(parseHidden(undefined), true), ["fantaventi", "survivor", "lms", "player-survivor"]);
  same("Player Survivor aperto: lo vedono tutti", visibleGames(parseHidden([LIST_VERSION]), false), ["fantaventi", "survivor", "lms", "player-survivor"]);
  same("Pagine di Player Survivor", ["/player-survivor", "/player-survivor/faq"].map(gameOfPath), ["player-survivor", "player-survivor"]);
  same("Pagine di FantaVenti", ["/leghe", "/leghe/1/classifica", "/rosa", "/calendario", "/albo", "/join"].map(gameOfPath), Array(6).fill("fantaventi"));
  same("Pagine di Survivor", [gameOfPath("/survivor"), gameOfPath("/survivor/invito/ABC")], ["survivor", "survivor"]);
  same("Pagine comuni, admin e «/leghetta» non sono di un gioco", ["/", "/account", "/accesso", "/admin/survivor", "/giochi", "/leghetta"].map(gameOfPath), Array(6).fill(null));
  same("Link di pagamento valido", cleanPayLink("  https://www.paypal.me/Esempio "), "https://www.paypal.me/Esempio");
  same("Link non valido o non sicuro", [cleanPayLink("http://paypal.me/x"), cleanPayLink("javascript:alert(1)"), cleanPayLink("paypal.me/x"), cleanPayLink("https://a b.it"), cleanPayLink(""), cleanPayLink(7)], ["", "", "", "", "", ""]);
  same("Coordinate: righe pulite", cleanBank("  Mario Rossi \r\n\n IT60 X054 2811 1010 0000 0123 456  \n"), "Mario Rossi\nIT60 X054 2811 1010 0000 0123 456");
  same("Coordinate non testo", cleanBank(null), "");
  same("Gruppo Telegram: link valido, anche senza https", [cleanTelegramLink(" https://t.me/+AbC123 "), cleanTelegramLink("t.me/fantaventi")], ["https://t.me/+AbC123", "https://t.me/fantaventi"]);
  same("Gruppo Telegram: dopo il tocco non si vede, con un gruppo nuovo sì", [telegramToShow("https://t.me/a", { telegram_group_joined: "https://t.me/a" }), telegramToShow("https://t.me/b", { telegram_group_joined: "https://t.me/a" }), telegramToShow("https://t.me/a", undefined)], ["", "https://t.me/b", "https://t.me/a"]);
  same("Gruppo Telegram: altri indirizzi rifiutati", ["https://example.com/gruppo", "https://t.me", "http://t.me/x", "https://t.me.example.com/x", "", null].map(cleanTelegramLink), Array(6).fill(""));

  // Diretta da Sky: solo per le schermate.
  const side = (name: string, goal: number) => ({ name, goal });
  const skyPage = `<html><script type="application/json" data-props="true">${JSON.stringify({ competitionMatchList: [{ round: 14, matchDayList: [{ matchList: [
    { status: "FullTime", home: side("Inter", 0), away: side("Milan", 2) },
    { status: "SecondHalf", home: side("Roma", 1), away: side("Como", 0) },
    { status: "HalfTime", home: side("Lazio", 1), away: side("Lecce", 1) },
    { status: "PreMatch", home: side("Pisa", 0), away: side("Bari", 0) },
    { status: "Postponed", home: side("Genoa", 0), away: side("Parma", 0) },
  ] }] }] })}</script></html>`;
  const scores = parseSkyScores(skyPage);
  same("Sky: finite e in corso, il resto no", scores.map((item) => `${item.home}-${item.away} ${item.goals.join("-")} ${item.state}`), [
    "inter-milan 0-2 finished", "roma-como 1-0 playing", "lazio-lecce 1-1 halftime",
  ]);
  same("Sky: pagina cambiata o rotta, nessun risultato", [parseSkyScores("<html></html>"), parseSkyScores('<script type="application/json" data-props="true">{"competitionMatchList":[</script>')], [[], []]);

  const names = ["inter", "milan", "roma", "como", "lazio", "lecce"];
  const turnMatch = (home: string, away: string, kickoffAt: number) => ({ id: `${home}-${away}`, homeClubId: home, awayClubId: away, homeGoals: null, awayGoals: null, finished: false, held: false, kickoffAt });
  const people = ["anna", "bruno", "carla", "dario"];
  const chosen = ["inter", "roma", "lazio", "milan"];
  const snapshot: Snapshot = {
    tournament: { id: "t", seasonId: "s", name: "T", startMatchday: 14, status: "open", prizeText: "", isTest: false, result: null },
    clubs: names.map((name) => ({ id: name, code: name, name, short: name.slice(0, 3).toUpperCase() })),
    turns: [
      { id: "t1", number: 1, matchday: 14, deadlineAt: 100, lockedAt: null, settledAt: null, matches: [turnMatch("inter", "milan", 100), turnMatch("roma", "como", 100), turnMatch("lazio", "lecce", 100)] },
      { id: "t2", number: 2, matchday: 15, deadlineAt: 9000, lockedAt: null, settledAt: null, matches: [] },
    ],
    players: people.map((name) => ({ id: name, userId: name, name, email: null, inviteCode: name, enteredAt: 0 })),
    paths: people.map((name) => ({ id: `p-${name}`, playerId: name, slot: 1, status: "alive" as const, eliminatedTurn: null, paid: true, excluded: false, removed: false, unclaimed: false })),
    picks: [
      ...people.map((name, index) => ({ id: `a-${name}`, pathId: `p-${name}`, turnId: "t1", clubId: chosen[index], cycle: 0, outcome: "pending" as const })),
      // Scelta di un turno ancora aperto: non deve comparire da nessuna parte.
      { id: "segreta", pathId: "p-bruno", turnId: "t2", clubId: "como", cycle: 0, outcome: "pending" as const },
    ],
    rebuys: [],
  };
  same("Sky: non si legge prima dell'inizio", skyTurns(snapshot, 50).length, 0);
  const live = withSkyScores(snapshot, scores, 200);
  const board = boardView(live, "bruno", 200);
  same("In diretta: chi perde a fine partita si spegne", [board.alive, board.out], [3, 1]);
  same("In diretta: passati, caduti, in campo", [board.round?.passed, board.round?.out, board.round?.playingAhead, board.round?.playingBehind], [1, 1, 1, 1]);
  same("In diretta: il parziale è segnato in corso", matchViews(live, live.turns[0].matches).map((item) => [item.homeGoals, item.awayGoals, item.live]), [[0, 2, false], [1, 0, true], [1, 1, true]]);
  same("Il parziale non tocca i risultati ufficiali", live.turns[0].matches.every((item) => !item.finished && item.homeGoals === null), true);
  same("Squadre usate: solo tra i percorsi accesi", [board.usage.paths, board.usage.teams.filter((team) => team.used > 0).map((team) => `${team.id} ${team.used}`)], [3, ["lazio 1", "milan 1", "roma 1"]]);
  same("Chi partecipa: percorsi vivi per persona, io per primo, caduti in fondo", board.entrants.map((item) => `${item.name} ${item.paths}`), ["bruno 1", "carla 1", "dario 1", "anna 0"]);
  same("Elenco: in gioco (io per primo) e caduti con la partita che li ha eliminati", [
    board.roster.alive.map((item) => item.name),
    board.roster.out.map((item) => `${item.name} · turno ${item.turn} · ${item.club} · ${item.match}`),
  ], [["bruno", "carla", "dario"], ["anna · turno 1 · inter · INT 0-2 MIL"]]);
  const digestOne = board.insights.turns[0];
  same("Statistiche: un solo turno visibile, le scelte del turno aperto restano segrete", [board.insights.turns.length, JSON.stringify(board.insights.turns).includes("como"), board.insights.mine[0].freeIds.includes("como")], [1, false, true]);
  same("Statistiche: passati, in attesa e caduti del turno", [digestOne.passed, digestOne.waiting, digestOne.out], [1, 2, 1]);
  same("Statistiche: la squadra che ha fatto strage", [digestOne.killer?.id, digestOne.killer?.paths], ["inter", 1]);
  same("Statistiche: con poche scelte nessun «lupo solitario»", digestOne.rarest, null);
  same("Statistiche: i miei percorsi e la media delle libere", [board.insights.mine, board.insights.avgFree, board.insights.clubCount], [[{ label: "Percorso 1", alive: true, free: 5, freeIds: ["inter", "milan", "como", "lazio", "lecce"] }], 5, 6]);
  same("Statistiche: nessun rientro", board.insights.rebought, 0);
  same("Statistiche: senza utente nessun percorso mio", boardView(live, null, 200).insights.mine, []);
  // Un turno già deciso: 5 su «inter» (passano), 3 su «milan» (cadono), uno solo su «roma» e uno su «como».
  const picked = ["inter", "inter", "inter", "inter", "inter", "milan", "milan", "milan", "roma", "como"];
  const crowd = Array.from({ length: 10 }, (_, index) => `g${index}`);
  const decided: Snapshot = {
    ...snapshot,
    turns: [{ id: "t1", number: 1, matchday: 14, deadlineAt: 100, lockedAt: null, settledAt: 150, matches: [] }],
    players: crowd.map((id) => ({ id, userId: id, name: `Gioc ${id}`, email: null, inviteCode: id, enteredAt: 0 })),
    paths: crowd.map((id, index) => ({ id: `p-${id}`, playerId: id, slot: 1, status: picked[index] === "milan" ? "out" as const : "alive" as const, eliminatedTurn: picked[index] === "milan" ? 1 : null, paid: true, excluded: false, removed: false, unclaimed: false })),
    picks: crowd.map((id, index) => ({ id: `k-${id}`, pathId: `p-${id}`, turnId: "t1", clubId: picked[index], cycle: 0, outcome: picked[index] === "milan" ? "lost" as const : "won" as const })),
    rebuys: [{ id: "r1", pathId: "p-g5", eliminatedTurn: 1, paid: true }],
  };
  const dBoard = boardView(decided, "g8", 200);
  const dTurn = dBoard.insights.turns[0];
  same("Statistiche: il gregge e chi ha fatto strage", [dTurn.crowd?.id, dTurn.crowd?.paths, dTurn.crowd?.outcome, dTurn.killer?.id, dTurn.killer?.paths], ["inter", 5, "won", "milan", 3]);
  same("Statistiche: il più coraggioso, a parità in ordine di nome", [dTurn.rarest?.id, dTurn.rarest?.who, dTurn.rarest?.outcome], ["como", ["Gioc g9"], "won"]);
  same("Elenco: i caduti di un turno passato, anche senza la partita nota", dBoard.roster.out.map((item) => `${item.name} · turno ${item.turn} · ${item.club} · ${item.match}`), ["Gioc g5 · turno 1 · milan · null", "Gioc g6 · turno 1 · milan · null", "Gioc g7 · turno 1 · milan · null"]);
  same("Elenco: gli altri sono in gioco", [dBoard.roster.alive.length, dBoard.roster.alive[0].name], [7, "Gioc g8"]);
  same("Statistiche: passati e caduti di un turno deciso", [dTurn.passed, dTurn.out, dTurn.live], [7, 3, false]);
  same("Statistiche: i rientri e le squadre libere di chi guarda", [dBoard.insights.rebought, dBoard.insights.mine], [1, [{ label: "Percorso 1", alive: true, free: 5, freeIds: ["inter", "milan", "como", "lazio", "lecce"] }]]);
  same("Statistiche: le scelte costate l'eliminazione e quelle ancora aperte", dBoard.favourites.map((team) => `${team.id} ${team.picks}/${team.out}/${team.pending}`), ["inter 5/0/0", "milan 3/3/0", "como 1/0/0", "roma 1/0/0"]);
  same("Giocatori: io per primo, poi chi è in gioco, caduti in fondo", playersOf(board.roster).map((item) => `${item.name} ${item.alive}/${item.paths.length}`), ["bruno 1/1", "carla 1/1", "dario 1/1", "anna 0/1"]);
  const two = playersOf({
    alive: [{ id: "b", playerId: "x", name: "bobo", label: "P2", mine: false }],
    out: [{ id: "a", playerId: "x", name: "bobo", label: "", mine: false, turn: 1, matchday: 14, club: "", match: null }],
  });
  same("Giocatori: due percorsi della stessa persona in una riga, in ordine", two.map((item) => [item.alive, item.paths.map((path) => `${path.label} ${path.alive}`)]), [[1, ["Percorso 1 false", "Percorso 2 true"]]]);
  const walk = pathHistory(live, "p-bruno", 200);
  same("Cammino: solo i turni chiusi, la scelta aperta resta segreta", walk?.steps.map((step) => `${step.turn} ${step.clubId} ${step.state}`), ["1 roma waiting"]);
  same("Cammino: nome e percorso", [walk?.name, walk?.label, walk?.state], ["bruno", "Percorso 1", "alive"]);
  same("Cammino: percorso che non esiste", pathHistory(live, "nessuno", 200), null);
  same("Cammino: prima della chiusura niente", pathHistory(snapshot, "p-bruno", 50)?.steps, []);
  same("Torneo di prova: Sky non c'entra", skyTurns({ ...snapshot, tournament: { ...snapshot.tournament, isTest: true } }, 200).length, 0);

  // Scelta d'ufficio: chi ha pagato e non sceglie riceve la prima squadra libera in ordine alfabetico di nome.
  {
    const names = ["Zeta", "Alfa", "Beta", "Gamma"];
    const clubs = names.map((name, index) => ({ id: `a${index}`, code: name, name, short: name.slice(0, 3) }));
    const turn = (held = false) => ({
      id: "t1", number: 1, matchday: 1, deadlineAt: 10, lockedAt: null, settledAt: null,
      matches: [match("a0", "a1", null, held), match("a2", "a3", null)].map((item, index) => ({ ...item, id: `m${index}`, kickoffAt: 1 })),
    });
    const base = (turnValue: ReturnType<typeof turn>, picks: Snapshot["picks"] = [], extra: Partial<Snapshot["paths"][number]> = {}): Snapshot => ({
      tournament: { id: "x", seasonId: "s", name: "T", startMatchday: 1, status: "open", prizeText: "", isTest: false, result: null },
      clubs, turns: [turnValue], players: [], picks, rebuys: [],
      paths: [{ id: "p1", playerId: "pl", slot: 1, status: "alive", eliminatedTurn: null, paid: true, excluded: false, removed: false, unclaimed: false, ...extra }],
    });
    const pick = (clubId: string, turnId = "t0") => ({ id: `k-${clubId}`, pathId: "p1", turnId, clubId, cycle: 0, outcome: "won" as const });
    const first = (snap: Snapshot) => autoClub(snap, snap.paths[0], snap.turns[0])?.name ?? null;
    same("Scelta d'ufficio: ordine alfabetico di nome, non di sigla", first(base(turn())), "Alfa");
    same("Scelta d'ufficio: salta le squadre già usate", first(base(turn(), [pick("a1")])), "Beta");
    same("Scelta d'ufficio: salta le partite rinviate", first(base(turn(true))), "Beta");
    same("Scelta d'ufficio: nessuna libera, eliminato", first(base(turn(true), [pick("a2"), pick("a3")])), null);
    same("Scelta d'ufficio: ricomincia dopo le 4", missingPicks(base(turn(), [pick("a0"), pick("a1"), pick("a2"), pick("a3")]), turn())[0]?.cycle, 1);
    same("Scelta d'ufficio: chi ha scelto non cambia", missingPicks(base(turn(), [pick("a3", "t1")]), turn()).length, 0);
    same("Scelta d'ufficio: «Ho pagato» non premuto, nessuna", missingPicks(base(turn(), [], { excluded: true, unclaimed: true }), turn()).length, 0);
    same("Scelta d'ufficio: già eliminato, nessuna", missingPicks(base(turn(), [], { status: "out", eliminatedTurn: 1 }), turn()).length, 0);
  }

  const failures = cases.filter((item) => !item.pass).map((item) => `${item.name}: ${item.detail}`);
  return { total: cases.length, passed: cases.length - failures.length, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = runSurvivorChecks();
  console.log(`Survivor: ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  if (result.failures.length > 0) process.exit(1);
}
