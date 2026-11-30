import { cookies } from "next/headers";
import { entryPolicy, lateEntryOf, presentAverage, weekGain } from "@/lib/late-entry";
import { awaitsStart, averageRival, cupWindow, fantapuntiToGoals, hasHeadToHead, headToHeadPairings, headToHeadPoints, isDirectCup, weekScoreMode, inLeagueRange } from "@/lib/league-rules";
import { buildCupBracket, cupForfeits, drawTeams, type CupSlot } from "@/lib/cup";
import { AVERAGE_RIVAL, calendarTeams } from "@/lib/h2h";
import { LEAGUE_FOCUS_COOKIE } from "@/lib/league-focus";
import { getCurrentSeason } from "@/lib/server/catalog";
import { readLeagueSettings } from "@/lib/server/league-settings";
import { fantasyPointsForLeague, leagueEntries, waitingEntries } from "@/lib/server/league-scores";
import { listLeaguesForUser } from "@/lib/server/leagues";
import { currentRounds, loadWeekMatchState, type WeekMatchState } from "@/lib/server/roster";
import { loadHomePromo, type HomePromo } from "@/lib/server/home-promo";
import { readSponsors } from "@/lib/server/sponsors";
import { readTeamLook } from "@/lib/server/team-look";
import { reportError } from "@/lib/server/error-report";
import { withReadMemo } from "@/lib/server/read-memo";
import { early } from "@/lib/server/early";
import { readAllRows } from "@/lib/server/read-all";
import { createAdminSupabase } from "@/lib/supabase/admin";

export type HomeFixture = {
  id: string;
  kickoffAt: string;
  home: string;
  away: string;
  status: string;
};

export type HomeRoundDot = {
  number: number;
  points: number;
  average: number;
  tone: "up" | "mid" | "down";
  otherPoints: number | null;
  goals: number | null;
  otherGoals: number | null;
};

export type HomeInsight = {
  badge: string;
  tone: "up" | "mid" | "down" | "rank" | "peak";
  text: string;
};

export type HomeLeagueCard = {
  id: string;
  name: string;
  format: string;
  rank: number | null;
  total: number | null;
  played: number;
  nextLabel: string | null;
  /** L'avversario della giornata mostrata: quella in corso, altrimenti la prossima. */
  nextRival: string | null;
  /** Campionato a scontri diretti ancora senza il via dell'admin. */
  waitingStart: boolean;
  /** La prossima giornata (o quella in corso) è di coppa. */
  nextCup: boolean;
  /** Eliminazione diretta: al posto della classifica, a che punto è la coppa. */
  knockout: { status: string; turn: string; teams: number } | null;
  /** La giornata della lega in corso: la formazione è chiusa e la Dashboard porta al Live. */
  liveRound: number | null;
  /** La prossima giornata della lega, se ha partite in calendario: alla sua deadline diventa in corso. */
  nextRound: number | null;
  average: number | null;
  lastRound: {
    number: number;
    points: number;
    average: number;
    otherName: string | null;
    otherPoints: number | null;
    /** I gol dello scontro diretto, quando la lega ha le soglie. */
    goals: number | null;
    otherGoals: number | null;
  } | null;
  recent: HomeRoundDot[];
  insights: HomeInsight[];
};

export type HomeBoard = {
  competitionName: string;
  teamId: string | null;
  /** La squadra non ha ancora calciatori: la Dashboard invita a creare la rosa. */
  needsRoster: boolean;
  teamName: string;
  teamPrimary: string;
  teamSecondary: string;
  teamLogoUrl: string;
  sponsors: { scrollSeconds: number; items: { id: string; label: string; imageUrl: string; href: string }[] };
  deadlineAt: string | null;
  deadlineLabel: string | null;
  deadlineRound: number | null;
  fixtures: HomeFixture[];
  /** La lega mostrata: i suoi numeri sono gli unici che la Dashboard calcola. */
  focus: HomeLeagueCard | null;
  promo: HomePromo | null;
  probabiliHref: string;
};

function clubLabel(row: { code?: string; club_translations?: { locale: string; short_name: string; name: string }[] | null }) {
  const translations = row.club_translations ?? [];
  const label = translations.find((item) => item.locale === "it") ?? translations[0];
  return label?.short_name || label?.name || row.code || "Club";
}

/** `wantedId`: la lega da mostrare; senza, quella scelta sul dispositivo. */
export function loadHomeBoard(userId: string, wantedId?: string): Promise<HomeBoard> {
  return withReadMemo(() => buildHomeBoard(userId, wantedId));
}

/** Le squadre di una lega con il loro nome. */
function leagueMemberRows(admin: ReturnType<typeof createAdminSupabase>, leagueId: string) {
  return readAllRows((from, to) => admin
    .from("private_league_members")
    .select("fantasy_team_id, fantasy_teams(name)")
    .eq("private_league_id", leagueId)
    .order("fantasy_team_id")
    .range(from, to));
}

const LEAGUE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function buildHomeBoard(userId: string, wantedId?: string): Promise<HomeBoard> {
  const admin = createAdminSupabase();
  const seasonRead = getCurrentSeason(admin);
  const jarRead = cookies();
  // La lega scelta è quasi sempre tra le proprie: regole e squadre si chiedono subito e
  // si usano solo se poi risulta tra le sue leghe.
  void early(jarRead.then((jar) => {
    const guess = wantedId ?? jar.get(LEAGUE_FOCUS_COOKIE)?.value;
    return guess && LEAGUE_ID.test(guess)
      ? Promise.all([readLeagueSettings(admin, guess), leagueMemberRows(admin, guess)])
      : null;
  }));
  const [season, leagues, promo, jar, weeks, matchState] = await Promise.all([
    seasonRead,
    listLeaguesForUser(userId),
    loadHomePromo(),
    jarRead,
    seasonRead.then((current) => admin
      .from("gameweeks")
      .select("id, number, deadline_at, status")
      .eq("season_id", current.id)
      .gte("number", 1)
      .lte("number", 38)
      .order("number", { ascending: true })),
    seasonRead.then((current) => loadWeekMatchState(admin, current.id)),
  ]);
  const saved = wantedId ?? jar.get(LEAGUE_FOCUS_COOKIE)?.value ?? null;
  // Una lega chiesta per codice deve essere tra le proprie.
  if (wantedId && !leagues.some((league) => league.id === wantedId)) {
    throw Object.assign(new Error("Questa lega non è tra le tue squadre."), { status: 404 });
  }
  const focusLeague = leagues.find((league) => league.id === saved) ?? leagues[0] ?? null;
  if (weeks.error) throw new Error(weeks.error.message);
  const calendar = weeks.data ?? [];
  const now = Date.now();
  const nextWeek = calendar.find((week) => (
    week.status !== "scored"
    && week.status !== "final"
    && new Date(week.deadline_at as string).getTime() > now
  ));

  const weekIds = calendar.map((week) => week.id as string);
  const [fixtures, focus, look, sponsors, needsRoster] = await Promise.all([
    (async (): Promise<HomeFixture[]> => {
      if (weekIds.length === 0) return [];
      const matches = await admin
        .from("real_matches")
        .select("id, kickoff_at, status, home_club_id, away_club_id, gameweek_id")
        .in("gameweek_id", weekIds)
        .gte("kickoff_at", new Date(now).toISOString())
        .order("kickoff_at", { ascending: true });
      const nextWeekId = matches.data?.[0]?.gameweek_id;
      const round = (matches.data ?? []).filter((match) => match.gameweek_id === nextWeekId);
      if (matches.error || round.length === 0) return [];
      const clubIds = [...new Set(round.flatMap((match) => [match.home_club_id as string, match.away_club_id as string]))];
      const clubs = await admin.from("clubs").select("id, code, club_translations(locale, short_name, name)").in("id", clubIds);
      const names = new Map((clubs.data ?? []).map((club) => [club.id as string, clubLabel(club as { code?: string; club_translations?: { locale: string; short_name: string; name: string }[] })]));
      return round.map((match) => ({
        id: match.id as string,
        kickoffAt: match.kickoff_at as string,
        home: names.get(match.home_club_id as string) ?? "Casa",
        away: names.get(match.away_club_id as string) ?? "Trasferta",
        status: match.status as string,
      }));
    })(),
    focusLeague
      ? leagueCard(admin, season.id, focusLeague.id, focusLeague.name, focusLeague.teamId, calendar, matchState)
      : Promise.resolve(null),
    readTeamLook(focusLeague?.teamId ?? null, focusLeague?.teamName || "La tua squadra"),
    readSponsors(),
    rosterMissing(admin, focusLeague?.teamId ?? null),
  ]);
  return {
    competitionName: season.competitionName,
    teamId: focusLeague?.teamId ?? null,
    needsRoster,
    teamName: look.name,
    teamPrimary: look.primary,
    teamSecondary: look.secondary,
    teamLogoUrl: look.logoUrl,
    sponsors,
    deadlineAt: nextWeek ? nextWeek.deadline_at as string : null,
    deadlineLabel: nextWeek ? `Giornata ${nextWeek.number}` : null,
    deadlineRound: nextWeek ? Number(nextWeek.number) : null,
    fixtures,
    focus,
    promo: promo.banner,
    probabiliHref: promo.probabiliHref,
  };
}

/** Nessun calciatore oggi né in arrivo. Se la lettura non riesce, non si disturba nessuno. */
async function rosterMissing(admin: ReturnType<typeof createAdminSupabase>, teamId: string | null) {
  if (!teamId) return false;
  const open = await admin
    .from("roster_stints")
    .select("player_id")
    .eq("fantasy_team_id", teamId)
    .is("active_until_gameweek", null)
    .limit(1);
  if (open.error) {
    void reportError("Home: rosa della squadra", open.error);
    return false;
  }
  return (open.data ?? []).length === 0;
}

async function leagueCard(
  admin: ReturnType<typeof createAdminSupabase>,
  seasonId: string,
  leagueId: string,
  leagueName: string,
  myTeamId: string | null,
  calendar: { id: string; number: number; deadline_at: string; status: string }[],
  matchState: WeekMatchState,
): Promise<HomeLeagueCard> {
  const empty: HomeLeagueCard = {
    id: leagueId,
    name: leagueName,
    format: "classic",
    rank: null,
    total: null,
    played: 0,
    nextLabel: null,
    nextRival: null,
    waitingStart: false,
    nextCup: false,
    knockout: null,
    liveRound: null,
    nextRound: null,
    average: null,
    lastRound: null,
    recent: [],
    insights: [],
  };
  try {
    const [settings, members] = await Promise.all([
      readLeagueSettings(admin, leagueId),
      leagueMemberRows(admin, leagueId),
    ]);
    if (members.error) return empty;
    const teams = members.data.map((row) => {
      const fantasy = Array.isArray(row.fantasy_teams) ? row.fantasy_teams[0] : row.fantasy_teams;
      return {
        id: row.fantasy_team_id as string,
        name: (fantasy as { name?: string } | null)?.name ?? "Squadra",
      };
    });
    const teamIds = teams.map((item) => item.id);
    // Prima del via del campionato non ci sono classifica né sfide.
    if (awaitsStart(settings.rules)) {
      const { live, upcoming } = currentRounds(
        calendar.filter((week) => inLeagueRange(settings.range, Number(week.number))),
        Date.now(),
        matchState,
      );
      return {
        ...empty,
        format: settings.rules.format,
        waitingStart: true,
        nextLabel: "In attesa del via del campionato",
        liveRound: live ? Number(live.number) : null,
        nextRound: upcoming && matchState.withMatches.has(Number(upcoming.number)) ? Number(upcoming.number) : null,
      };
    }
    // Contano solo le giornate della lega: quelle prima dell'inizio non fanno storia.
    const ownWeeks = calendar.filter((week) => inLeagueRange(settings.range, Number(week.number)));
    const scored = ownWeeks.filter((week) => week.status === "scored" || week.status === "final");
    // In classifica non entra la coppa; tra le giornate giocate invece compare anche lei.
    const inRanking = (week: (typeof calendar)[number]) => weekScoreMode(settings.rules, Number(week.number)) !== "knockout";
    const counted = scored.filter(inRanking);
    const numbered = (week: (typeof calendar)[number]) => ({ id: week.id as string, number: Number(week.number) });
    const [fantasy, entries] = await Promise.all([
      fantasyPointsForLeague(leagueId, seasonId, [...new Set([...calendarTeams(settings.rules.h2h, teamIds), ...settings.rules.cup.seeds])], scored.map(numbered)),
      // Chi aspetta di schierare si sa solo dopo aver letto chi ha già schierato.
      leagueEntries(teamIds, ownWeeks.map(numbered)).then(async (found) => ({
        ...found,
        waiting: await waitingEntries(
          teamIds,
          found.entryByTeam,
          ownWeeks.map((week) => ({ number: Number(week.number), deadlineAt: week.deadline_at })),
          settings.range.from,
        ),
      })),
    ]);
    // Chi è entrato in corsa riceve la media delle giornate saltate, come nella classifica della lega.
    const entryContext = {
      teamIds,
      entryByTeam: entries.entryByTeam,
      startMatchday: settings.range.from,
      ...entryPolicy(settings.rules),
      waiting: entries.waiting,
    };
    const myEntry = myTeamId ? lateEntryOf(entryContext, myTeamId) : null;
    let myReal = 0;
    const totals = new Map<string, number>();
    for (const teamId of teamIds) totals.set(teamId, 0);
    // Negli scontri, a parità di punti passa davanti chi ha più fantapunti.
    const scoredFantasy = new Map<string, number>();
    const byStanding = (left: [string, number], right: [string, number]) => (
      Math.round(right[1] * 100) - Math.round(left[1] * 100)
      || Math.round((scoredFantasy.get(right[0]) ?? 0) * 100) - Math.round((scoredFantasy.get(left[0]) ?? 0) * 100)
    );
    const trail: { number: number; points: number; average: number; place: number; otherName: string | null; otherPoints: number | null }[] = [];
    /** Le proprie giornate che contano in classifica: la coppa si vede ma non fa media. */
    let myRounds = 0;
    for (const week of scored) {
      const mode = weekScoreMode(settings.rules, Number(week.number));
      const weekPoints = new Map(teamIds.map((teamId) => [teamId, fantasy.get(`${teamId}:${week.id}`) ?? 0]));
      // I punti di classifica della giornata: i fantapunti, oppure quelli dello scontro diretto.
      // Negli scontri contano anche i punti di chi nel frattempo è uscito.
      const duelPoints = new Map(weekPoints);
      for (const teamId of calendarTeams(settings.rules.h2h, [])) {
        const known = fantasy.get(`${teamId}:${week.id}`);
        if (known !== undefined) duelPoints.set(teamId, known);
      }
      const awarded = mode === "head_to_head"
        ? headToHeadPoints(teamIds, Number(week.number), duelPoints, settings.rules.goalBands, settings.rules.h2h)
        : weekPoints;
      for (const teamId of teamIds) {
        if (!inRanking(week)) break;
        const gained = weekGain(entryContext, entries.fielded, teamId, numbered(week), (id) => awarded.get(id) ?? 0);
        totals.set(teamId, (totals.get(teamId) ?? 0) + gained);
        const entry = lateEntryOf(entryContext, teamId);
        if (hasHeadToHead(settings.rules) && (entry === null || (Number(week.number) >= entry && entries.fielded.has(`${teamId}:${week.id}`)))) {
          scoredFantasy.set(teamId, (scoredFantasy.get(teamId) ?? 0) + (weekPoints.get(teamId) ?? 0));
        }
      }
      // Le giornate prima del proprio ingresso non compaiono tra quelle giocate.
      if (myTeamId && (myEntry === null || Number(week.number) >= myEntry)) {
        const mine = weekPoints.get(myTeamId) ?? 0;
        const sum = [...weekPoints.values()].reduce((acc, value) => acc + value, 0);
        const weekAverage = presentAverage(entryContext, Number(week.number), (id) => weekPoints.get(id) ?? 0)
          ?? (teamIds.length ? sum / teamIds.length : 0);
        if (inRanking(week)) {
          myReal += weekGain(entryContext, entries.fielded, myTeamId, numbered(week), (id) => awarded.get(id) ?? 0);
          myRounds += 1;
        }
        const ordered = [...totals.entries()].sort(byStanding);
        const spot = ordered.findIndex(([teamId]) => teamId === myTeamId);
        let otherName: string | null = null;
        let otherPoints: number | null = null;
        if (mode === "head_to_head") {
          const { pairs, alone } = headToHeadPairings(teamIds, Number(week.number), settings.rules.h2h);
          if (alone.includes(myTeamId)) {
            otherName = Number(week.number) >= settings.rules.h2h.since ? AVERAGE_RIVAL : "Riposo";
            otherPoints = averageRival(myTeamId, teamIds, Number(week.number), duelPoints, settings.rules.h2h);
          }
          const pair = pairs.find((item) => item.home === myTeamId || item.away === myTeamId);
          if (pair) {
            const otherId = pair.home === myTeamId ? pair.away : pair.home;
            otherName = teams.find((item) => item.id === otherId)?.name ?? "Avversario";
            otherPoints = Math.round((duelPoints.get(otherId) ?? settings.rules.h2h.gone[otherId]?.[String(week.number)] ?? 0) * 100) / 100;
          }
        }
        trail.push({
          number: Number(week.number),
          points: Math.round(mine * 100) / 100,
          average: Math.round(weekAverage * 100) / 100,
          place: spot + 1,
          otherName,
          otherPoints,
        });
      }
    }
    const ranking = [...totals.entries()].sort((left, right) => byStanding(left, right) || left[0].localeCompare(right[0]));
    // Senza giornate giocate non c'è ancora una classifica.
    const place = myTeamId && counted.length > 0 ? ranking.findIndex(([teamId]) => teamId === myTeamId) : -1;
    const { live, upcoming } = currentRounds(ownWeeks, Date.now(), matchState);
    const shown = live ?? upcoming;
    let nextLabel: string | null = upcoming ? `Prossima: giornata ${upcoming.number}` : null;
    let nextRival: string | null = null;
    if (shown && myTeamId && weekScoreMode(settings.rules, Number(shown.number)) === "head_to_head") {
      const { pairs, alone } = headToHeadPairings(teamIds, Number(shown.number), settings.rules.h2h);
      if (alone.includes(myTeamId)) {
        const versusAverage = Number(shown.number) >= settings.rules.h2h.since;
        nextRival = versusAverage ? AVERAGE_RIVAL : "Riposo";
        nextLabel = versusAverage ? `Giornata ${shown.number} contro la media` : `Giornata ${shown.number}: riposo`;
      }
      const pair = pairs.find((item) => item.home === myTeamId || item.away === myTeamId);
      if (pair) {
        const opponentId = pair.home === myTeamId ? pair.away : pair.home;
        const opponent = teams.find((item) => item.id === opponentId)?.name ?? "Avversario";
        nextRival = opponent;
        nextLabel = `Giornata ${shown.number} contro ${opponent}`;
      }
    }
    // Il tabellone si conosce quando è fissato; il sorteggio anche prima che il server lo scriva,
    // perché è sempre lo stesso: basta che le formazioni della prima giornata siano chiuse.
    let cupSeeds = settings.rules.cup.seeds;
    const cupStarted = ownWeeks.some((week) => Number(week.number) >= settings.range.from
      && (week.status === "locked" || week.status === "scored" || week.status === "final" || Date.parse(week.deadline_at) <= Date.now()));
    if (cupSeeds.length === 0 && cupStarted && teamIds.length >= 2 && isDirectCup(settings.rules)) cupSeeds = drawTeams(leagueId, teamIds);
    const cupRange = cupSeeds.length > 0 ? cupWindow(settings.rules, settings.range) : null;
    const settledByNumber = new Map(scored.map((week) => [Number(week.number), week.id]));
    const bracket = cupRange ? buildCupBracket({
      seeds: cupSeeds,
      from: cupRange.from,
      to: cupRange.to,
      isSettled: (matchday) => settledByNumber.has(matchday),
      pointsOf: (teamId, matchday) => {
        const weekId = settledByNumber.get(matchday);
        if (!weekId) return null;
        return fantasy.get(`${teamId}:${weekId}`) ?? settings.rules.cup.gone[teamId]?.[String(matchday)] ?? 0;
      },
      forfeits: cupForfeits(new Set(teamIds), settings.rules.cup.out),
      drawn: isDirectCup(settings.rules),
    }) : null;
    const isMine = (slot: CupSlot) => slot !== null && slot !== "tbd" && slot.teamId === myTeamId;
    if (shown && myTeamId && !inRanking(shown) && bracket) {
      const round = bracket.rounds.find((item) => item.matchdays.includes(Number(shown.number)));
      const match = round?.matches.find((item) => isMine(item.home) || isMine(item.away));
      const other = match ? (isMine(match.home) ? match.away : match.home) : null;
      if (round && match && other && other !== "tbd") {
        nextRival = teams.find((item) => item.id === other.teamId)?.name ?? "Avversario";
        nextLabel = `Coppa, ${round.name.toLowerCase()}: contro ${nextRival}`;
      } else if (round) {
        nextLabel = match ? `Coppa, ${round.name.toLowerCase()}: passi il turno senza giocare` : `Giornata ${shown.number}: coppa, non sei in gara`;
      }
    }
    let knockout: HomeLeagueCard["knockout"] = null;
    if (isDirectCup(settings.rules)) {
      if (!bracket) {
        knockout = { status: "In attesa", turn: `G${settings.range.from}`, teams: teamIds.length };
      } else {
        const mine = bracket.rounds.flatMap((round) => round.matches.filter((match) => isMine(match.home) || isMine(match.away))).at(-1);
        const lost = Boolean(mine?.winner && mine.winner.teamId !== myTeamId);
        const open = bracket.rounds.find((round) => !round.settled);
        knockout = {
          status: bracket.champion && bracket.champion.teamId === myTeamId ? "Campione" : !mine ? "Fuori" : lost ? "Eliminata" : "In gara",
          turn: bracket.champion || !open ? "Finita" : shortRound(open.name),
          teams: cupSeeds.length,
        };
      }
    }
    const bands = settings.rules.goalBands;
    const goalsOf = (row: { points: number; otherPoints: number | null }) => (
      row.otherPoints === null || bands.length === 0
        ? { goals: null, otherGoals: null }
        : { goals: fantapuntiToGoals(row.points, bands), otherGoals: fantapuntiToGoals(row.otherPoints, bands) }
    );
    const total = place >= 0 ? Math.round((totals.get(myTeamId as string) ?? 0) * 100) / 100 : null;
    const rank = place >= 0 ? place + 1 : null;
    const last = trail.at(-1) ?? null;
    const before = trail.at(-2) ?? null;
    const insights = storyOf(rank, total, trail, last, before);
    return {
      id: leagueId,
      name: leagueName,
      format: settings.rules.format,
      rank,
      total,
      played: myTeamId ? myRounds : counted.length,
      nextLabel,
      nextRival,
      waitingStart: false,
      nextCup: Boolean(shown && !inRanking(shown)),
      knockout,
      liveRound: live ? Number(live.number) : null,
      nextRound: upcoming && matchState.withMatches.has(Number(upcoming.number)) ? Number(upcoming.number) : null,
      average: total != null && myRounds > 0 ? Math.round((myReal / myRounds) * 100) / 100 : null,
      lastRound: last ? { number: last.number, points: last.points, average: last.average, otherName: last.otherName, otherPoints: last.otherPoints, ...goalsOf(last) } : null,
      recent: trail.slice(-5).map((row) => ({
        number: row.number,
        points: row.points,
        average: row.average,
        tone: roundTone(row.points, row.average),
        otherPoints: row.otherPoints,
        ...goalsOf(row),
      })),
      insights,
    };
  } catch (error) {
    void reportError("Home: riquadro di una lega", error);
    return empty;
  }
}

/** Il nome del turno in una casella stretta. */
function shortRound(name: string) {
  return name.replace(" di finale", "").replace("Turno preliminare", "Preliminare").replace("Trentaduesimi", "32esimi").replace("Sedicesimi", "16esimi");
}

function pointsText(value: number) {
  return value.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

function roundTone(points: number, average: number): "up" | "mid" | "down" {
  if (Math.abs(points - average) < 1) return "mid";
  return points > average ? "up" : "down";
}

function storyOf(
  rank: number | null,
  total: number | null,
  trail: { number: number; points: number; average: number; place: number }[],
  last: { number: number; points: number; average: number; place: number } | null,
  before: { place: number } | null,
): HomeInsight[] {
  const lines: HomeInsight[] = [];
  if (rank != null && total != null) lines.push({ badge: "Classifica", tone: "rank", text: `Sei ${rank}° con ${pointsText(total)} punti.` });
  if (last && before && last.place < before.place) {
    const gained = before.place - last.place;
    lines.push({ badge: "Salita", tone: "up", text: `Nell'ultima giornata hai guadagnato ${gained} posizion${gained === 1 ? "e" : "i"}.` });
  } else if (last && before && last.place > before.place) {
    const lost = last.place - before.place;
    lines.push({ badge: "Discesa", tone: "down", text: `Nell'ultima giornata hai perso ${lost} posizion${lost === 1 ? "e" : "i"}.` });
  }
  if (last) {
    const tone = roundTone(last.points, last.average);
    const relation = tone === "up" ? "sopra la media" : tone === "down" ? "sotto la media" : "in linea con la media";
    lines.push({
      badge: tone === "up" ? "Sopra" : tone === "down" ? "Sotto" : "In media",
      tone,
      text: `Giornata ${last.number}: ${pointsText(last.points)} punti, ${relation} di giornata (${pointsText(last.average)}).`,
    });
  }
  if (trail.length >= 2) {
    const peak = trail.reduce((best, row) => row.points > best.points ? row : best, trail[0]);
    lines.push({ badge: "Picco", tone: "peak", text: `Il picco recente è ${pointsText(peak.points)} punti, giornata ${peak.number}.` });
  }
  return lines.slice(0, 4);
}
