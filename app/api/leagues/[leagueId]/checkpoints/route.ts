import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { loadMyCheckpointHistory } from "@/lib/server/checkpoint-history";
import { requireSessionUser } from "@/lib/server/session";

/** Lo storico dei checkpoint della propria squadra, mostrato in «Squadra». */
export async function GET(
  _request: Request,
  context: { params: Promise<{ leagueId: string }> },
) {
  try {
    const user = await requireSessionUser();
    const { leagueId } = await context.params;
    return NextResponse.json(await loadMyCheckpointHistory(user.id, leagueId));
  } catch (error) {
    return apiError("API /api/leagues/[leagueId]/checkpoints (GET)", error);
  }
}
