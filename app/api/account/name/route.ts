import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { saveName } from "@/lib/server/player-name";
import { requireSessionUser } from "@/lib/server/session";

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    await saveName(user.id, await request.json() as { firstName?: unknown; lastName?: unknown });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError("API /api/account/name (POST)", error);
  }
}
