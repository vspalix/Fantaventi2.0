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

/** Come writeAdminAudit, ma se la riga non si scrive lancia: per le azioni che non devono partire senza traccia. */
export async function writeAdminAuditOrThrow(adminId: string, input: AuditInput) {
  const admin = createAdminSupabase();
  const inserted = await admin.from("admin_audit_logs").insert({
    admin_id: adminId,
    action: input.action,
    target_type: input.targetType ?? null,
    target_id: input.targetId ?? null,
    detail: input.detail ?? {},
  });
  if (inserted.error) throw new Error(`Registro azioni non scrivibile: ${inserted.error.message}`);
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
  const listed = await admin
    .from("admin_audit_logs")
    .select("id, admin_id, action, target_type, target_id, detail, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (listed.error) {
    if (missingTable(listed.error.message)) return { rows: [], ready: false };
    throw new Error(listed.error.message);
  }

  const ids = [...new Set((listed.data ?? []).map((row) => row.admin_id as string))];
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

  return {
    ready: true,
    rows: (listed.data ?? []).map((row, position) => ({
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
    })),
  };
}
