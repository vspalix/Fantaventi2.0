// Controllo incrociato 2: l'intera catena della giornata 1 su dati inventati (finto Supabase, nessuna rete).
// Calcolo ufficiale → totale salvato → punti di lega → classifica → dettaglio (audit), tutti confrontati con l'oracolo.
import { FakeSupabase, type Row, type Tables } from "../fake-supabase";
import { SEASON_DEFINITION } from "./fuzz-engine";
import { oracle, type ORules, type OSlot, type OStat, type Role } from "./oracle";

const SEASON = "season-1";
const GW = "gw-1";
const ROLES: Role[] = ["GK", "DEF", "MID", "FWD"];
const PER_CLUB: Record<Role, number> = { GK: 1, DEF: 3, MID: 3, FWD: 2 };
const CLUBS = 20;

function dice(seed: number) {
  let state = seed;
  const next = () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
  return {
    next,
    int: (n: number) => Math.floor(next() * n),
    chance: (p: number) => next() < p,
    pick: <T,>(list: T[]) => list[Math.floor(next() * list.length)],
    shuffle: <T,>(list: T[]) => { const c = [...list]; for (let i = c.length - 1; i > 0; i -= 1) { const j = Math.floor(next() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; } return c; },
  };
}

type LeagueSpec = { id: string; settings: Row; format: string; teams: number };
export const LEAGUES: LeagueSpec[] = [
  { id: "lega-default", settings: { format: "classic", enrollment: "open" }, format: "classic", teams: 6 },
  { id: "lega-capitano2", settings: { format: "classic", enrollment: "open", captainMultiplier: 2, cleanSheetEnabled: false }, format: "classic", teams: 6 },
  { id: "lega-penalita", settings: { format: "classic", enrollment: "open", missedLineup: "penalty", missedLineupPenalty: -5, postponement: "no_vote" }, format: "classic", teams: 6 },
];

export type Built = {
  tables: Tables;
  rosterOf: Map<string, { id: string; role: Role; club: string }[]>;
  slotsOf: Map<string, OSlot[]>;
  stats: Map<string, OStat>;
  leagueOf: Map<string, string>;
  noLineup: string[];
  heldClubs: Set<string>;
};

export function build(seed = 20261129): Built {
  const roll = dice(seed);
  const tables: Tables = {
    rulesets: [{ id: "ruleset-1", definition: SEASON_DEFINITION as unknown as Row }],
    competitions: [{ id: "competition-1", code: "serie-a" }], competition_translations: [],
    seasons: [{ id: SEASON, code: "stagione-1", status: "open", ruleset_id: "ruleset-1", competition_id: "competition-1", starts_on: "2026-08-01" }],
    gameweeks: [{ id: GW, season_id: SEASON, number: 1, status: "locked", deadline_at: "2026-08-20T10:00:00Z" }],
    private_leagues: [], private_league_members: [], fantasy_teams: [], profiles: [], players: [], clubs: [],
    player_registrations: [], roster_stints: [], lineups: [], lineup_slots: [], player_gameweek_stats: [],
    vote_imports: [{ id: "imp-1", gameweek_id: GW, payload_hash: "h", source: "fantacalcio" }],
    real_matches: [], team_gameweek_scores: [], lineup_player_scores: [], engagement_notices: [], league_delegates: [],
    admin_audit_logs: [], app_announcements: [],
  };
  const heldClubs = new Set<string>();
  for (let c = 0; c < CLUBS; c += 2) {
    const held = c === 6; // una partita rinviata
    if (held) { heldClubs.add(`club-${c}`); heldClubs.add(`club-${c + 1}`); }
    tables.real_matches.push({
      id: `m-${c}`, gameweek_id: GW, home_club_id: `club-${c}`, away_club_id: `club-${c + 1}`,
      status: held ? "scheduled" : "finished", kickoff_at: "2026-08-20T18:45:00Z", postponed: held, hold_status: held ? "postponed" : "none",
    });
  }
  const players: { id: string; role: Role; club: string }[] = [];
  for (let c = 0; c < CLUBS; c += 1) {
    tables.clubs.push({ id: `club-${c}`, code: `C${String(c).padStart(2, "0")}` });
    for (const role of ROLES) for (let i = 0; i < PER_CLUB[role]; i += 1) players.push({ id: `p-${c}-${role}${i}`, role, club: `club-${c}` });
  }
  const stats = new Map<string, OStat>();
  for (const p of players) {
    tables.players.push({ id: p.id, full_name: `Giocatore ${p.id}` });
    tables.player_registrations.push({ id: `reg-${p.id}`, player_id: p.id, season_id: SEASON, club_id: p.club, role: p.role, effective_from_gameweek: 1, effective_to_gameweek: null });
    const empty: OStat = { id: p.id, role: p.role, voto: null, goals: 0, assists: 0, yellow: 0, red: 0, penScored: 0, penMissed: 0, penSaved: 0, ownGoals: 0, conceded: 0, held: false };
    if (heldClubs.has(p.club)) { stats.set(p.id, { ...empty, held: true }); continue; } // il tabellino non esiste: lo fa holdPlayers
    const kind = roll.next();
    if (kind < 0.12) { stats.set(p.id, empty); continue; } // nessun voto
    const stat: OStat = {
      ...empty, voto: 4.5 + roll.int(10) * 0.5,
      goals: roll.chance(0.1) ? 1 + roll.int(2) : 0, assists: roll.chance(0.12) ? 1 : 0,
      yellow: roll.chance(0.18) ? 1 : 0, red: roll.chance(0.03) ? 1 : 0,
      penScored: roll.chance(0.03) ? 1 : 0, penMissed: roll.chance(0.02) ? 1 : 0, penSaved: p.role === "GK" && roll.chance(0.06) ? 1 : 0,
      ownGoals: roll.chance(0.02) ? 1 : 0, conceded: p.role === "GK" ? roll.int(4) : 0,
    };
    stats.set(p.id, stat);
    tables.player_gameweek_stats.push({
      id: `st-${p.id}`, gameweek_id: GW, player_id: p.id, voto: stat.voto, goals: stat.goals, assists: stat.assists, yellow_cards: stat.yellow, red_cards: stat.red,
      penalties_scored: stat.penScored, penalties_missed: stat.penMissed, penalties_saved: stat.penSaved, own_goals: stat.ownGoals, goals_conceded: stat.conceded,
    });
  }
  const rosterOf = new Map<string, { id: string; role: Role; club: string }[]>();
  const slotsOf = new Map<string, OSlot[]>();
  const leagueOf = new Map<string, string>();
  const noLineup: string[] = [];
  const SHAPES: [number, number, number][] = [[3, 4, 3], [3, 5, 2], [4, 3, 3], [4, 4, 2], [4, 5, 1], [5, 3, 2], [5, 4, 1]];
  let n = 0;
  for (const league of LEAGUES) {
    tables.private_leagues.push({ id: league.id, name: league.id, join_code: league.id, season_id: SEASON, owner_user_id: `${league.id}-u0`, settings: league.settings, competition_format: league.format, start_matchday: 1, end_matchday: 38, is_sandbox: false });
    for (let t = 0; t < league.teams; t += 1) {
      const id = `${league.id}-t${t}`;
      leagueOf.set(id, league.id);
      tables.fantasy_teams.push({ id, user_id: `${league.id}-u${t}`, season_id: SEASON, name: `Squadra ${n}` });
      tables.private_league_members.push({ private_league_id: league.id, fantasy_team_id: id });
      // Rosa: un calciatore per club (20 club), 2 portieri, 6 difensori, 7 centrocampisti, 5 attaccanti.
      const clubs = roll.shuffle(Array.from({ length: CLUBS }, (_, c) => c));
      const want: Role[] = [...Array(2).fill("GK"), ...Array(6).fill("DEF"), ...Array(7).fill("MID"), ...Array(5).fill("FWD")];
      const roster = want.map((role, i) => {
        const club = clubs[i];
        const options = players.filter((p) => p.club === `club-${club}` && p.role === role);
        return roll.pick(options);
      });
      rosterOf.set(id, roster);
      for (const p of roster) tables.roster_stints.push({ id: `rs-${id}-${p.id}`, fantasy_team_id: id, player_id: p.id, active_from_gameweek: 1, active_until_gameweek: null });
      n += 1;
      // Una squadra per lega non ha schierato (la prima della lega penalità e l'ultima della lega default).
      const skip = (league.id === "lega-penalita" && t === 0) || (league.id === "lega-default" && t === league.teams - 1);
      if (skip) { noLineup.push(id); continue; }
      const [d, m, f] = roll.pick(SHAPES);
      const take = (role: Role, k: number) => roll.shuffle(roster.filter((p) => p.role === role)).slice(0, k);
      const starters = [...take("GK", 1), ...take("DEF", d), ...take("MID", m), ...take("FWD", f)];
      const startIds = new Set(starters.map((p) => p.id));
      const bench = roll.shuffle(roster.filter((p) => !startIds.has(p.id)));
      const cap = roll.pick(starters.filter((p) => p.role !== "GK"));
      const vice = roll.pick(starters.filter((p) => p.id !== cap.id));
      const slots: OSlot[] = [
        ...starters.map((p) => ({ id: p.id, role: p.role, captain: p.id === cap.id, vice: p.id === vice.id, bench: null })),
        ...bench.map((p, i) => ({ id: p.id, role: p.role, captain: false, vice: false, bench: i + 1 })),
      ];
      slotsOf.set(id, slots);
      const lineupId = `lu-${id}`;
      tables.lineups.push({ id: lineupId, fantasy_team_id: id, gameweek_id: GW, origin: "user", status: "locked" });
      // Si scrivono in ordine casuale: il database non garantisce nessun ordine.
      for (const s of roll.shuffle(slots)) {
        tables.lineup_slots.push({ lineup_id: lineupId, player_id: s.id, is_captain: s.captain, is_vice_captain: s.vice, is_starter: s.bench === null, slot_order: s.bench ?? 1 });
      }
    }
  }
  return { tables, rosterOf, slotsOf, stats, leagueOf, noLineup, heldClubs };
}

export { FakeSupabase };
export type { ORules };
