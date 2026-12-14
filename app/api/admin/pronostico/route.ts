import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";
import { adminPronostici, runPronosticoAction, type PronosticoAction } from "@/lib/server/pronostico";

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSuperAdmin();
    await runPronosticoAction(user.id, await request.json() as PronosticoAction);
    return NextResponse.json(await adminPronostici());
  } catch (error) {
    return apiError("API /api/admin/pronostico (POST)", error);
  }
}
