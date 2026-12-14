import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";
import { ambassadorAdminList, decideAmbassador, setAmbassadorPaid } from "@/lib/server/survivor/ambassador";

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSuperAdmin();
    const body = await request.json() as { action?: string; id?: string; paid?: boolean };
    const id = body.id ?? "";
    if (body.action === "approve" || body.action === "reject") await decideAmbassador(user.id, id, body.action === "approve");
    else if (body.action === "paid") await setAmbassadorPaid(user.id, id, body.paid === true);
    else return NextResponse.json({ error: "Azione non prevista." }, { status: 400 });
    return NextResponse.json(await ambassadorAdminList());
  } catch (error) {
    return apiError("API /api/admin/ambassador (POST)", error);
  }
}
