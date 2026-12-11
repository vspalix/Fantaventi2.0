// La pagina del giocatore, la stessa per FantaSurvivor e Last Man Standing.
import { cookies } from "next/headers";
import Link from "next/link";
import { CompetitionLogo } from "@/components/games/CompetitionLogo";
import { ViewSwitch } from "@/components/ViewSwitch";
import { SurvivorGame } from "@/components/survivor/SurvivorGame";
import { publicError } from "@/lib/server/api-error";
import { isSuperAdmin } from "@/lib/server/platform-role";
import { getSessionUser } from "@/lib/server/session";
import { playerScreen } from "@/lib/server/survivor/service";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";
import { COMPETITIONS, type Competition } from "@/lib/survivor/competition";
import { WRITE_COOKIE, writeMark } from "@/lib/survivor/write-mark";

export async function PlayerPage({ competition, wanted }: { competition: Competition; wanted: string | null }) {
  const game = COMPETITIONS[competition];
  const user = hasPublicSupabaseEnv() ? await getSessionUser() : null;
  if (!user || !hasServiceSupabaseEnv()) {
    return (
      <section className="card stack survivor-hero">
        <CompetitionLogo competition={competition} className="game-logo" />
        <h1>{game.name}</h1>
        <em className="game-slogan">{game.slogan}</em>
        <p>Una squadra di {game.league} a turno: se vince vai avanti, se pareggia o perde sei fuori. L&apos;ultimo che resta, vince.</p>
        <Link className="primary" href="/accesso?nuovo=1">Crea il tuo account</Link>
        <Link className="ghost" href="/accesso">Ho già un account</Link>
        <Link href={`${game.path}/regolamento`}>Regolamento</Link>
        <Link href={`${game.path}/faq`}>FAQ</Link>
      </section>
    );
  }
  try {
    const [screen, admin] = await Promise.all([
      playerScreen(user.id, wanted, Date.now(), competition, writeMark((await cookies()).get(WRITE_COOKIE)?.value)),
      // Se il ruolo non si legge, il gioco si apre lo stesso senza il tasto.
      isSuperAdmin(user.id).catch(() => false),
    ]);
    return (
      <div className="stack">
        <SurvivorGame key={screen.view?.tournament.id ?? "none"} initial={screen} />
        <p className="small muted legal-links"><Link href={`${game.path}/regolamento`}>Regolamento {game.name}</Link></p>
        <section className="card lega-rows">
          <Link className="lega-row" href={`${game.path}/faq`}>
            <span className="lega-ico" aria-hidden="true">?</span>
            <span className="lega-text">
              <strong>FAQ</strong>
              <small>Pari merito, più vite, scelte degli altri…</small>
            </span>
            <span className="lega-go" aria-hidden="true">›</span>
          </Link>
        </section>
        {admin ? <ViewSwitch to="host" href={game.adminPath} /> : null}
      </div>
    );
  } catch (error) {
    return (
      <section className="card stack survivor-hero">
        <CompetitionLogo competition={competition} className="game-logo" />
        <h1>{game.name}</h1>
        <p>{publicError(`Schermata ${game.name}`, error).message}</p>
      </section>
    );
  }
}
