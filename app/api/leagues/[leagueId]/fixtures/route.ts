import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { loadH2hFixtures } from "@/lib/server/h2h-fixtures";
import { requireSessionUser } from "@/lib/server/session";

type RouteContext = { params: Promise<{ leagueId: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    const { leagueId } = await context.params;
    const matchday = Number(new URL(request.url).searchParams.get("matchday"));
    if (!Number.isInteger(matchday) || matchday < 1) return NextResponse.json({ error: "Serve la giornata." }, { status: 400 });
    return NextResponse.json(await loadH2hFixtures(user.id, leagueId, matchday));
  } catch (error) {
    return apiError("API /api/leagues/[leagueId]/fixtures (GET)", error);
  }
}
