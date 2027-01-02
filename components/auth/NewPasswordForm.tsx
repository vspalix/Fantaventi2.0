"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "@/components/i18n/LanguageProvider";
import { pendingInvitePath } from "@/lib/invite";
import { expiredLink, passwordMessage, readRecoveryAddress, type RecoveryAddress } from "@/lib/password-recovery";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { readableError } from "@/lib/feedback";

export function NewPasswordForm() {
  const { language, t } = useLanguage();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Il link aperto non vale più: il messaggio segue la lingua scelta. */
  const [expired, setExpired] = useState(false);
  const [pending, setPending] = useState(false);
  const address = useRef<RecoveryAddress>({ kind: "none" });

  useEffect(() => {
    const found = readRecoveryAddress(window.location.search, window.location.hash);
    if (found.kind === "none") return;
    address.current = found;
    if (found.kind === "error") setExpired(true);
    // I codici del link non restano nella barra degli indirizzi.
    if (found.kind !== "code") window.history.replaceState(null, "", window.location.pathname);
  }, []);

  useEffect(() => setError(null), [language]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) {
      setError(t("La password deve avere almeno 8 caratteri.", "Your password must be at least 8 characters long."));
      return;
    }
    if (password !== confirm) {
      setError(t("Le due password non coincidono.", "The two passwords don't match."));
      return;
    }
    setPending(true);
    setError(null);
    try {
      const supabase = createBrowserSupabase();
      // Il link si consuma solo ora: le anteprime delle chat non lo bruciano.
      const link = address.current;
      if (link.kind === "error") {
        setExpired(true);
        return;
      }
      if (link.kind === "token" || link.kind === "session") {
        const opened = link.kind === "token"
          ? await supabase.auth.verifyOtp({ token_hash: link.tokenHash, type: "recovery" })
          : await supabase.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken });
        if (opened.error) {
          setExpired(true);
          return;
        }
        address.current = { kind: "none" };
      }
      const result = await supabase.auth.updateUser({ password });
      if (result.error) {
        setError(passwordMessage(result.error.message, language));
        return;
      }
      await fetch("/api/account/password", { method: "POST" });
      window.location.assign(pendingInvitePath());
    } catch (reason) {
      setError(readableError(reason, t("Aggiornamento non riuscito.", "Update failed."), language));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="stack" onSubmit={(event) => void save(event)}>
      <h1 className="section-title">{t("Nuova password", "New password")}</h1>
      <p className="lede">{t("Scegli la password con cui entrerai da ora.", "Choose the password you'll sign in with from now on.")}</p>
      <label>
        {t("Nuova password", "New password")}
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} required />
      </label>
      <label>
        {t("Ripeti la password", "Repeat the password")}
        <input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" minLength={8} required />
      </label>
      {error || expired ? <p className="banner" role="alert">{error ?? expiredLink(language)}</p> : null}
      <button className="primary" type="submit" disabled={pending}>{t("Salva password", "Save password")}</button>
    </form>
  );
}
