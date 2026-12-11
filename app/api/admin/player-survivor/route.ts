import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";
import { adminDetail, adminList, runAdminAction, type AdminAction } from "@/lib/server/player-survivor/service";

export async function GET(request: Request) {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    const id = new URL(request.url).searchParams.get("id");
    return NextResponse.json(id ? { detail: await adminDetail(id) } : await adminList());
  } catch (error) {
    return apiError("API /api/admin/player-survivor (GET)", error);
  }
}

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    const { id, note } = await runAdminAction(await request.json() as AdminAction);
    return NextResponse.json({ ...await adminList(), detail: id ? await adminDetail(id) : null, note });
  } catch (error) {
    return apiError("API /api/admin/player-survivor (POST)", error);
  }
}
