import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/AuthForm";
import { LanguageSwitch } from "@/components/i18n/LanguageSwitch";
import { SetupNotice } from "@/components/SetupNotice";
import { socialPreview } from "@/lib/social";
import { loadInvitePreview } from "@/lib/server/invite-preview";
import { INVITE_COOKIE, joinHref, normalizeInviteCode, safeJoinPath } from "@/lib/invite";
import { getT } from "@/lib/server/language";
import { getSessionUser } from "@/lib/server/session";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";
import { safeVenuePath } from "@/lib/survivor/venue";
import { GAME_HOMES, safeGamePath } from "@/lib/games";

type Query = Promise<{ next?: string; nuovo?: string; registrati?: string }>;

function inviteCodeOf(next: string | null) {
  return next ? normalizeInviteCode(new URLSearchParams(next.slice(next.indexOf("?") + 1)).get("code")) : null;
}

/** L'anteprima di un link d'invito (per esempio su WhatsApp) dice a quale lega si è invitati. */
export async function generateMetadata({ searchParams }: { searchParams: Query }): Promise<Metadata> {
  const invite = await loadInvitePreview(inviteCodeOf(safeJoinPath((await searchParams).next)));
  if (!invite) return { title: (await getT())("Accedi", "Sign in") };
  const title = invite.closed ? `La lega «${invite.name}»` : `Ti hanno invitato nella lega «${invite.name}»`;
  const description = "Fantacalcio gratuito tra amici: 20 calciatori, uno per ogni club di Serie A.";
  return { title: `${title} · Kickoff Community`, description, openGraph: socialPreview(title, description) };
}

export default async function AccessPage({ searchParams }: { searchParams: Query }) {
  const query = await searchParams;
  const next = safeJoinPath(query.next);
  const cookieCode = normalizeInviteCode((await cookies()).get(INVITE_COOKIE)?.value);
  if (hasPublicSupabaseEnv() && await getSessionUser()) redirect(next ?? safeVenuePath(query.next) ?? safeGamePath(query.next) ?? (cookieCode ? joinHref(cookieCode) : "/"));
  const [invite, t] = await Promise.all([loadInvitePreview(inviteCodeOf(next)), getT()]);
  return (
    <section className="stack" style={{ maxWidth: 480 }}>
      <img className="brand-logo" src="/brand/logo.svg" alt="Kickoff Community" />
      <LanguageSwitch />
      {invite ? (
        <div className="card invite-card">
          <p className="small muted">{t("Hai un invito", "You have an invite")}</p>
          <h2>{invite.name}</h2>
          {invite.closed ? (
            <p>
              {t(
                "Il campionato di questa lega è già iniziato: non si può più entrare. Se ne fai parte, accedi; altrimenti puoi creare una lega tutta tua.",
                "This league's season has already started, so nobody else can join. If you're a member, sign in; otherwise you can create your own league.",
              )}
            </p>
          ) : (
            <p>
              {invite.teams === 1
                ? t("C'è già 1 squadra.", "1 team is already in.")
                : invite.teams > 1
                  ? t(`Ci sono già ${invite.teams} squadre.`, `${invite.teams} teams are already in.`)
                  : t("La lega ti aspetta.", "The league is waiting for you.")}{" "}
              {t("Crea l'account, oppure accedi se lo hai già: poi entri nella lega.", "Create an account, or sign in if you already have one: then you'll join the league.")}
            </p>
          )}
        </div>
      ) : null}
      {hasPublicSupabaseEnv()
        ? <div className="card"><AuthForm initialMode={invite || query.nuovo === "1" || query.registrati === "1" ? "sign-up" : "sign-in"} rulesHref={next || cookieCode ? "/regolamento" : gameRules(query.next)} /></div>
        : <SetupNotice />}
    </section>
  );
}

/** Chi si iscrive dalla pagina di un gioco accetta il regolamento di quel gioco; da ogni altra pagina, quello di Survivor. */
function gameRules(next: string | undefined) {
  const game = safeGamePath(next);
  return `${game ?? GAME_HOMES.survivor}/regolamento`;
}
