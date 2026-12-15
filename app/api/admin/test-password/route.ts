import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { writeAdminAudit } from "@/lib/server/audit";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";
import { renewTestPasswords } from "@/lib/server/test-password";

export const maxDuration = 60;

/** Collaudo › Squadre di test: una password nuova per tutte le utenze di prova. */
export async function POST() {
  try {
    assertServiceEnv();
    const admin = await requireSuperAdmin();
    const result = await renewTestPasswords();
    await writeAdminAudit(admin.id, { action: "sandbox.password", targetType: "platform", detail: { changed: result.changed } });
    return NextResponse.json(result);
  } catch (error) {
    return apiError("API /api/admin/test-password (POST)", error);
  }
}
