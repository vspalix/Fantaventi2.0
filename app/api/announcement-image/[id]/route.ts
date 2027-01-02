import { readAnnouncementImage } from "@/lib/server/announcements";
import { apiError } from "@/lib/server/api-error";
import { imageResponse } from "@/lib/server/club-logo";

/** La locandina di un annuncio acceso, come immagine a sé: nelle pagine va solo l'indirizzo. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return imageResponse(await readAnnouncementImage(id), new URL(request.url).searchParams.get("v"));
  } catch (error) {
    return apiError("API /api/announcement-image (GET)", error);
  }
}
