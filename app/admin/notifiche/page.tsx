import { checkAdminPage } from "@/components/admin/AdminGate";
import { MessagesDesk } from "@/components/admin/MessagesDesk";
import { SetupNotice } from "@/components/SetupNotice";
import { messageTab } from "@/lib/admin-messages";
import { listAnnouncements } from "@/lib/server/announcements";
import { listBroadcastLeagues } from "@/lib/server/broadcast";
import { reportIfTechnical } from "@/lib/server/error-report";
import { loadHomePromo } from "@/lib/server/home-promo";
import { previewLineupReminder } from "@/lib/server/lineup-reminder";
import { emailReady, loadAudience, loadAutoAlerts } from "@/lib/server/messages";
import { listAllNews } from "@/lib/server/news";
import { readSurvivorAlerts, readTelegramGroup } from "@/lib/server/platform-settings";
import { readSponsors } from "@/lib/server/sponsors";
import { webPushReady } from "@/lib/server/web-push";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

/** Una parte che non si legge non spegne la pagina: il suo riquadro dice che non è disponibile. */
const attempt = <T,>(where: string, read: Promise<T>): Promise<T | null> => read.catch((error: unknown) => {
  reportIfTechnical(`Admin: Messaggi, ${where}`, error);
  return null;
});

export default async function AdminMessagesPage({ searchParams }: { searchParams: Promise<{ scheda?: string; gruppo?: string }> }) {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;
  const [query, audience, leagues, announcements, news, promo, sponsors, reminder, alerts, survivor, telegram] = await Promise.all([
    searchParams,
    attempt("destinatari", loadAudience(null)),
    attempt("leghe", listBroadcastLeagues()),
    attempt("annunci", listAnnouncements()),
    attempt("news", listAllNews()),
    attempt("banner", loadHomePromo()),
    attempt("sponsor", readSponsors()),
    attempt("promemoria formazioni", previewLineupReminder()),
    attempt("avvisi di partita", loadAutoAlerts()),
    attempt("avvisi dei giochi", Promise.all([readSurvivorAlerts("serie-a"), readSurvivorAlerts("premier")]).then(([serieA, premier]) => ({ "serie-a": serieA, premier }))),
    attempt("gruppo Telegram", readTelegramGroup()),
  ]);
  return (
    <section className="sa-page db-page">
      <header className="sa-page-head">
        <h1 className="sa-title">Messaggi</h1>
      </header>
      <MessagesDesk
        initialTab={messageTab(query.scheda)}
        send={{ audience, leagues: leagues ?? [], pushReady: webPushReady(), emailReady: emailReady(), preset: query.gruppo ?? null }}
        inApp={{ announcements, news, promo, sponsors }}
        reminder={reminder}
        alerts={alerts}
        survivor={survivor}
        telegram={telegram}
      />
    </section>
  );
}
