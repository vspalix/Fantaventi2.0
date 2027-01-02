import { apiError } from "@/lib/server/api-error";
import { readClubLogo } from "@/lib/server/club-badges";
import { imageResponse } from "@/lib/server/club-logo";

/** Lo stemma caricato in Admin › Colori sociali, come immagine a sé: il telefono la scarica una volta sola. */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    return imageResponse(await readClubLogo(code), new URL(request.url).searchParams.get("v"));
  } catch (error) {
    return apiError("API /api/club-logo (GET)", error);
  }
}
