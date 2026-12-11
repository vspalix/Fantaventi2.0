import { NextResponse } from "next/server";
import { TELEGRAM_JOINED_KEY, telegramToShow } from "@/lib/games";
import { apiError } from "@/lib/server/api-error";
import { assertServiceEnv } from "@/lib/server/catalog";
import { readTelegramGroup } from "@/lib/server/platform-settings";
import { requireSessionUser } from "@/lib/server/session";
import { createAdminSupabase } from "@/lib/supabase/admin";

/** Ricorda sull'account che il tasto del gruppo è stato toccato: poi non si vede più, su nessun dispositivo. */
export async function POST() {
  try {
    assertServiceEnv();
    const user = await requireSessionUser();
    // Il link si prende dalle impostazioni, non da chi chiama: sull'account non finiscono testi a piacere.
    const link = await readTelegramGroup();
    if (telegramToShow(link, user.app_metadata)) {
      // Supabase unisce le chiavi: il resto dei dati dell'account non cambia.
      const saved = await createAdminSupabase().auth.admin.updateUserById(user.id, { app_metadata: { [TELEGRAM_JOINED_KEY]: link } });
      if (saved.error) throw new Error(`Database error su gruppo Telegram: ${saved.error.message}`);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError("API /api/telegram/joined (POST)", error);
  }
}
