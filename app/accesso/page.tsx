import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/AuthForm";
import { SetupNotice } from "@/components/SetupNotice";
import { socialPreview } from "@/lib/social";
import { loadInvitePreview } from "@/lib/server/invite-preview";
import { readBrand } from "@/lib/server/brand";
import { INVITE_COOKIE, joinHref, normalizeInviteCode, safeJoinPath } from "@/lib/invite";
import { getSessionUser } from "@/lib/server/session";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";
import { safeVenuePath } from "@/lib/survivor/venue";
import { safeGamePath } from "@/lib/games";

type Query = Promise<{ next?: string; nuovo?: string; registrati?: string }>;

function inviteCodeOf(next: string | null) {
  return next ? normalizeInviteCode(new URLSearchParams(next.slice(next.indexOf("?") + 1)).get("code")) : null;
}

/** L'anteprima di un link d'invito (per esempio su WhatsApp) dice a quale lega si è invitati. */
export async function generateMetadata({ searchParams }: { searchParams: Query }): Promise<Metadata> {
  const invite = await loadInvitePreview(inviteCodeOf(safeJoinPath((await searchParams).next)));
  if (!invite) return { title: "Accedi" };
  const title = invite.closed ? `La lega «${invite.name}»` : `Ti hanno invitato nella lega «${invite.name}»`;
  const description = "Fantacalcio gratuito tra amici: 20 calciatori, uno per ogni club di Serie A.";
  return { title: `${title} · Kickoff Community`, description, openGraph: socialPreview(title, description) };
}

export default async function AccessPage({ searchParams }: { searchParams: Query }) {
  const query = await searchParams;
  const next = safeJoinPath(query.next);
  const cookieCode = normalizeInviteCode((await cookies()).get(INVITE_COOKIE)?.value);
  if (hasPublicSupabaseEnv() && await getSessionUser()) redirect(next ?? safeVenuePath(query.next) ?? safeGamePath(query.next) ?? (cookieCode ? joinHref(cookieCode) : "/"));
  const [brand, invite] = await Promise.all([readBrand(), loadInvitePreview(inviteCodeOf(next))]);
  return (
    <section className="stack" style={{ maxWidth: 480 }}>
      {brand.logoUrl ? <img className="round-logo" src={brand.logoUrl} alt="Kickoff Community" /> : null}
      {invite ? (
        <div className="card invite-card">
          <p className="small muted">Hai un invito</p>
          <h2>{invite.name}</h2>
          {invite.closed ? (
            <p>
              Il campionato di questa lega è già iniziato: non si può più entrare.
              Se ne fai parte, accedi; altrimenti puoi creare una lega tutta tua.
            </p>
          ) : (
            <p>
              {invite.teams === 1 ? "C'è già 1 squadra." : invite.teams > 1 ? `Ci sono già ${invite.teams} squadre.` : "La lega ti aspetta."}{" "}
              Crea l&apos;account, oppure accedi se lo hai già: poi entri nella lega.
            </p>
          )}
        </div>
      ) : null}
      {hasPublicSupabaseEnv()
        ? <div className="card"><AuthForm initialMode={invite || query.nuovo === "1" || query.registrati === "1" ? "sign-up" : "sign-in"} rulesHref={gameRules(query.next)} /></div>
        : <SetupNotice />}
    </section>
  );
}

/** Chi si iscrive dalla pagina di un gioco accetta il regolamento di quel gioco. */
function gameRules(next: string | undefined) {
  const game = safeGamePath(next);
  return game ? `${game}/regolamento` : "/regolamento";
}
