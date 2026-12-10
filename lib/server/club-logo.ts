// Gli stemmi caricati da file stanno nel database come testo «data:». Nelle pagine va solo
// l'indirizzo: quaranta immagini dentro ogni pagina la renderebbero pesante.
import { createHash } from "node:crypto";
import type { ClubBadgeOverride } from "@/lib/club-colors";

const DATA = /^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,([A-Za-z0-9+/=]+)$/;

export function decodeLogo(value: string | null | undefined) {
  const match = value ? DATA.exec(value) : null;
  return match ? { type: match[1], bytes: new Uint8Array(Buffer.from(match[2], "base64")) } : null;
}

export function lightBadges(badges: ClubBadgeOverride[]): ClubBadgeOverride[] {
  return badges.map((badge) => {
    if (!badge.logoUrl || !decodeLogo(badge.logoUrl)) return badge;
    const version = createHash("sha1").update(badge.logoUrl).digest("hex").slice(0, 10);
    return { ...badge, logoUrl: `/api/club-logo/${encodeURIComponent(badge.code)}?v=${version}` };
  });
}
