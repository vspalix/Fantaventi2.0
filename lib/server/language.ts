// In che lingua rispondere a chi sta guardando. Nessuna lettura in più: account, cookie e telefono ci sono già.
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { chooseLanguage, LANGUAGE_COOKIE, LANGUAGE_KEY, translator, type Language } from "@/lib/i18n/language";
import { getSessionUser } from "@/lib/server/session";
import { createAdminSupabase } from "@/lib/supabase/admin";

export const getLanguage = cache(async (): Promise<Language> => {
  const [user, jar, sent] = await Promise.all([getSessionUser(), cookies(), headers()]);
  return chooseLanguage({
    signedIn: Boolean(user),
    account: user?.user_metadata?.[LANGUAGE_KEY],
    cookie: jar.get(LANGUAGE_COOKIE)?.value,
    header: sent.get("accept-language"),
  });
});

export async function getT() {
  return translator(await getLanguage());
}

/** Nell'account per le schermate, nel profilo per quello che parte dal server (notifiche). */
export async function saveLanguage(userId: string, language: Language) {
  const admin = createAdminSupabase();
  const [account, profile] = await Promise.all([
    admin.auth.admin.updateUserById(userId, { user_metadata: { [LANGUAGE_KEY]: language } }),
    admin.from("profiles").update({ locale: language }).eq("id", userId),
  ]);
  if (account.error) throw new Error(account.error.message);
  if (profile.error) throw new Error(profile.error.message);
}
