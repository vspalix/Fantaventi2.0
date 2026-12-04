import { NextResponse } from "next/server";
import { GAME_COOKIE } from "@/lib/game-choice";
import { SURVIVOR_INVITE_COOKIE, survivorInviteCode } from "@/lib/survivor/invite";

/** Il link d'invito: ricorda chi invita e porta diritto in FantaSurvivor. */
export async function GET(request: Request, context: { params: Promise<{ code: string }> }) {
  const code = survivorInviteCode((await context.params).code);
  const response = NextResponse.redirect(new URL("/survivor", request.url));
  const options = { path: "/", sameSite: "lax" as const };
  response.cookies.set(GAME_COOKIE, "survivor", { ...options, maxAge: 60 * 60 * 24 * 365 });
  if (code) response.cookies.set(SURVIVOR_INVITE_COOKIE, code, { ...options, maxAge: 60 * 60 * 24 * 14 });
  return response;
}
