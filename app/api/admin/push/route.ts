import { NextResponse } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { requireSuperAdmin } from "@/lib/server/platform-role";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { NOTIFICATION_KINDS } from "@/lib/notification-templates";

export async function POST(request: Request) {
  try {
    assertServiceEnv();
    await requireSuperAdmin();
    const body = (await request.json()) as {
      templates?: { kind: string; title: string; body: string; enabled: boolean }[];
    };
    if (!body.templates) return NextResponse.json({ error: "Mancano gli avvisi da salvare." }, { status: 400 });
    const admin = createAdminSupabase();
    const rows = body.templates.filter((item) => (NOTIFICATION_KINDS as string[]).includes(item.kind));
    if (rows.some((item) => item.title.trim().length < 2 || item.body.trim().length < 2)) {
      return NextResponse.json({ error: "Ogni avviso deve avere titolo e testo." }, { status: 400 });
    }
    const saved = await admin.from("notification_templates").upsert(rows.map((item) => ({
      kind: item.kind,
      title: item.title.trim(),
      body: item.body.trim(),
      enabled: Boolean(item.enabled),
    })));
    if (saved.error) {
      if (/notification_templates|schema cache|could not find|relation/i.test(saved.error.message)) {
        return NextResponse.json({ error: "Gli avvisi automatici non si possono salvare: manca la tabella nel database." }, { status: 409 });
      }
      throw new Error(saved.error.message);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError("API /api/admin/push (POST)", error);
  }
}
