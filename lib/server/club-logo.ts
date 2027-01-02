// Le immagini caricate da file stanno nel database come testo «data:». Nelle pagine e nella memoria
// condivisa va solo l'indirizzo: quaranta stemmi pesano quasi 800 KB, e Vercel conta una lettura ogni 8 KB.
import { createHash } from "node:crypto";
import type { Announcement } from "@/lib/announcements";
import type { ClubBadgeOverride } from "@/lib/club-colors";

const DATA = /^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,([A-Za-z0-9+/=]+)$/;

export function decodeLogo(value: string | null | undefined) {
  const match = value ? DATA.exec(value) : null;
  return match ? { type: match[1], bytes: new Uint8Array(Buffer.from(match[2], "base64")) } : null;
}

const versionOf = (value: string) => createHash("sha1").update(value).digest("hex").slice(0, 10);

/** Un'immagine «data:» diventa il suo indirizzo; i link https restano come sono. */
function lightImage(value: string | null, path: string) {
  return value && decodeLogo(value) ? `${path}?v=${versionOf(value)}` : value;
}

export function lightBadges(badges: ClubBadgeOverride[]): ClubBadgeOverride[] {
  return badges.map((badge) => ({ ...badge, logoUrl: lightImage(badge.logoUrl, `/api/club-logo/${encodeURIComponent(badge.code)}`) }));
}

export function lightAnnouncements(items: Announcement[]): Announcement[] {
  return items.map((item) => ({ ...item, imageUrl: lightImage(item.imageUrl, `/api/announcement-image/${item.id}`) }));
}

/** L'immagine come file a sé: la tengono il telefono e la rete di Vercel, senza rileggere il database. */
export function imageResponse(value: string | null | undefined, version: string | null) {
  const image = decodeLogo(value);
  if (!value || !image) return new Response(null, { status: 404 });
  // L'indirizzo cambia quando cambia l'immagine: solo quello giusto si può tenere a lungo.
  const exact = version === versionOf(value);
  return new Response(image.bytes, {
    headers: {
      "content-type": image.type,
      "cache-control": exact ? "public, max-age=31536000, immutable" : "public, max-age=300",
      ...(exact ? { "vercel-cdn-cache-control": "public, max-age=31536000" } : {}),
      "x-content-type-options": "nosniff",
      // Un SVG aperto da solo non deve poter eseguire niente.
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
