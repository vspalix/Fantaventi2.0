import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { writeAdminAudit } from "@/lib/server/audit";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";
import { readGameFee, setGameFee, readGamePay, readHiddenGames, readTelegramGroup, setGamePay, setHiddenGames, setTelegramGroup } from "@/lib/server/platform-settings";
import { competitionOf } from "@/lib/survivor/competition";
import type { GameId } from "@/lib/games";

async function state() {
  return { hidden: await readHiddenGames(), pay: { "serie-a": await readGamePay("serie-a"), premier: await readGamePay("premier") }, telegram: await readTelegramGroup(), fee: { "serie-a": await readGameFee("serie-a"), premier: await readGameFee("premier") } };
}

export async function GET() {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    return NextResponse.json(await state());
  } catch (error) {
    return apiError("API /api/admin/games (GET)", error);
  }
}

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const admin = await requireSuperAdmin();
    const body = (await request.json()) as { hidden?: GameId[]; game?: string; paypalUrl?: string; bank?: string; telegramUrl?: string; fee?: string };
    if (body.hidden !== undefined) {
      const hidden = await setHiddenGames(admin.id, body.hidden);
      await writeAdminAudit(admin.id, { action: "games.visibility", targetType: "platform", detail: { hidden } });
    }
    if (body.paypalUrl !== undefined || body.bank !== undefined) {
      const competition = competitionOf(body.game);
      await setGamePay(admin.id, competition, { paypalUrl: body.paypalUrl, bank: body.bank });
      await writeAdminAudit(admin.id, { action: "games.pay", targetType: "platform", detail: { competition, paypal: body.paypalUrl !== undefined, bank: body.bank !== undefined } });
    }
    if (body.fee !== undefined) {
      const competition = competitionOf(body.game);
      await setGameFee(admin.id, competition, body.fee);
      await writeAdminAudit(admin.id, { action: "games.pay", targetType: "platform", detail: { competition, fee: body.fee } });
    }
    if (body.telegramUrl !== undefined) {
      await setTelegramGroup(admin.id, body.telegramUrl);
      await writeAdminAudit(admin.id, { action: "games.telegram", targetType: "platform", detail: {} });
    }
    return NextResponse.json(await state());
  } catch (error) {
    return apiError("API /api/admin/games (POST)", error);
  }
}
