import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";
import { adminDetail, adminList, runAdminAction, type AdminAction } from "@/lib/server/survivor/admin";
import { competitionOf } from "@/lib/survivor/competition";

export async function GET(request: Request) {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    const query = new URL(request.url).searchParams;
    const id = query.get("id");
    return NextResponse.json(id ? { detail: await adminDetail(id) } : await adminList(competitionOf(query.get("game"))));
  } catch (error) {
    return apiError("API /api/admin/survivor (GET)", error);
  }
}

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    const user = await requireSuperAdmin();
    const id = await runAdminAction(user.id, await request.json() as AdminAction);
    return NextResponse.json({ id, detail: id ? await adminDetail(id) : null });
  } catch (error) {
    return apiError("API /api/admin/survivor (POST)", error);
  }
}
