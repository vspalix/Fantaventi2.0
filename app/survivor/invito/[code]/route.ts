import { NextResponse } from "next/server";
import { GAME_COOKIE } from "@/lib/game-choice";

/** I vecchi link d'invito portano in FantaSurvivor: oggi l'invito si fa con il codice. */
export async function GET(request: Request) {
  const response = NextResponse.redirect(new URL("/survivor", request.url));
  response.cookies.set(GAME_COOKIE, "survivor", { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  return response;
}
