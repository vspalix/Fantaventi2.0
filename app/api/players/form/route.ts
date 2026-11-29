import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { loadPlayerForm } from "@/lib/server/player-form";
import { requireSessionUser } from "@/lib/server/session";

export async function GET() {
  try {
    assertServiceEnv();
    await requireSessionUser();
    return NextResponse.json(await loadPlayerForm());
  } catch (error) {
    return apiError("API /api/players/form (GET)", error);
  }
}
