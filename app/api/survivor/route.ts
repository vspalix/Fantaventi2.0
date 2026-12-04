import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { assertWritesOpen } from "@/lib/server/maintenance";
import { requireSessionUser } from "@/lib/server/session";
import { addSecondPath, enterTournament, playerScreen, savePick } from "@/lib/server/survivor/service";

export async function GET(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    return NextResponse.json(await playerScreen(user.id, new URL(request.url).searchParams.get("torneo")));
  } catch (error) {
    return apiError("API /api/survivor (GET)", error);
  }
}

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    await assertWritesOpen();
    const body = await request.json() as { action?: string; tournamentId?: string; pathId?: string; clubId?: string };
    const tournamentId = body.tournamentId ?? "";
    if (body.action === "enter") await enterTournament(user.id, tournamentId);
    else if (body.action === "addPath") await addSecondPath(user.id, tournamentId);
    else if (body.action === "pick") await savePick(user.id, tournamentId, body.pathId ?? "", body.clubId ?? "");
    else return NextResponse.json({ error: "Azione non prevista." }, { status: 400 });
    return NextResponse.json(await playerScreen(user.id, tournamentId));
  } catch (error) {
    return apiError("API /api/survivor (POST)", error);
  }
}
