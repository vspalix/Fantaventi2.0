// Area superadmin: sezioni del menu e barra in basso. Usato sia dal server sia dal browser.

export type AdminSection = { href: string; label: string; hint: string };
export type AdminGroup = { title: string; sections: AdminSection[] };

export const ADMIN_HOME: AdminSection = { href: "/admin", label: "Dashboard", hint: "Cosa sta succedendo" };
export const ADMIN_MENU: AdminSection = { href: "/admin/menu", label: "Menu", hint: "Tutte le sezioni" };

const MATCHDAY: AdminGroup = {
  title: "Giornata",
  sections: [
    { href: "/admin/giornata", label: "Giornata", hint: "Partite, punteggi, rinvii" },
    { href: "/admin/import-voti", label: "Voti", hint: "Carica e correggi" },
    { href: "/admin/laboratorio/sincronizzazioni", label: "Letture e sveglie", hint: "Fonti e orari" },
  ],
};

const MESSAGES: AdminGroup = {
  title: "Comunicazione",
  sections: [
    { href: "/admin/notifiche", label: "Messaggi", hint: "Invii, annunci, news, avvisi" },
  ],
};

export const ADMIN_GROUPS: AdminGroup[] = [
  MATCHDAY,
  {
    title: "Giochi a eliminazione",
    sections: [
      { href: "/admin/giochi", label: "Giochi", hint: "Cosa vedono gli utenti, pagamento" },
      { href: "/admin/survivor", label: "Survivor", hint: "Tornei, pagamenti, prove" },
      { href: "/admin/last-man-standing", label: "Last Man Standing", hint: "Premier: tornei, pagamenti, prove" },
      { href: "/admin/player-survivor", label: "Player Survivor", hint: "Calciatori, tiri in porta, prove" },
      { href: "/admin/pronostico", label: "Pronostico gratis", hint: "La partita da indovinare" },
    ],
  },
  {
    title: "Leghe",
    sections: [
      { href: "/admin/leghe", label: "Leghe", hint: "Squadre, formazioni, admin" },
      { href: "/admin/rules-editor", label: "Regolamento", hint: "Testo ufficiale" },
    ],
  },
  {
    title: "Persone",
    sections: [
      { href: "/admin/utenti", label: "Utenti", hint: "Account e ruoli" },
      { href: "/admin/ambassador", label: "Ambassador", hint: "Chi ti porta iscritti" },
      { href: "/admin/registro", label: "Registro azioni", hint: "Chi ha fatto cosa" },
    ],
  },
  {
    title: "Calciatori",
    sections: [
      { href: "/admin/calciatori", label: "Calciatori", hint: "Listone, ruoli, indisponibili" },
    ],
  },
  MESSAGES,
  {
    title: "Sistema",
    sections: [
      { href: "/admin/laboratorio/diagnostica", label: "Diagnostica", hint: "Ultimi giri e anomalie" },
      { href: "/admin/laboratorio", label: "Collaudo", hint: "Prove e manutenzione" },
      { href: "/admin/laboratorio/colori", label: "Colori sociali", hint: "Colori e loghi dei club" },
      { href: "/admin/laboratorio/brand", label: "Brand e grafica", hint: "Logo, icone, accento" },
    ],
  },
];

export type AdminTab = AdminSection & { /** Pagine che tengono accesa la voce. */ owns: string[] };

const hrefs = (group: AdminGroup) => group.sections.map((section) => section.href);

/** La barra in basso dell'area admin. Ogni voce porta il nome della pagina che apre. */
export const ADMIN_TABS: AdminTab[] = [
  { ...ADMIN_HOME, owns: [ADMIN_HOME.href] },
  { ...MATCHDAY.sections[0], owns: hrefs(MATCHDAY) },
  { href: "/admin/utenti", label: "Utenti", hint: "Account e ruoli", owns: ["/admin/utenti"] },
  { ...MESSAGES.sections[0], owns: hrefs(MESSAGES) },
  { ...ADMIN_MENU, owns: [ADMIN_MENU.href] },
];

/** Tutto quello che non ha una voce sua sta sotto «Menu». */
export function activeAdminTab(pathname: string) {
  return ADMIN_TABS.find((tab) => tab.owns.includes(pathname))?.href ?? ADMIN_MENU.href;
}
