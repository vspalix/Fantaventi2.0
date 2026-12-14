// Area superadmin: barra in basso, pagine dei giochi e voci di «Altro». Usato sia dal server sia dal browser.
import { GAME_NAMES, type GameId } from "@/lib/games";

export type AdminSection = { href: string; label: string; hint: string };
export type AdminGroup = { title: string; sections: AdminSection[] };

export const ADMIN_HOME: AdminSection = { href: "/admin", label: "Dashboard", hint: "Cosa sta succedendo" };
export const ADMIN_GAMES: AdminSection = { href: "/admin/giochi", label: "Giochi", hint: "Uno per uno" };
export const ADMIN_USERS: AdminSection = { href: "/admin/utenti", label: "Utenti", hint: "Account e ruoli" };
export const ADMIN_MESSAGES: AdminSection = { href: "/admin/notifiche", label: "Messaggi", hint: "Invii, annunci, news, avvisi" };
export const ADMIN_MENU: AdminSection = { href: "/admin/menu", label: "Altro", hint: "Campionato e sistema" };

/** La pagina di ogni gioco: è lì che stanno le sue cose, impostazioni comprese. */
export const ADMIN_GAME_PAGES: Record<GameId, string> = {
  fantaventi: "/admin/fantaventi",
  survivor: "/admin/survivor",
  lms: "/admin/last-man-standing",
  "player-survivor": "/admin/player-survivor",
};

/** Le pagine che si aprono da dentro un gioco. */
const INSIDE_GAMES = {
  matchday: { href: "/admin/giornata", label: "Giornata", hint: "Partite, punteggi, rinvii" },
  votes: { href: "/admin/import-voti", label: "Voti", hint: "Carica e correggi" },
  leagues: { href: "/admin/leghe", label: "Leghe", hint: "Squadre, formazioni, admin" },
  rules: { href: "/admin/rules-editor", label: "Regolamento", hint: "Testo ufficiale" },
  pronostico: { href: "/admin/pronostico", label: "Pronostico gratis", hint: "La partita da indovinare" },
} satisfies Record<string, AdminSection>;

/** Le pagine che si aprono da «Utenti». */
const INSIDE_USERS = {
  ambassador: { href: "/admin/ambassador", label: "Ambassador", hint: "Chi ti porta iscritti" },
} satisfies Record<string, AdminSection>;

export const ADMIN_LINKS = { ...INSIDE_GAMES, ...INSIDE_USERS };

/** Le voci di «Altro»: ciò che non è di un gioco solo. */
export const ADMIN_GROUPS: AdminGroup[] = [
  {
    title: "Campionato",
    sections: [
      { href: "/admin/calciatori", label: "Calciatori", hint: "Listone, ruoli, indisponibili" },
      { href: "/admin/laboratorio/sincronizzazioni", label: "Letture e sveglie", hint: "Fonti e orari" },
      { href: "/admin/laboratorio/colori", label: "Colori sociali", hint: "Colori e loghi dei club" },
    ],
  },
  {
    title: "Sistema",
    sections: [
      { href: "/admin/laboratorio/diagnostica", label: "Diagnostica", hint: "Ultimi giri e anomalie" },
      { href: "/admin/laboratorio", label: "Collaudo", hint: "Prove e manutenzione" },
      { href: "/admin/laboratorio/brand", label: "Brand e grafica", hint: "Logo, icone, accento" },
      { href: "/admin/registro", label: "Registro azioni", hint: "Chi ha fatto cosa" },
    ],
  },
];

export type AdminTab = AdminSection & { /** Pagine (e sottopagine) che tengono accesa la voce. */ owns: string[] };

export const ADMIN_TABS: AdminTab[] = [
  { ...ADMIN_HOME, owns: [ADMIN_HOME.href] },
  { ...ADMIN_GAMES, owns: [ADMIN_GAMES.href, ...Object.values(ADMIN_GAME_PAGES), ...Object.values(INSIDE_GAMES).map((page) => page.href)] },
  { ...ADMIN_USERS, owns: [ADMIN_USERS.href, ...Object.values(INSIDE_USERS).map((page) => page.href)] },
  { ...ADMIN_MESSAGES, owns: [ADMIN_MESSAGES.href] },
  { ...ADMIN_MENU, owns: [ADMIN_MENU.href] },
];

/** Tutto quello che non ha una voce sua sta sotto «Altro». */
export function activeAdminTab(pathname: string) {
  const owns = (href: string) => pathname === href || (href !== ADMIN_HOME.href && pathname.startsWith(`${href}/`));
  return ADMIN_TABS.find((tab) => tab.owns.some(owns))?.href ?? ADMIN_MENU.href;
}

/** Ogni pagina con un titolo, per controllare che sia uguale alla voce che ci porta. */
export const ADMIN_PAGES: AdminSection[] = [
  ...ADMIN_TABS,
  ...Object.values(ADMIN_LINKS),
  ...ADMIN_GROUPS.flatMap((group) => group.sections),
  ...(Object.keys(ADMIN_GAME_PAGES) as GameId[]).map((game) => ({ href: ADMIN_GAME_PAGES[game], label: GAME_NAMES[game], hint: "" })),
];
