import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";
import { createVenue, setVenueActive, setVenuePaid, venueAdminList } from "@/lib/server/survivor/venues";

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSuperAdmin();
    const body = await request.json() as { action?: string; id?: string; name?: string; tournamentId?: string; active?: boolean; paid?: boolean };
    const id = body.id ?? "";
    if (body.action === "create") await createVenue(user.id, body.name);
    else if (body.action === "active") await setVenueActive(id, body.active === true);
    else if (body.action === "paid") await setVenuePaid(user.id, id, body.tournamentId ?? "", body.paid === true);
    else return NextResponse.json({ error: "Azione non prevista." }, { status: 400 });
    return NextResponse.json(await venueAdminList());
  } catch (error) {
    return apiError("API /api/admin/locali (POST)", error);
  }
}
