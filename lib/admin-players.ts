// Area superadmin, «Calciatori»: regole pure di elenco, indisponibili e file, per server e browser.

import type { AvailabilityStatus } from "@/lib/availability-providers";

/** Le schede della pagina; la prima è quella di partenza. */
export const PLAYER_TABS = [
  { id: "elenco", label: "Elenco" },
  { id: "indisponibili", label: "Indisponibili" },
  { id: "importa", label: "Importa" },
] as const;

export type PlayerTab = (typeof PLAYER_TABS)[number]["id"];

export function playerTab(value: unknown): PlayerTab {
  return PLAYER_TABS.find((tab) => tab.id === value)?.id ?? PLAYER_TABS[0].id;
}

export const LIST_ROLES = ["P", "D", "C", "A"] as const;
export type ListRole = (typeof LIST_ROLES)[number];

export type ListPlayer = {
  /** La registrazione nel listone: serve per correggere il ruolo. */
  id: string;
  playerId: string;
  name: string;
  roleLabel: ListRole;
  roleLocked: boolean;
  club: string;
  status: "active" | "released";
};

export type Listone = {
  competition: string;
  season: string;
  summary: { active: number; released: number; total: number };
  clubs: string[];
  players: ListPlayer[];
};

export type ListStatus = "active" | "released" | "locked";

export type ListFilter = { query: string; role: ListRole | ""; club: string; status: ListStatus };

const plain = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Cercando per nome si trovano anche i ceduti: chi cerca un nome lo vuole trovare. */
export function filterPlayers(players: readonly ListPlayer[], filter: ListFilter) {
  const wanted = plain(filter.query.trim());
  return players.filter((player) => {
    if (filter.role && player.roleLabel !== filter.role) return false;
    if (filter.club && player.club !== filter.club) return false;
    if (wanted && !plain(`${player.name} ${player.club}`).includes(wanted)) return false;
    if (filter.status === "locked") return player.roleLocked;
    if (filter.status === "released") return player.status === "released";
    return wanted ? true : player.status === "active";
  });
}

export const AVAILABILITY_STATES: { id: AvailabilityStatus; label: string; tone: "ok" | "warn" | "bad" | "muted" }[] = [
  { id: "available", label: "Disponibile", tone: "ok" },
  { id: "doubt", label: "In dubbio", tone: "warn" },
  { id: "injured", label: "Infortunato", tone: "bad" },
  { id: "suspended", label: "Squalificato", tone: "bad" },
  { id: "starter", label: "Titolare", tone: "ok" },
  { id: "bench", label: "Panchina", tone: "muted" },
];

export function availabilityState(status: string | undefined) {
  return AVAILABILITY_STATES.find((item) => item.id === status) ?? null;
}

export type CurrentMark = {
  playerId: string;
  status: AvailabilityStatus;
  probability: number | null;
  reason: string | null;
  /** Messo a mano: l'aggiornamento automatico non lo cambia. */
  manual: boolean;
};

const OUT_ORDER: Record<string, number> = { suspended: 0, injured: 1, doubt: 2 };

/** Chi è da guardare: assenti e in dubbio, più tutto quello che è stato messo a mano. */
export function outList(marks: readonly CurrentMark[], nameOf: (playerId: string) => string) {
  return marks
    .filter((mark) => mark.status in OUT_ORDER || mark.manual)
    .sort((left, right) => (OUT_ORDER[left.status] ?? 3) - (OUT_ORDER[right.status] ?? 3) || nameOf(left.playerId).localeCompare(nameOf(right.playerId), "it"));
}

export type NamedMark = { name: string; club: string; status: string; playProbability: number | null; reason: string | null };

/** Un file di indisponibili: JSON, oppure CSV con «nome,club,stato,percentuale,motivo» e una riga di titoli. */
export function parseAvailabilityFile(fileName: string, text: string): NamedMark[] {
  if (fileName.toLowerCase().endsWith(".json")) {
    let rows: unknown;
    try {
      rows = JSON.parse(text);
    } catch {
      throw new Error("Il file JSON non si legge.");
    }
    if (!Array.isArray(rows)) throw new Error("Il file JSON deve essere un elenco.");
    return rows as NamedMark[];
  }
  return text.split(/\r?\n/).slice(1).flatMap((line) => {
    const [name, club, status, probability, reason] = line.split(",").map((part) => part.trim());
    if (!name || !club || !status) return [];
    return [{ name, club, status, playProbability: probability ? Number(probability) : null, reason: reason || null }];
  });
}
