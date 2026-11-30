import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { loadLiveCenter } from "@/lib/server/live-center";
import { getLeagueDetail } from "@/lib/server/leagues";
import { withReadMemo } from "@/lib/server/read-memo";
import { requireSessionUser } from "@/lib/server/session";

type RouteContext = { params: Promise<{ leagueId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    const { leagueId } = await context.params;
    const live = await withReadMemo(async () => loadLiveCenter(await getLeagueDetail(user.id, leagueId), user.id));
    return NextResponse.json({ live });
  } catch (error) {
    return apiError("API /api/leagues/[leagueId]/live (GET)", error);
  }
}
