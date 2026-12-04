import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { loadAudience, loadRecipients, sendMessage } from "@/lib/server/messages";
import { requireSuperAdmin } from "@/lib/server/platform-role";

export async function GET(request: Request) {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    const query = new URL(request.url).searchParams;
    if (query.has("persone")) return NextResponse.json(await loadRecipients());
    const leagueId = query.get("leagueId") || null;
    return NextResponse.json(await loadAudience(leagueId));
  } catch (error) {
    return apiError("API /api/admin/messages (GET)", error);
  }
}

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSuperAdmin();
    return NextResponse.json(await sendMessage(await request.json(), { id: user.id, email: user.email ?? null }));
  } catch (error) {
    return apiError("API /api/admin/messages (POST)", error);
  }
}
