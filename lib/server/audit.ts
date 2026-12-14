import { SURVIVOR_ADMIN_KINDS } from "@/lib/admin-audit-labels";
import { COMPETITIONS, competitionOf } from "@/lib/survivor/competition";
import { reportError } from "@/lib/server/error-report";
import { createAdminSupabase } from "@/lib/supabase/admin";

export type AuditInput = {
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  detail?: Record<string, unknown>;
};

function missingTable(message: string) {
  return /admin_audit_logs|schema cache|could not find|does not exist/i.test(message);
}

export async function writeAdminAudit(adminId: string, input: AuditInput) {
  try {
    const admin = createAdminSupabase();
    const inserted = await admin.from("admin_audit_logs").insert({
      admin_id: adminId,
      action: input.action,
      target_type: input.targetType ?? null,
      target_id: input.targetId ?? null,
      detail: input.detail ?? {},
    });
    if (inserted.error && !missingTable(inserted.error.message)) {
      void reportError("Registro delle azioni admin", new Error(inserted.error.message));
    }
  } catch (error) {
    void reportError("Registro delle azioni admin", error);
  }
}

export type AuditRow = {
  id: string;
  adminId: string;
  adminName: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  createdAt: string;
  detail: Record<string, unknown>;
  /** Il nome della lega o della persona su cui si è intervenuti, quando c'è ancora. */
  targetName: string | null;
};

export async function listAdminAudit(limit = 200): Promise<{ rows: AuditRow[]; ready: boolean }> {
  const admin = createAdminSupabase();
  const [listed, survivor] = await Promise.all([
    admin
      .from("admin_audit_logs")
      .select("id, admin_id, action, target_type, target_id, detail, created_at")
      .order("created_at", { ascending: false })
      .limit(limit),
    listSurvivorAudit(limit),
  ]);
  if (listed.error) {
    if (missingTable(listed.error.message)) return { rows: [], ready: false };
    throw new Error(listed.error.message);
  }

  const ids = [...new Set([...(listed.data ?? []).map((row) => row.admin_id as string), ...survivor.map((row) => row.adminId)])];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const profiles = await admin.from("profiles").select("id, display_name, email").in("id", ids);
    if (!profiles.error) {
      for (const profile of profiles.data ?? []) {
        const label = (profile.display_name as string | null) || (profile.email as string | null) || (profile.id as string);
        names.set(profile.id as string, label);
      }
    }
  }

  const leagueIds = [...new Set((listed.data ?? [])
    .filter((row) => row.target_type === "league" && row.target_id)
    .map((row) => row.target_id as string))];
  const leagueNames = new Map<string, string>();
  if (leagueIds.length > 0) {
    const leagues = await admin.from("private_leagues").select("id, name").in("id", leagueIds);
    if (!leagues.error) for (const league of leagues.data ?? []) leagueNames.set(league.id as string, league.name as string);
  }

  // Gli interventi sugli account mostrano la persona; le vecchie espulsioni salvano solo il codice della squadra.
  const userIds = [...new Set((listed.data ?? []).filter((row) => row.target_type === "user" && row.target_id).map((row) => row.target_id as string))];
  const userNames = new Map<string, string>();
  if (userIds.length > 0) {
    const targets = await admin.from("profiles").select("id, display_name").in("id", userIds);
    if (!targets.error) for (const target of targets.data ?? []) userNames.set(target.id as string, String(target.display_name ?? ""));
  }
  const details = (listed.data ?? []).map((row) => ({ ...((row.detail ?? {}) as Record<string, unknown>) }));
  const unnamed = details.filter((detail) => typeof detail.fantasyTeamId === "string" && !detail.teamName);
  if (unnamed.length > 0) {
    const teams = await admin.from("fantasy_teams").select("id, name").in("id", unnamed.map((detail) => detail.fantasyTeamId as string));
    if (!teams.error) {
      for (const detail of unnamed) {
        const team = (teams.data ?? []).find((row) => row.id === detail.fantasyTeamId);
        if (team) detail.teamName = String(team.name);
      }
    }
  }

  const own: AuditRow[] = (listed.data ?? []).map((row, position) => ({
      id: row.id as string,
      adminId: row.admin_id as string,
      adminName: names.get(row.admin_id as string) ?? (row.admin_id as string),
      action: row.action as string,
      targetType: (row.target_type as string | null) ?? null,
      targetId: (row.target_id as string | null) ?? null,
      createdAt: row.created_at as string,
      detail: details[position],
      targetName: row.target_type === "league"
        ? leagueNames.get(row.target_id as string) ?? null
        : row.target_type === "user" ? userNames.get(row.target_id as string) ?? null : null,
  }));
  for (const row of survivor) row.adminName = names.get(row.adminId) ?? row.adminId;
  const rows = [...own, ...survivor].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  return { ready: true, rows };
}

type SurvivorEvent = { id: number; tournament_id: string; path_id: string | null; actor_id: string; kind: string; detail: Record<string, unknown> | null; created_at: string };

/**
 * Le azioni degli admin in Survivor e Last Man Standing (pagato, escluso, rientro...):
 * il gioco le salva nella sua tabella, qui diventano righe del registro. Senza i tornei di prova.
 * Se la lettura non riesce il registro si vede lo stesso, e il guasto si segnala.
 */
async function listSurvivorAudit(limit: number): Promise<AuditRow[]> {
  try {
    const db = createAdminSupabase();
    const events = await db
      .from("survivor_events")
      .select("id, tournament_id, path_id, actor_id, kind, detail, created_at")
      .not("actor_id", "is", null)
      .in("kind", SURVIVOR_ADMIN_KINDS)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (events.error) throw new Error(events.error.message);
    const rows = (events.data ?? []) as SurvivorEvent[];
    if (rows.length === 0) return [];

    const tournamentIds = [...new Set(rows.map((row) => row.tournament_id))];
    const pathIds = [...new Set(rows.map((row) => row.path_id).filter((id): id is string => Boolean(id)))];
    const [tournaments, paths] = await Promise.all([
      db.from("survivor_tournaments").select("id, name, is_test, competition").in("id", tournamentIds),
      pathIds.length > 0 ? db.from("survivor_paths").select("id, slot, player_id").in("id", pathIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (tournaments.error) throw new Error(tournaments.error.message);
    if (paths.error) throw new Error(paths.error.message);

    const playerIds = [...new Set((paths.data ?? []).map((path) => path.player_id as string))];
    const players = playerIds.length > 0
      ? await db.from("survivor_players").select("id, user_id, nickname").in("id", playerIds)
      : { data: [], error: null };
    if (players.error) throw new Error(players.error.message);
    const userIds = [...new Set((players.data ?? []).map((player) => player.user_id as string | null).filter((id): id is string => Boolean(id)))];
    const profiles = userIds.length > 0
      ? await db.from("profiles").select("id, display_name").in("id", userIds)
      : { data: [], error: null };
    if (profiles.error) throw new Error(profiles.error.message);

    const tournamentOf = new Map((tournaments.data ?? []).map((row) => [row.id as string, row]));
    const profileName = new Map((profiles.data ?? []).map((row) => [row.id as string, String(row.display_name ?? "")]));
    const playerName = new Map((players.data ?? []).map((row) => [
      row.id as string,
      (row.user_id ? profileName.get(row.user_id as string) : null) || String(row.nickname ?? "") || "Giocatore",
    ]));
    const pathOf = new Map((paths.data ?? []).map((row) => [row.id as string, { slot: Number(row.slot), name: playerName.get(row.player_id as string) ?? "Giocatore" }]));

    return rows.flatMap((row) => {
      const tournament = tournamentOf.get(row.tournament_id);
      if (!tournament || tournament.is_test) return [];
      const game = COMPETITIONS[competitionOf(tournament.competition)].name;
      const path = row.path_id ? pathOf.get(row.path_id) : null;
      const name = String(tournament.name);
      const where = path ? `${path.name} (percorso ${path.slot}) · ${game}` : name === game ? game : `${game} · ${name}`;
      return [{
        id: `survivor-${row.id}`,
        adminId: row.actor_id,
        adminName: row.actor_id,
        action: `survivor.${row.kind}`,
        targetType: "survivor",
        targetId: row.path_id ?? row.tournament_id,
        createdAt: row.created_at,
        detail: row.detail ?? {},
        targetName: where,
      }];
    });
  } catch (error) {
    void reportError("Registro: azioni di Survivor e Last Man Standing", error);
    return [];
  }
}
