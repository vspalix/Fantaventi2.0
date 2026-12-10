import { apiError } from "@/lib/server/api-error";
import { loadClubBadgeOverrides } from "@/lib/server/club-badges";
import { decodeLogo } from "@/lib/server/club-logo";

/** Lo stemma caricato in Admin › Colori sociali, come immagine a sé: il telefono la scarica una volta sola. */
export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const logo = decodeLogo((await loadClubBadgeOverrides()).find((badge) => badge.code === code)?.logoUrl);
    if (!logo) return new Response(null, { status: 404 });
    return new Response(logo.bytes, {
      headers: {
        "content-type": logo.type,
        // L'indirizzo cambia quando cambia lo stemma.
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        // Un SVG aperto da solo non deve poter eseguire niente.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch (error) {
    return apiError("API /api/club-logo (GET)", error);
  }
}
