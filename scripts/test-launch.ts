// Nuovi iscritti e scelta dei calciatori: registrazione a tre campi, «Schiera per me»,
// medie e ultimi voti, cosa manca alla rosa. Funzioni pure: nessun database, nessuna rete.
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { evaluateRoster } from "@/lib/constraints";
import type { RulesetDefinition } from "@/lib/engine/calculator";
import { lineupSaveIssue, suggestLineup, type CarriedLineup } from "@/lib/formations";
import { nextMatches, pickScore, summarizePlayers, type FormStat, type PlayerFormData } from "@/lib/player-form";
import { cleanRegistration, type RegistrationInput } from "@/lib/registration";
import { DEFAULT_RULES, type CatalogPlayer, type ClubRef, type PlayerRole } from "@/lib/types";
import { rosterTodo } from "@/components/roster/RoleBar";

export function runLaunchChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };
  const refused = (input: RegistrationInput, pattern: RegExp) => {
    try {
      cleanRegistration(input);
      return false;
    } catch (error) {
      return error instanceof Error && pattern.test(error.message) && (error as Error & { status?: number }).status === 400;
    }
  };

  const basic = { username: "Mister_7", firstName: "Anna", lastName: "Rossi", email: " Nuovo@Prova.test ", emailConfirm: "nuovo@prova.test", password: "password-lunga", acceptRules: true };
  const clean = cleanRegistration(basic);
  check("Il telefono resta facoltativo", clean.email === "nuovo@prova.test" && clean.firstName === "Anna" && clean.lastName === "Rossi" && clean.phone === null, JSON.stringify(clean));
  check("Senza nome non ci si iscrive", refused({ ...basic, firstName: " " }, /nome e cognome/));
  check("Senza cognome non ci si iscrive", refused({ ...basic, lastName: undefined }, /nome e cognome/));
  const full = cleanRegistration({ ...basic, firstName: " Anna  Maria ", lastName: "D'Amico", phone: "+39 333 123 4567" });
  check("Nome, cognome e telefono si salvano puliti", full.firstName === "Anna Maria" && full.lastName === "D'Amico" && full.phone === "+393331234567", JSON.stringify(full));
  check("Un telefono scritto male si rifiuta", refused({ ...basic, phone: "12" }, /telefono/));
  check("Password corta rifiutata", refused({ ...basic, password: "corta" }, /8 caratteri/));
  check("Senza accettare le regole non ci si iscrive", refused({ ...basic, acceptRules: false }, /accetta/));
  check("Username non valido rifiutato", refused({ ...basic, username: "a b" }, /username/));
  check("Le due email devono coincidere", refused({ ...basic, emailConfirm: "altra@prova.test" }, /email non coincidono/));
  check("Senza la seconda email non ci si iscrive", refused({ ...basic, emailConfirm: "" }, /Ripeti l'email/));

  // Rosa di prova: 2 portieri, 6 difensori, 7 centrocampisti, 5 attaccanti.
  const shape: [PlayerRole, number][] = [["GK", 2], ["DEF", 6], ["MID", 7], ["FWD", 5]];
  const roster = shape.flatMap(([role, count]) => Array.from({ length: count }, (_, index) => ({ id: `${role}${index + 1}`, role })));
  // Il numero più alto è il migliore, tranne GK2 e FWD5 che sono indisponibili.
  const score = (id: string) => (id === "GK2" || id === "FWD5" ? -100 : Number(id.replace(/\D/g, "")));
  const empty: CarriedLineup = { playerIds: [], benchIds: [], captainId: null, viceId: null };
  const auto = suggestLineup(roster, empty, "4-3-3", score);
  const savable = (picked: NonNullable<typeof auto>) => lineupSaveIssue(roster, picked);
  check("Campo vuoto: formazione completa e salvabile", auto !== null && auto.formationId === "4-3-3" && savable(auto) === null, auto ? String(savable(auto)) : "nessuna");
  check("Entrano i migliori e restano fuori gli indisponibili", Boolean(auto && auto.playerIds.includes("GK1") && !auto.playerIds.includes("FWD5") && auto.playerIds.includes("FWD4") && auto.playerIds.includes("MID7") && !auto.playerIds.includes("DEF1")), auto?.playerIds.join(","));
  check("La fascia non va al portiere e non è doppia", Boolean(auto && auto.captainId && auto.viceId && auto.captainId !== auto.viceId && !auto.captainId.startsWith("GK") && !auto.viceId.startsWith("GK")));
  check("In panchina tutti gli altri, ruolo per ruolo dal migliore", Boolean(auto && auto.benchIds.length === 9 && auto.benchIds[0] === "GK2" && auto.benchIds[1] === "DEF2"), auto?.benchIds.join(","));
  const half = suggestLineup(roster, { playerIds: ["DEF1", "MID1"], benchIds: ["FWD1", "GK2"], captainId: "DEF1", viceId: null }, "4-4-2", score);
  check("Chi era già scelto resta, con la sua fascia", Boolean(half && half.playerIds.includes("DEF1") && half.playerIds.includes("MID1") && half.captainId === "DEF1" && half.viceId !== "DEF1" && savable(half) === null), half ? `${half.playerIds.join(",")} ${half.captainId}` : "nessuna");
  check("La panchina già ordinata resta in testa", Boolean(half && half.benchIds[0] === "FWD1" && half.benchIds[1] === "GK2"), half?.benchIds.join(","));
  const thin = [...roster.filter((player) => player.role !== "DEF"), ...[1, 2, 3].map((index) => ({ id: `DEF${index}`, role: "DEF" as PlayerRole }))];
  const forced = suggestLineup(thin, empty, "5-4-1", score);
  check("Se il modulo scelto non si riempie si passa a uno completo", Boolean(forced && forced.playerIds.length === 11 && forced.formationId.startsWith("3-")), forced?.formationId);
  check("Rosa vuota: nessuna proposta", suggestLineup([], empty, "4-3-3", score) === null);

  const roles = new Map<string, PlayerRole>([["a", "MID"], ["b", "FWD"]]);
  const stat = (playerId: string, matchday: number, voto: number | null, extra: Partial<FormStat> = {}): FormStat => ({ playerId, matchday, role: "MID", voto, ...extra });
  const definition = { bonus_malus: { goal: 3, yellow_card: -0.5 } } as unknown as RulesetDefinition;
  const numbers = summarizePlayers([1, 2, 3, 4, 5, 6], [
    stat("a", 1, 7, { goals: 1 }), stat("a", 3, 6, { yellowCards: 1 }), stat("a", 6, 5), stat("a", 5, null),
    stat("a", 4, 6, { postponed: true }), stat("a", 7, 10), stat("b", 6, null),
  ], roles, definition);
  check("Media dei voti e fantamedia sulle sole giornate calcolate", numbers.a.average === 6 && numbers.a.fantaAverage === 6.83, JSON.stringify(numbers.a));
  check("Ultimi cinque voti in ordine, con i senza voto", JSON.stringify(numbers.a.last) === JSON.stringify([null, 6, null, null, 5]), JSON.stringify(numbers.a.last));
  check("Chi non ha mai preso un voto non ha medie", numbers.b === undefined);
  const matches = nextMatches([{ homeClubId: "x", awayClubId: "y", held: false }], new Map([["x", "XXX"], ["y", "YYY"]]));
  check("Prossima partita vista dai due club", matches.x.opponent === "YYY" && matches.x.home && matches.y.opponent === "XXX" && !matches.y.home);
  const form: PlayerFormData = {
    matchday: 14,
    players: { a: numbers.a },
    next: matches,
    availability: { hurt: { status: "injured", playProbability: null, reason: null } },
  };
  check("«Schiera per me» mette in fondo gli infortunati", pickScore({ id: "hurt", clubId: "x" }, form) === -100);
  check("Chi gioca vale più di chi non ha voti", pickScore({ id: "a", clubId: "x" }, form) > pickScore({ id: "nessuno", clubId: "x" }, form));

  const clubs: ClubRef[] = Array.from({ length: 20 }, (_, index) => ({ id: `c${index}`, code: `c${index}`, name: `Club ${index}`, shortName: `C${index}` }));
  const player = (index: number, role: PlayerRole): CatalogPlayer => ({ id: `p${index}`, fullName: `P ${index}`, role, clubId: `c${index}`, clubCode: "", clubName: "", clubShort: "" });
  const squad = (list: PlayerRole[]) => evaluateRoster(list.map((role, index) => player(index, role)), clubs, DEFAULT_RULES);
  const legal: PlayerRole[] = shape.flatMap(([role, count]) => Array.from({ length: count }, () => role));
  check("Rosa a metà: dice quanti ne mancano", rosterTodo(squad(legal.slice(0, 12)), DEFAULT_RULES) === "Mancano 8 calciatori");
  check("Un portiere solo: dice quale ruolo manca", /Portieri: ne servono almeno 2/.test(rosterTodo(squad(["DEF", ...legal.slice(1)]), DEFAULT_RULES)));
  check("Rosa giusta: pronta da salvare", rosterTodo(squad(legal), DEFAULT_RULES) === "Pronta da salvare");

  check("L'immagine per i link inviati esiste", existsSync("public/og.png"));
  return { total, passed: total - failures.length, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runLaunchChecks();
  console.log(`${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  process.exit(result.failures.length === 0 ? 0 : 1);
}
