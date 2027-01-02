"use client";

import Link from "next/link";
import { useT } from "@/components/i18n/LanguageProvider";
import { InboxBell } from "@/components/InboxBell";
import { LeagueSwitcher, LIST_UP_TO } from "@/components/leagues/LeagueSwitcher";
import { useHomeCache } from "@/components/home/HomeCache";
import { ViewSwitch } from "@/components/ViewSwitch";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createBrowserSupabase, hasPublicSupabaseEnv } from "@/lib/supabase/browser";
import { hubTabOf, isHubTab, LEAGUE_TAB_EVENT, type HubTab } from "@/lib/hub-tabs";
import { LEAGUE_FOCUS_EVENT, rememberLeague } from "@/lib/league-focus";
import { leagueTabWanted } from "@/lib/screen-notes";
import { markTelegramJoined } from "@/lib/telegram-client";
import { safeGamePath } from "@/lib/games";

export type HeaderSeason = { id: string; label: string };
export type HeaderSquad = { id: string; teamName: string; leagueName: string };

export function SiteHeader({
  email,
  profileLabel,
  seasons,
  activeSeasonId,
  squads,
  activeLeagueId,
  canSwitch,
  canChooseGame = true,
  fantaventi = true,
  telegramUrl = "",
}: {
  email: string | null;
  profileLabel: string;
  seasons: HeaderSeason[];
  activeSeasonId: string | null;
  squads: HeaderSquad[];
  activeLeagueId: string | null;
  /** Solo per i super admin: il passaggio all'area admin. */
  canSwitch: boolean;
  /** Con un solo gioco visibile il tasto «Scegli il gioco» non serve. */
  canChooseGame?: boolean;
  /** FantaVenti è visibile a questa persona: altrimenti i suoi menu non compaiono da nessuna parte. */
  fantaventi?: boolean;
  /** Il gruppo Telegram, se l'admin ha messo il link. */
  telegramUrl?: string;
}) {
  const t = useT();
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const { pending, begin, prefetch } = useHomeCache();
  const [leagueTab, setLeagueTab] = useState(search.get("tab"));
  const [open, setOpen] = useState<"more" | "leagues" | null>(null);
  const bar = useRef<HTMLElement>(null);
  const clientTab = useRef<string | null>(null);
  const pathLeague = pathname.match(/^\/leghe\/([^/]+)/)?.[1];
  /** L'ultima lega scelta o visitata: la parte comune non si rilegge a ogni cambio di schermata. */
  const [picked, setPicked] = useState<string | null>(null);
  // Mentre si carica la lega scelta, in alto si legge già il suo nome.
  const current = (pending ? squads.find((squad) => squad.id === pending.leagueId) : undefined)
    ?? squads.find((squad) => squad.id === pathLeague)
    ?? squads.find((squad) => squad.id === picked)
    ?? squads.find((squad) => squad.id === activeLeagueId)
    ?? squads[0]
    ?? null;
  const leagueHref = (tab: string) => current ? `/leghe/${current.id}?tab=${tab}` : `/leghe?serve=${tab}`;

  const closeMenus = useCallback(() => setOpen(null), []);

  function joinTelegram() {
    markTelegramJoined(() => router.refresh());
    // Il menu si chiude un attimo dopo, così il tocco fa in tempo ad aprire Telegram.
    window.setTimeout(closeMenus, 300);
  }

  function openLeague(tab: HubTab, event?: { preventDefault: () => void }) {
    setOpen(null);
    if (!current || !pathname.startsWith(`/leghe/${current.id}`)) return;
    event?.preventDefault();
    window.history.replaceState(null, "", tab === "home" ? `/leghe/${current.id}` : `/leghe/${current.id}?tab=${tab}`);
    window.dispatchEvent(new CustomEvent(LEAGUE_TAB_EVENT, { detail: tab }));
    clientTab.current = tab;
    setLeagueTab(tab);
  }

  useEffect(() => {
    if (pathLeague) setPicked(pathLeague);
  }, [pathLeague]);

  useEffect(() => {
    const onFocus = (event: Event) => setPicked((event as CustomEvent<string>).detail);
    window.addEventListener(LEAGUE_FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(LEAGUE_FOCUS_EVENT, onFocus);
  }, []);

  useEffect(() => {
    if (clientTab.current) {
      clientTab.current = null;
      return;
    }
    setLeagueTab(search.get("tab"));
  }, [pathname, search]);

  useEffect(() => {
    setOpen(null);
  }, [pathname, leagueTab]);

  useEffect(() => {
    function onTab(event: Event) {
      const tab = (event as CustomEvent<string>).detail;
      if (isHubTab(tab)) setLeagueTab(tab);
    }
    function onPop() {
      const tab = new URLSearchParams(window.location.search).get("tab");
      setLeagueTab(tab);
    }
    window.addEventListener(LEAGUE_TAB_EVENT, onTab);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener(LEAGUE_TAB_EVENT, onTab);
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  useEffect(() => {
    function close(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (bar.current?.contains(target)) return;
      if (target instanceof Element && target.closest(".tabbar, .inbox, .more-sheet, .wheel-backdrop")) return;
      setOpen(null);
    }
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  async function chooseSeason(seasonId: string) {
    if (seasonId === activeSeasonId) return;
    const response = await fetch("/api/season", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seasonId }),
    });
    if (response.ok) router.refresh();
  }

  function chooseSquad(leagueId: string) {
    setOpen(null);
    const onDashboard = pathname === "/";
    if (leagueId === current?.id && (onDashboard || pathLeague === leagueId)) return;
    window.scrollTo(0, 0);
    rememberLeague(leagueId);
    // La Dashboard della lega scelta compare subito; quella aggiornata la sostituisce appena arriva.
    begin(leagueId, squads.find((squad) => squad.id === leagueId)?.leagueName ?? "la lega");
    if (onDashboard) router.refresh();
    else router.push("/");
  }

  /** Con poche leghe le loro Dashboard si preparano tutte; con tante, solo quella al centro del rullo. */
  // Nell'area admin le Dashboard dei giocatori non servono: sarebbero solo letture in più a ogni pagina.
  const inAdmin = pathname.startsWith("/admin");
  const toPrepare = email && !inAdmin && squads.length > 1 && squads.length <= LIST_UP_TO ? squads.map((squad) => squad.id).join(",") : "";
  const listOpen = open === "leagues";
  const shownId = onDashboardId(pathname, current?.id);
  useEffect(() => {
    if (!toPrepare) return;
    // Subito se si apre l'elenco, altrimenti appena dopo la pagina. Quella già a schermo
    // arriva con la pagina stessa e non si richiede.
    const timer = window.setTimeout(() => {
      for (const leagueId of toPrepare.split(",")) {
        if (leagueId !== shownId) void prefetch(leagueId);
      }
    }, listOpen ? 0 : 500);
    return () => window.clearTimeout(timer);
  }, [toPrepare, listOpen, shownId, prefetch]);

  async function signOut() {
    if (!hasPublicSupabaseEnv()) return;
    const supabase = createBrowserSupabase();
    await supabase.auth.signOut();
    router.push("/");
    router.refresh();
  }

  /** La scheda della lega a schermo, se si è dentro la lega in uso. */
  const hubTab = current && pathname.startsWith(`/leghe/${current.id}`) ? hubTabOf(leagueTab) : null;
  /** Senza leghe, la voce toccata porta a «Leghe»: resta accesa lei, non «Altro». */
  const wanted = !current && pathname === "/leghe" ? leagueTabWanted(search.get("serve")) : null;
  const lit = pathname === "/" ? "dashboard"
    : hubTab === "formazione" ? "formazione"
    : hubTab === "risultati" || hubTab === "pagelle" ? "risultati"
    : hubTab === "classifica" ? "classifica"
    : wanted ?? "altro";

  /** Con «Altro» aperto si accende solo lui. */
  const on = open === "more" ? "altro" : lit;

  // La scelta del gioco, Survivor, Last Man Standing e l'Account non hanno i menu di FantaVenti.
  if (email && (!fantaventi || pathname === "/giochi" || pathname === "/account" || pathname.startsWith("/player-survivor") || pathname.startsWith("/survivor") || pathname.startsWith("/last-man-standing"))) {
    const survivorName = pathname.startsWith("/player-survivor") ? "Player Survivor" : pathname.startsWith("/survivor") ? "Survivor" : pathname.startsWith("/last-man-standing") ? "Last Man Standing" : null;
    const survivor = survivorName !== null;
    /** Le pagine comuni (termini, QR, pagina non trovata) quando FantaVenti è nascosto. */
    const common = !survivor && pathname !== "/account" && pathname !== "/giochi";
    return (
      <header className="site-header">
        <div className="shell dash-shell">
          <Link href="/" className="head-mark" aria-label={t("Kickoff Community, inizio", "Kickoff Community, home")}><img src="/brand/mark.svg" alt="" width={34} height={34} /></Link>
          <span className="league-current game-name">{survivorName ?? (pathname === "/account" ? "Account" : common ? "Kickoff Community" : t("I tuoi giochi", "Your games"))}</span>
          <div className="head-tools">
            {survivor && canChooseGame ? <Link className="ghost head-games" href="/giochi">{t("Scegli il gioco", "Choose your game")}</Link> : null}
            {/* «/» riapre l'ultimo gioco scelto. */}
            {pathname === "/account" || common ? <Link className="ghost head-games" href="/">{t("Torna al gioco", "Back to the game")}</Link> : null}
            <InboxBell />
            {/* Chi gestisce la piattaforma ha sempre la porta dell'area admin, anche con tutti i giochi nascosti. */}
            {canSwitch ? <ViewSwitch to="host" compact className="menu-pill head-admin" /> : null}
            {survivor || common ? (
              <Link className="menu-pill" href="/account" aria-label="Account"><PersonIcon /></Link>
            ) : null}
          </div>
        </div>
      </header>
    );
  }

  return (
    <>
    <header className="site-header" ref={bar}>
      <div className="shell dash-shell">
        <Link href="/" className="head-mark" aria-label={t("Kickoff Community, inizio", "Kickoff Community, home")}><img src="/brand/mark.svg" alt="" width={34} height={34} /></Link>
        {email && squads.length > 1 && current ? (
          <LeagueSwitcher
            leagues={squads}
            currentId={current.id}
            switching={pending !== null}
            onHighlight={prefetch}
            open={open === "leagues"}
            onToggle={() => setOpen(open === "leagues" ? null : "leagues")}
            onClose={closeMenus}
            onChoose={chooseSquad}
          />
        ) : !email && pathname === "/" ? (
          <span className="league-current" aria-hidden="true" />
        ) : (
          <Link href={email ? (current ? `/leghe/${current.id}` : "/leghe") : "/"} className="league-current">
            {email ? (current?.leagueName ?? t("Le tue leghe", "Your leagues")) : "Kickoff Community"}
          </Link>
        )}

        {email ? (
          <div className="head-tools">
            {canChooseGame ? <Link className="ghost head-games" href="/giochi">{t("Scegli il gioco", "Choose your game")}</Link> : null}
            <InboxBell />
            {canSwitch ? <ViewSwitch to="host" compact className="menu-pill head-admin" /> : null}
          </div>
        ) : pathname === "/" ? (
          <div className="head-tools">
            <Link className="ghost head-games" href="/accesso">{t("Accedi", "Sign in")}</Link>
            <Link className="primary head-games" href="/accesso?nuovo=1">{t("Registrati", "Sign up")}</Link>
          </div>
        ) : pathname.startsWith("/accesso") ? <span /> : (
          // Dalla pagina di un gioco, dopo l'accesso si torna lì.
          <Link className="primary dash-login" href={safeGamePath(pathname) ? `/accesso?next=${encodeURIComponent(pathname)}` : "/accesso"}>{t("Accedi", "Sign in")}</Link>
        )}
      </div>
    </header>
    {email ? (
      <nav className="tabbar" aria-label="Principale">
        <Link href="/" data-active={on === "dashboard"} onClick={closeMenus}><HomeIcon />Dashboard</Link>
        <Link href={leagueHref("formazione")} data-active={on === "formazione"} onClick={(event) => openLeague("formazione", event)}><ShirtIcon />Formazione</Link>
        <Link href={leagueHref("risultati")} data-active={on === "risultati"} onClick={(event) => openLeague("risultati", event)}><CalendarIcon />Risultati</Link>
        <Link href={leagueHref("classifica")} data-active={on === "classifica"} onClick={(event) => openLeague("classifica", event)}><TrophyIcon />Classifica</Link>
        <button type="button" aria-expanded={open === "more"} data-active={on === "altro"} onClick={() => setOpen(open === "more" ? null : "more")}><MoreIcon />Altro</button>
      </nav>
    ) : null}
    {email && open === "more" ? (
      <>
        <button className="more-backdrop" type="button" tabIndex={-1} aria-label="Chiudi" onClick={closeMenus} />
        <nav className="more-sheet" aria-label="Altro">
          <p className="more-kicker">La tua squadra</p>
          <Link href="/rosa" onClick={closeMenus}>Squadra</Link>
          {current ? (
            <>
              <p className="more-kicker">La lega</p>
              <Link className="more-league" href={`/leghe/${current.id}`} onClick={(event) => openLeague("home", event)}>
                <strong>{current.leagueName}</strong>
                <small>Squadre, bacheca, regole e codice invito</small>
              </Link>
            </>
          ) : null}
          <p className="more-kicker">FantaVenti</p>
          <Link href="/leghe" onClick={closeMenus}>Leghe</Link>
          <Link href="/calendario" onClick={closeMenus}>Calendario Serie A</Link>
          <Link href="/albo" onClick={closeMenus}>Albo d&apos;oro</Link>
          <Link href="/faq" onClick={closeMenus}>FAQ</Link>
          <Link href="/account" onClick={closeMenus}>Account</Link>
          <Link href="/giochi" onClick={closeMenus}>Scegli il gioco</Link>
          {telegramUrl ? <a href={telegramUrl} target="_blank" rel="noopener noreferrer" onClick={joinTelegram}>Gruppo Telegram</a> : null}
          {seasons.length > 1 ? (
            <label>
              Stagione
              <select aria-label="Competizione e stagione" value={activeSeasonId ?? seasons[0].id} onChange={(event) => void chooseSeason(event.target.value)}>
                {seasons.map((season) => <option key={season.id} value={season.id}>{season.label}</option>)}
              </select>
            </label>
          ) : null}
          <button className="more-out" type="button" onClick={() => void signOut()}>Esci<span>{profileLabel}</span></button>
        </nav>
      </>
    ) : null}
  </>
  );
}

/** La lega la cui Dashboard è a schermo, se si è in Dashboard. */
function onDashboardId(pathname: string, currentId: string | undefined) {
  return pathname === "/" ? currentId : undefined;
}

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

function ShirtIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8.5 4 4 7l2 4 2-1v10h8V10l2 1 2-4-4.5-3a3.5 3.5 0 0 1-7 0z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="5" width="16" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8 3.5v3M16 3.5v3M4 10h16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function TrophyIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 4h8v6a4 4 0 0 1-8 0zM6 6H4.5A2.5 2.5 0 0 0 7 10.2M18 6h1.5A2.5 2.5 0 0 1 17 10.2M12 14v3M9 20h6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8.5" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M5 19.5a7 7 0 0 1 14 0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="6" cy="12" r="1.4" fill="currentColor" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
      <circle cx="18" cy="12" r="1.4" fill="currentColor" />
    </svg>
  );
}
