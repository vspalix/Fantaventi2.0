import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/AuthForm";
import { PayCard } from "@/components/survivor/PayCard";
import { SetupNotice } from "@/components/SetupNotice";
import { socialPreview } from "@/lib/social";
import { loadInvitePreview } from "@/lib/server/invite-preview";
import { readBrand } from "@/lib/server/brand";
import { INVITE_COOKIE, joinHref, normalizeInviteCode, safeJoinPath } from "@/lib/invite";
import { readHiddenGames, readSurvivorPayEmail } from "@/lib/server/platform-settings";
import { getSessionUser } from "@/lib/server/session";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

type Query = Promise<{ next?: string; nuovo?: string }>;

function inviteCodeOf(next: string | null) {
  return next ? normalizeInviteCode(new URLSearchParams(next.slice(next.indexOf("?") + 1)).get("code")) : null;
}

/** L'anteprima di un link d'invito (per esempio su WhatsApp) dice a quale lega si è invitati. */
export async function generateMetadata({ searchParams }: { searchParams: Query }): Promise<Metadata> {
  const invite = await loadInvitePreview(inviteCodeOf(safeJoinPath((await searchParams).next)));
  if (!invite) return {};
  const title = invite.closed ? `La lega «${invite.name}»` : `Ti hanno invitato nella lega «${invite.name}»`;
  const description = "Fantacalcio gratuito tra amici: 20 calciatori, uno per ogni club di Serie A.";
  return { title: `${title} · FantaVenti`, description, openGraph: socialPreview(title, description) };
}

export default async function AccessPage({ searchParams }: { searchParams: Query }) {
  const query = await searchParams;
  const next = safeJoinPath(query.next);
  const cookieCode = normalizeInviteCode((await cookies()).get(INVITE_COOKIE)?.value);
  if (hasPublicSupabaseEnv() && await getSessionUser()) redirect(next ?? (cookieCode ? joinHref(cookieCode) : "/"));
  const [brand, invite] = await Promise.all([readBrand(), loadInvitePreview(inviteCodeOf(next))]);
  const signingUp = Boolean(invite) || query.nuovo === "1";
  // La quota di FantaSurvivor si mostra a chi si registra, se il gioco è visibile agli utenti e l'admin ha messo un'email.
  const payEmail = signingUp && hasServiceSupabaseEnv()
    ? await Promise.all([readHiddenGames(), readSurvivorPayEmail()]).then(([hidden, email]) => (hidden.includes("survivor") ? "" : email)).catch(() => "")
    : "";
  return (
    <section className="stack" style={{ maxWidth: 480 }}>
      {brand.logoUrl ? <img className="round-logo" src={brand.logoUrl} alt="FantaVenti" /> : null}
      {invite ? (
        <div className="card invite-card">
          <p className="small muted">Sei stato invitato</p>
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
        ? <div className="card"><AuthForm initialMode={invite || query.nuovo === "1" ? "sign-up" : "sign-in"} /></div>
        : <SetupNotice />}
      {payEmail ? <PayCard email={payEmail} title="Vuoi giocare a FantaSurvivor?" reason="il tuo nome e l'email con cui ti registri" /> : null}
    </section>
  );
}
