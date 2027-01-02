import { NextResponse } from "next/server";
import { cleanLanguage } from "@/lib/i18n/language";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { saveLanguage } from "@/lib/server/language";
import { requireSessionUser } from "@/lib/server/session";

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    const language = cleanLanguage(((await request.json()) as { language?: unknown }).language);
    if (!language) return NextResponse.json({ error: "Lingua non valida." }, { status: 400 });
    await saveLanguage(user.id, language);
    return NextResponse.json({ ok: true, language });
  } catch (error) {
    return apiError("API /api/account/language (POST)", error);
  }
}
