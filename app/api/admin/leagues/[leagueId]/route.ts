import { NextResponse } from "next/server";
import type { LeagueAction } from "@/lib/admin-leagues";
import { loadLeaguePage, runLeagueAction } from "@/lib/server/admin-leagues";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";

type RouteContext = { params: Promise<{ leagueId: string }> };

/** Un intervento su una sola lega; risponde con la scheda aggiornata. */
export async function POST(request: Request, context: RouteContext) {
  try {
    assertServiceEnv();
    const user = await requireSuperAdmin();
    const { leagueId } = await context.params;
    const action = (await request.json()) as LeagueAction;
    await runLeagueAction(user.id, leagueId, action);
    return NextResponse.json({ league: await loadLeaguePage(leagueId) });
  } catch (error) {
    return apiError("API /api/admin/leagues/[leagueId] (POST)", error);
  }
}
