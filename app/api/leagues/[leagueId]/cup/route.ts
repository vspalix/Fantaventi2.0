import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { loadCupView } from "@/lib/server/cup-view";
import { requireSessionUser } from "@/lib/server/session";

type RouteContext = { params: Promise<{ leagueId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    const { leagueId } = await context.params;
    return NextResponse.json(await loadCupView(user.id, leagueId));
  } catch (error) {
    return apiError("API /api/leagues/[leagueId]/cup (GET)", error);
  }
}
