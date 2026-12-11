import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { writeAdminAudit } from "@/lib/server/audit";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";
import { readSurvivorAlerts, setSurvivorAlerts } from "@/lib/server/platform-settings";
import { competitionOf } from "@/lib/survivor/competition";

export async function GET(request: Request) {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    const competition = competitionOf(new URL(request.url).searchParams.get("game"));
    return NextResponse.json(await readSurvivorAlerts(competition));
  } catch (error) {
    return apiError("API /api/admin/survivor-alerts (GET)", error);
  }
}

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const admin = await requireSuperAdmin();
    const body = (await request.json()) as { game?: string };
    const competition = competitionOf(body.game);
    const saved = await setSurvivorAlerts(admin.id, competition, body);
    await writeAdminAudit(admin.id, { action: "games.alerts", targetType: "platform", detail: { competition, enabled: saved.enabled, leadMinutes: saved.leadMinutes, lastCall: saved.lastCall } });
    return NextResponse.json(saved);
  } catch (error) {
    return apiError("API /api/admin/survivor-alerts (POST)", error);
  }
}
