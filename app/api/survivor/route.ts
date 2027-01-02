import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { assertWritesOpen } from "@/lib/server/maintenance";
import { requireSessionUser } from "@/lib/server/session";
import { addSecondPath, claimPayment, claimRebuy, enterTournament, playerBoard, playerPathHistory, playerScreen, savePick } from "@/lib/server/survivor/service";
import { requestAmbassador } from "@/lib/server/survivor/ambassador";
import { WRITE_COOKIE, writeMark } from "@/lib/survivor/write-mark";

export async function GET(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    const query = new URL(request.url).searchParams;
    const torneo = query.get("torneo");
    const since = writeMark((await cookies()).get(WRITE_COOKIE)?.value);
    // Solo il tabellone: un turno passato, o l'aggiornamento mentre si gioca.
    if (query.has("percorso")) {
      return NextResponse.json({ history: await playerPathHistory(user.id, torneo ?? "", query.get("percorso") ?? "", Date.now(), since) });
    }
    if (query.has("tabellone")) {
      return NextResponse.json({ board: await playerBoard(user.id, torneo ?? "", Number(query.get("turno")) || null, Date.now(), since) });
    }
    return NextResponse.json(await playerScreen(user.id, torneo, Date.now(), "serie-a", since));
  } catch (error) {
    return apiError("API /api/survivor (GET)", error);
  }
}

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    await assertWritesOpen();
    const body = await request.json() as { action?: string; tournamentId?: string; pathId?: string; clubId?: string; code?: string; firstName?: string; lastName?: string; phone?: string };
    const tournamentId = body.tournamentId ?? "";
    if (body.action === "enter") await enterTournament(user.id, tournamentId, Date.now(), typeof body.code === "string" ? body.code : null);
    else if (body.action === "addPath") await addSecondPath(user.id, tournamentId);
    else if (body.action === "paid") await claimPayment(user.id, tournamentId, body.pathId ?? "");
    else if (body.action === "rebuy") await claimRebuy(user.id, tournamentId, body.pathId ?? "");
    else if (body.action === "pick") await savePick(user.id, tournamentId, body.pathId ?? "", body.clubId ?? "");
    else if (body.action === "ambassador") await requestAmbassador(user.id, tournamentId, body);
    else return await apiError("API /api/survivor (POST)", Object.assign(new Error("Azione non prevista."), { status: 400 }));
    const saved = Date.now();
    const response = NextResponse.json(await playerScreen(user.id, tournamentId, saved, "serie-a", saved - 1));
    response.cookies.set(WRITE_COOKIE, String(saved), { maxAge: 60, path: "/", sameSite: "lax", httpOnly: true });
    return response;
  } catch (error) {
    return apiError("API /api/survivor (POST)", error);
  }
}
