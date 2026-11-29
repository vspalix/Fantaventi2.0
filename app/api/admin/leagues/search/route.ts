import { NextResponse } from "next/server";
import { searchLeaguesByPeople } from "@/lib/server/admin-leagues";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";

export async function GET(request: Request) {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    const query = new URL(request.url).searchParams.get("q") ?? "";
    return NextResponse.json({ found: await searchLeaguesByPeople(query) });
  } catch (error) {
    return apiError("API /api/admin/leagues/search (GET)", error);
  }
}
