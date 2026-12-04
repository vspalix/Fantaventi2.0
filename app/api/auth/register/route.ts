import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { registerAccount, type RegistrationInput } from "@/lib/server/register-account";
import { reportError } from "@/lib/server/error-report";
import { recordInvite } from "@/lib/server/survivor/service";
import { SURVIVOR_INVITE_COOKIE, survivorInviteCode } from "@/lib/survivor/invite";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  try {
    if (!hasServiceSupabaseEnv()) {
      return NextResponse.json({ error: "Configura Supabase prima di registrare un account." }, { status: 409 });
    }
    const body = (await request.json()) as RegistrationInput;
    const { email, userId } = await registerAccount(body);
    // L'invito a FantaSurvivor non deve mai far fallire una registrazione riuscita.
    const code = survivorInviteCode((await cookies()).get(SURVIVOR_INVITE_COOKIE)?.value);
    if (code) await recordInvite(userId, code).catch((error: unknown) => reportError("FantaSurvivor: invito alla registrazione", error));
    const response = NextResponse.json({ email }, { status: 201 });
    if (code) response.cookies.delete(SURVIVOR_INVITE_COOKIE);
    return response;
  } catch (error) {
    return apiError("API /api/auth/register (POST)", error);
  }
}
