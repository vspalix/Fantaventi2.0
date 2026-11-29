import { NextResponse } from "next/server";
import { loadLineupDraft } from "@/lib/server/admin-leagues";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";

type RouteContext = { params: Promise<{ leagueId: string }> };

/** La formazione da cui partire per inserirne una al posto del giocatore. Solo lettura. */
export async function GET(request: Request, context: RouteContext) {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    const { leagueId } = await context.params;
    const query = new URL(request.url).searchParams;
    const teamId = query.get("teamId") ?? "";
    const gameweekId = query.get("gameweekId") ?? "";
    if (!teamId || !gameweekId) return NextResponse.json({ error: "Servono squadra e giornata." }, { status: 400 });
    return NextResponse.json(await loadLineupDraft(leagueId, teamId, gameweekId));
  } catch (error) {
    return apiError("API /api/admin/leagues/[leagueId]/lineup (GET)", error);
  }
}
