import { LANGUAGE_KEY } from "@/lib/i18n/language";
import { EMAIL_TAKEN } from "@/lib/email-taken";
import { cleanRegistration, type RegistrationInput } from "@/lib/registration";
import { createAdminSupabase } from "@/lib/supabase/admin";

export type { RegistrationInput } from "@/lib/registration";

function fail(message: string, status: number) {
  const error = new Error(message);
  (error as Error & { status: number }).status = status;
  return error;
}

function alreadyRegistered(message: string) {
  return /already registered|already been registered|email_exists|user already exists|duplicate/i.test(message);
}

function missingProfileColumns(message: string) {
  return /column|schema cache|could not find/i.test(message) && /email|first_name|last_name|phone/i.test(message);
}

export async function registerAccount(input: RegistrationInput) {
  const { firstName, lastName, phone, email, password, username, language } = cleanRegistration(input);

  const admin = createAdminSupabase();
  const pattern = username.replace(/[%_\\]/g, "\\$&");
  const takenName = await admin.from("profiles").select("id").ilike("display_name", pattern).maybeSingle();
  if (takenName.error && !missingProfileColumns(takenName.error.message)) throw new Error(takenName.error.message);
  if (takenName.data) throw fail("Questo username è già in uso.", 409);

  // «_» e «%» in un'email sono caratteri veri, non jolly: senza protezione un'email diversa risulterebbe già presa.
  const existing = await admin.from("profiles").select("id").ilike("email", email.replace(/[%_\\]/g, "\\$&")).maybeSingle();
  if (existing.error && !missingProfileColumns(existing.error.message)) throw new Error(existing.error.message);
  if (existing.data) throw fail(EMAIL_TAKEN, 409);

  const created = await admin.auth.admin.createUser({
    email,
    password,
    // RIMANDATO, deciso dal proprietario il 14/12/2026: da fare più avanti, non è un difetto da segnalare nei controlli.
    // Email confermata da subito e nessun limite alle iscrizioni a raffica: si cambia quando ci sarà un servizio email vero.
    email_confirm: true,
    // Solo quello che è stato scritto.
    user_metadata: Object.fromEntries(
      Object.entries({ first_name: firstName, last_name: lastName, phone, [LANGUAGE_KEY]: language }).filter(([, value]) => value !== null),
    ),
  });
  if (created.error || !created.data.user) {
    const message = created.error?.message ?? "Registrazione non riuscita.";
    if (alreadyRegistered(message)) throw fail(EMAIL_TAKEN, 409);
    throw new Error(message);
  }

  const userId = created.data.user.id;
  const profile = await admin.from("profiles").upsert({
    id: userId,
    email,
    first_name: firstName,
    last_name: lastName,
    phone,
    display_name: username,
    locale: language,
  }, { onConflict: "id" });
  if (profile.error) {
    await admin.auth.admin.deleteUser(userId);
    if (missingProfileColumns(profile.error.message)) {
      throw fail("Per salvare nome, telefono ed email esegui profile_identity.sql.", 409);
    }
    throw new Error(profile.error.message);
  }

  return { email, userId };
}
