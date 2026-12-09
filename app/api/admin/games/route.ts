import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { writeAdminAudit } from "@/lib/server/audit";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";
import { readHiddenGames, readSurvivorPayEmail, setHiddenGames, setSurvivorPayEmail } from "@/lib/server/platform-settings";
import type { GameId } from "@/lib/games";

export async function GET() {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    return NextResponse.json({ hidden: await readHiddenGames(), payEmail: await readSurvivorPayEmail() });
  } catch (error) {
    return apiError("API /api/admin/games (GET)", error);
  }
}

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const admin = await requireSuperAdmin();
    const body = (await request.json()) as { hidden?: GameId[]; payEmail?: string };
    if (body.hidden !== undefined) {
      const hidden = await setHiddenGames(admin.id, body.hidden);
      await writeAdminAudit(admin.id, { action: "games.visibility", targetType: "platform", detail: { hidden } });
    }
    if (body.payEmail !== undefined) {
      const email = await setSurvivorPayEmail(admin.id, body.payEmail);
      await writeAdminAudit(admin.id, { action: "games.pay_email", targetType: "platform", detail: { set: email !== "" } });
    }
    return NextResponse.json({ hidden: await readHiddenGames(), payEmail: await readSurvivorPayEmail() });
  } catch (error) {
    return apiError("API /api/admin/games (POST)", error);
  }
}
