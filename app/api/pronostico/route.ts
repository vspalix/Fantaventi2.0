import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { assertWritesOpen } from "@/lib/server/maintenance";
import { pronosticoFor, saveAnswer } from "@/lib/server/pronostico";
import { requireSessionUser } from "@/lib/server/session";

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    await assertWritesOpen();
    const body = await request.json() as { id?: string; choice?: string };
    const competition = await saveAnswer(user.id, String(body.id ?? ""), String(body.choice ?? ""));
    return NextResponse.json({ pronostico: await pronosticoFor(user.id, competition) });
  } catch (error) {
    return apiError("API /api/pronostico (POST)", error);
  }
}
