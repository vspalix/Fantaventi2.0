import { NextResponse } from "next/server";
import { messageIn } from "@/lib/i18n/messages";
import { reportError } from "@/lib/server/error-report";
import { describeForUser, isFrameworkSignal } from "@/lib/server/error-text";
import { getLanguage } from "@/lib/server/language";

/** Il messaggio da mostrare. Se il guasto è nostro, parte anche la segnalazione. */
export function publicError(where: string, error: unknown) {
  if (isFrameworkSignal(error)) throw error;
  const view = describeForUser(error);
  if (view.report) void reportError(where, error);
  return view;
}

/** La risposta di un'API che non è riuscita, nella lingua di chi la riceve. */
export async function apiError(where: string, error: unknown) {
  const { message, status } = publicError(where, error);
  // Se non si riesce a sapere la lingua, l'errore vero si mostra lo stesso, in italiano.
  const language = await getLanguage().catch(() => "it" as const);
  return NextResponse.json({ error: messageIn(language, message) }, { status });
}
