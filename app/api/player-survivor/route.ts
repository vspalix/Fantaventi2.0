import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { assertWritesOpen } from "@/lib/server/maintenance";
import { isSuperAdmin } from "@/lib/server/platform-role";
import { enter, playerScreen, savePicks } from "@/lib/server/player-survivor/service";
import { requireSessionUser } from "@/lib/server/session";
import type { Choice } from "@/lib/player-survivor/rules";

export async function GET(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    const wanted = new URL(request.url).searchParams.get("torneo");
    return NextResponse.json(await playerScreen(user.id, await isSuperAdmin(user.id), wanted));
  } catch (error) {
    return apiError("API /api/player-survivor (GET)", error);
  }
}

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    await assertWritesOpen();
    const superAdmin = await isSuperAdmin(user.id);
    const body = await request.json() as { action?: string; tournamentId?: string; choices?: Choice[] };
    const tournamentId = body.tournamentId ?? "";
    if (body.action === "enter") await enter(user.id, superAdmin, tournamentId);
    else if (body.action === "pick") {
      const choices = Array.isArray(body.choices) ? body.choices.slice(0, 4).map((item) => ({ slot: Number(item?.slot), playerId: String(item?.playerId) })) : [];
      await savePicks(user.id, superAdmin, tournamentId, choices);
    } else return NextResponse.json({ error: "Azione non prevista." }, { status: 400 });
    return NextResponse.json(await playerScreen(user.id, superAdmin, tournamentId));
  } catch (error) {
    return apiError("API /api/player-survivor (POST)", error);
  }
}
