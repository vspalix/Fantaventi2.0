import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { writeAdminAudit } from "@/lib/server/audit";
import { assertServiceEnv } from "@/lib/server/catalog";
import { championshipState, reopenChampionship, startChampionship } from "@/lib/server/league-start";
import { requireSessionUser } from "@/lib/server/session";

type RouteContext = { params: Promise<{ leagueId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    const { leagueId } = await context.params;
    return NextResponse.json(await championshipState(user.id, leagueId));
  } catch (error) {
    return apiError("API /api/leagues/[leagueId]/start (GET)", error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    const { leagueId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { action?: string };
    if (body.action !== "start" && body.action !== "reopen") {
      return NextResponse.json({ error: "Richiesta non valida." }, { status: 400 });
    }
    const detail = body.action === "start"
      ? await startChampionship(user.id, leagueId)
      : await reopenChampionship(user.id, leagueId);
    await writeAdminAudit(user.id, {
      action: body.action === "start" ? "league.start" : "league.reopen",
      targetType: "league",
      targetId: leagueId,
      detail: detail ?? {},
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError("API /api/leagues/[leagueId]/start (POST)", error);
  }
}
