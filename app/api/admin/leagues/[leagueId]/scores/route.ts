import { NextResponse } from "next/server";
import { loadLeagueWeekPoints } from "@/lib/server/admin-leagues";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";

type RouteContext = { params: Promise<{ leagueId: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    const { leagueId } = await context.params;
    const gameweekId = new URL(request.url).searchParams.get("gameweekId") ?? "";
    if (!gameweekId) return NextResponse.json({ error: "Manca la giornata." }, { status: 400 });
    return NextResponse.json(await loadLeagueWeekPoints(leagueId, gameweekId));
  } catch (error) {
    return apiError("API /api/admin/leagues/[leagueId]/scores (GET)", error);
  }
}
