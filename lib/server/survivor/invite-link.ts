// Apre un link d'invito: ricorda il codice e porta alla pagina del gioco.
import { NextResponse } from "next/server";
import { GAME_COOKIE } from "@/lib/game-choice";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { cleanLinkCode, friendCookie, FRIEND_MAX_AGE } from "@/lib/survivor/invite";

export function openFriendInvite(request: Request, competition: Competition, raw: string) {
  const game = COMPETITIONS[competition];
  const response = NextResponse.redirect(new URL(game.path, request.url));
  response.cookies.set(GAME_COOKIE, game.game, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  const code = cleanLinkCode(raw);
  // Non dà permessi: il codice si controlla quando si entra nel torneo.
  if (code) response.cookies.set(friendCookie(competition), code, { path: "/", sameSite: "lax", maxAge: FRIEND_MAX_AGE, httpOnly: true });
  return response;
}
