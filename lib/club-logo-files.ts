// Caricamento di tanti stemmi insieme: dal nome del file si capisce di quale club è.
import { BADGE_CLUBS } from "@/lib/club-colors";

const plain = (value: string) => value.normalize("NFD").toLowerCase().replace(/[^a-z]/g, "");

/** Altri modi comuni di chiamare un club. */
const ALIASES: Record<string, string[]> = {
  "man. city": ["manchestercity", "mancity", "mcfc"],
  "man. united": ["manchesterunited", "manunited", "manutd", "mufc"],
  "nottingham forest": ["nottmforest", "nottingham"],
  "tottenham": ["spurs", "tottenhamhotspur"],
  "inter": ["internazionale", "intermilan"],
  "verona": ["hellas"],
};

/** Il codice del club, o null se il nome non basta a riconoscerlo con certezza. */
export function clubOfFile(fileName: string): string | null {
  const base = fileName.replace(/\.[a-z0-9]+$/i, "");
  const name = plain(base);
  if (!name) return null;
  // La sigla vale solo se è tutto il nome del file.
  const short = BADGE_CLUBS.filter((club) => club.short.toLowerCase() === name);
  if (short.length === 1) return short[0].code;
  const found = BADGE_CLUBS.flatMap((club) => {
    const keys = [plain(club.code), plain(club.name), ...(ALIASES[club.code] ?? [])];
    const length = Math.max(0, ...keys.filter((key) => name.includes(key)).map((key) => key.length));
    return length > 0 ? [{ code: club.code, length }] : [];
  }).sort((a, b) => b.length - a.length);
  // Vince la corrispondenza più lunga («intermilan» è l'Inter, non il Milan); a pari merito non si indovina.
  if (found.length === 0 || found[0].length === found[1]?.length) return null;
  return found[0].code;
}
