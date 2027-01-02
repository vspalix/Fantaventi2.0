import { cache } from "react";
import { ADMIN_BADGES, type ClubBadgeOverride } from "@/lib/club-colors";
import { lightBadges } from "@/lib/server/club-logo";
import { reportUnlessMissing } from "@/lib/server/error-report";
import { shared, SHARED_TAGS } from "@/lib/server/shared-cache";
import { createAdminSupabase, hasServiceSupabaseEnv } from "@/lib/supabase/admin";

const HEX = /^#[0-9a-fA-F]{6}$/;

export function defaultClubBadges(): ClubBadgeOverride[] {
  return ADMIN_BADGES.map((club) => ({
    code: club.code,
    primary: club.colors[0],
    secondary: club.colors[1],
    logoUrl: null,
  }));
}

/** Con le immagini intere, sempre dal database: serve solo all'admin, che le rimanda indietro quando salva. */
export async function readFullClubBadges(): Promise<ClubBadgeOverride[]> {
  const admin = createAdminSupabase();
  const { data, error } = await admin
    .from("club_badges")
    .select("club_code, primary_color, secondary_color, logo_url");
  if (error || !data) throw new Error(error?.message ?? "Stemmi non letti.");
  return data.flatMap((row) => {
    const code = String(row.club_code ?? "");
    const primary = String(row.primary_color ?? "");
    const secondary = String(row.secondary_color ?? "");
    if (!ADMIN_BADGES.some((club) => club.code === code) || !HEX.test(primary) || !HEX.test(secondary)) return [];
    const logo = typeof row.logo_url === "string" && row.logo_url.trim() ? row.logo_url : null;
    return [{ code, primary, secondary, logoUrl: logo }];
  });
}

// In memoria solo colori e indirizzi: la si legge a ogni pagina.
const sharedClubBadges = shared(SHARED_TAGS.clubBadges, 300, async () => lightBadges(await readFullClubBadges()));

/** Lo stemma di un solo club, come sta nel database. */
export async function readClubLogo(code: string): Promise<string | null> {
  if (!ADMIN_BADGES.some((club) => club.code === code)) return null;
  const { data, error } = await createAdminSupabase().from("club_badges").select("logo_url").eq("club_code", code).maybeSingle();
  if (error) throw new Error(error.message);
  return typeof data?.logo_url === "string" ? data.logo_url : null;
}

export const loadClubBadgeOverrides = cache(async (): Promise<ClubBadgeOverride[]> => {
  if (!hasServiceSupabaseEnv()) return [];
  try {
    return await sharedClubBadges();
  } catch (error) {
    reportUnlessMissing("Stemmi dei club", error);
    return [];
  }
});

export function parseClubBadge(input: unknown): ClubBadgeOverride {
  const body = input as { code?: unknown; primary?: unknown; secondary?: unknown; logoUrl?: unknown };
  const code = typeof body.code === "string" ? body.code : "";
  const club = ADMIN_BADGES.find((item) => item.code === code);
  if (!club) throw new Error("Club sconosciuto.");
  const primary = typeof body.primary === "string" ? body.primary : "";
  const secondary = typeof body.secondary === "string" ? body.secondary : "";
  if (!HEX.test(primary) || !HEX.test(secondary)) throw new Error("I colori devono essere esadecimali, per esempio #12A0D7.");
  const logoUrl = typeof body.logoUrl === "string" && body.logoUrl.trim() ? body.logoUrl.trim() : null;
  if (logoUrl && logoUrl.length > 120000) throw new Error("Il logo è troppo pesante. Resta sotto i 40 KB oppure incolla un indirizzo.");
  if (logoUrl && !logoUrl.startsWith("https://") && !logoUrl.startsWith("data:image/")) {
    throw new Error("Il logo deve essere un indirizzo https o un'immagine caricata.");
  }
  return { code, primary, secondary, logoUrl };
}
