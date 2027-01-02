import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { GAME_COOKIE } from "@/lib/game-choice";
import { INVITE_COOKIE, normalizeInviteCode, safeJoinPath } from "@/lib/invite";
import { cleanVenueCode, VENUE_COOKIE, VENUE_MAX_AGE } from "@/lib/survivor/venue";

export async function proxy(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);
  let response = NextResponse.next({ request: { headers: requestHeaders } });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    rememberInvite(request, response);
    return response;
  }
  // Le route API verificano la sessione da sole. Un secondo refresh sullo stesso
  // token la invalida e il laboratorio torna sulla schermata Entra.
  if (request.nextUrl.pathname.startsWith("/api/")) {
    rememberInvite(request, response);
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request: { headers: requestHeaders } });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  // Qui la sessione viene solo rinnovata quando sta per scadere, senza interrogare Supabase
  // a ogni passaggio. L'esito non concede alcun accesso: chi è l'utente lo verificano
  // le pagine e le API con getUser().
  await supabase.auth.getSession();
  rememberInvite(request, response);
  return response;
}

function rememberInvite(request: NextRequest, response: NextResponse) {
  // Chi inquadra il QR di un locale: il codice resta per quando entra in un gioco.
  const venue = request.nextUrl.pathname.startsWith("/qr/") ? cleanVenueCode(request.nextUrl.pathname.slice(4)) : null;
  if (venue) response.cookies.set(VENUE_COOKIE, venue, { path: "/", maxAge: VENUE_MAX_AGE, sameSite: "lax", httpOnly: true });
  const fromJoin = request.nextUrl.pathname === "/join" ? request.nextUrl.searchParams.get("code") : null;
  const nextPath = safeJoinPath(request.nextUrl.searchParams.get("next"));
  const fromNext = nextPath ? new URLSearchParams(nextPath.slice(nextPath.indexOf("?") + 1)).get("code") : null;
  const code = normalizeInviteCode(fromJoin) ?? normalizeInviteCode(fromNext);
  if (!code) return;
  // Chi arriva da un invito FantaVenti va diritto lì.
  response.cookies.set(GAME_COOKIE, "fantaventi", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  response.cookies.set(INVITE_COOKIE, code, { path: "/", maxAge: 60 * 60 * 24 * 14, sameSite: "lax" });
}

export const config = {
  // Le immagini e i file fissi non hanno bisogno della sessione: al primo ingresso sono più di quaranta,
  // e ogni passaggio di qui è un avvio in più su Vercel.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico$|api/club-logo/|api/announcement-image/|brand/|icons/|apple-touch-icon\\.png$|og\\.png$|sw\\.js$|manifest\\.webmanifest$|robots\\.txt$).*)"],
};
