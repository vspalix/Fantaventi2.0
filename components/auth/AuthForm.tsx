"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { pendingInvitePath, safeJoinPath, writeInviteCookie } from "@/lib/invite";
import { createBrowserSupabase, createRecoverySupabase } from "@/lib/supabase/browser";
import { useLanguage } from "@/components/i18n/LanguageProvider";
import { LegalLinks } from "@/components/LegalLinks";
import { SHOW_TERMS } from "@/lib/legal";
import { readableError } from "@/lib/feedback";
import { cleanLanguage, LANGUAGE_KEY, translator, type Language } from "@/lib/i18n/language";
import { EMAIL_TAKEN, EMAIL_TAKEN_EN } from "@/lib/email-taken";

function signInMessage(message: string, language: Language) {
  const t = translator(language);
  const text = message.toLowerCase();
  if (text.includes("invalid login") || text.includes("invalid credentials")) return t("Email o password non corretti. Resta qui e riprova.", "Wrong email or password. Stay here and try again.");
  if (text.includes("email not confirmed")) return t("Conferma l'email prima di accedere. Il link è nella casella con cui ti sei registrato.", "Confirm your email before signing in. The link is in the inbox you signed up with.");
  if (text.includes("failed to fetch") || text.includes("network") || text.includes("load failed")) {
    return t("Connessione assente. Resta su questa schermata, controlla la rete e riprova.", "No connection. Stay on this screen, check your network and try again.");
  }
  if (text.includes("rate limit") || text.includes("too many")) return t("Troppi tentativi di fila. Aspetta qualche minuto e riprova.", "Too many attempts in a row. Wait a few minutes and try again.");
  // Gli altri messaggi del servizio di accesso sono in inglese e tecnici: a chi usa l'app non si mostrano.
  return t("Accesso non riuscito. Resta su questa schermata e riprova tra poco.", "Sign-in failed. Stay on this screen and try again shortly.");
}

export function AuthForm({ initialMode = "sign-in", rulesHref = "/regolamento" }: { initialMode?: "sign-in" | "sign-up"; /** Il regolamento del gioco da cui si arriva. */ rulesHref?: string }) {
  const { language, picked, t } = useLanguage();
  const [mode, setMode] = useState<"sign-in" | "sign-up" | "recover">(initialMode);
  const [showPassword, setShowPassword] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [emailConfirm, setEmailConfirm] = useState("");
  /** L'email scritta risulta già registrata: si offre di andare all'accesso. */
  const [taken, setTaken] = useState(false);
  const [password, setPassword] = useState("");
  const [acceptRules, setAcceptRules] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const next = safeJoinPath(new URLSearchParams(window.location.search).get("next"));
    if (!next) return;
    const code = new URLSearchParams(next.slice(next.indexOf("?") + 1)).get("code");
    if (code) writeInviteCookie(code);
  }, []);

  // Un messaggio già a schermo resterebbe nella lingua di prima.
  useEffect(() => {
    setError(null);
    setNotice(null);
  }, [language]);

  function switchMode(next: "sign-in" | "sign-up" | "recover") {
    setMode(next);
    setTaken(false);
    setError(null);
    setNotice(null);
  }

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const supabase = createBrowserSupabase();
      const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) {
        setError(signInMessage(result.error.message, language));
        return;
      }
      // Chi ha toccato la lingua in questa schermata la ritrova nell'account. Se il salvataggio non riesce si entra lo stesso:
      // il guasto lo segnala l'API e la lingua si cambia da Account.
      if (picked && picked !== cleanLanguage(result.data.user?.user_metadata?.[LANGUAGE_KEY])) {
        await fetch("/api/account/language", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ language: picked }),
        }).catch(() => null);
      }
      window.location.assign(pendingInvitePath());
    } catch (reason) {
      setError(readableError(reason, t("Accesso non riuscito. Resta su questa schermata e riprova.", "Sign-in failed. Stay on this screen and try again."), language));
    } finally {
      setPending(false);
    }
  }

  async function signUp(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setTaken(false);
    if (email.trim().toLowerCase() !== emailConfirm.trim().toLowerCase()) {
      setError(t("Le due email non coincidono. Controlla e riprova.", "The two emails don't match. Check them and try again."));
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName, lastName, username, phone, email, emailConfirm, password, acceptRules, language }),
      });
      const body = (await response.json()) as { error?: string; email?: string };
      if (!response.ok) {
        setError(body.error ?? t("Registrazione non riuscita.", "Sign-up failed."));
        setTaken(response.status === 409 && (body.error === EMAIL_TAKEN || body.error === EMAIL_TAKEN_EN));
        return;
      }
      const supabase = createBrowserSupabase();
      const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) {
        setError(signInMessage(result.error.message, language));
        return;
      }
      window.location.assign(pendingInvitePath());
    } catch (reason) {
      setError(readableError(reason, t("Registrazione non riuscita. Resta su questa schermata e riprova.", "Sign-up failed. Stay on this screen and try again."), language));
    } finally {
      setPending(false);
    }
  }

  async function recover(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = createRecoverySupabase();
      const redirectTo = `${window.location.origin}/accesso/nuova-password`;
      const result = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
      if (result.error) {
        setError(signInMessage(result.error.message, language));
        return;
      }
      setNotice(t("Se l'email è registrata, ti abbiamo inviato il link per scegliere una nuova password.", "If this email is registered, we've sent you a link to choose a new password."));
    } catch (reason) {
      setError(readableError(reason, t("Recupero non riuscito. Resta su questa schermata e riprova.", "Recovery failed. Stay on this screen and try again."), language));
    } finally {
      setPending(false);
    }
  }

  if (mode === "recover") {
    return (
      <form className="stack" onSubmit={(event) => void recover(event)}>
        <h1 className="section-title">{t("Recupera la password", "Recover your password")}</h1>
        <p className="lede">{t("Ti inviamo un link per sceglierne una nuova.", "We'll send you a link to choose a new one.")}</p>
        <label>
          Email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
        </label>
        {error ? <p className="banner">{error}</p> : null}
        {notice ? <p className="banner ok">{notice}</p> : null}
        <button className="primary" type="submit" disabled={pending}>{pending ? t("Invio…", "Sending…") : t("Invia il link", "Send the link")}</button>
        <p><button className="text-button" type="button" onClick={() => switchMode("sign-in")}>{t("Torna all'accesso", "Back to sign-in")}</button></p>
        <LegalLinks />
      </form>
    );
  }

  if (mode === "sign-in") {
    return (
      <form className="stack" onSubmit={(event) => void signIn(event)}>
        <h1 className="section-title">{t("Accedi", "Sign in")}</h1>
        <p className="lede">{t("Entra con l'email e la password dell'account.", "Use your account email and password.")}</p>
        <label>
          Email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
        </label>
        <label>
          Password
          <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
        </label>
        <label className="check">
          <input type="checkbox" checked={showPassword} onChange={(event) => setShowPassword(event.target.checked)} />
          <span>{t("Mostra la password", "Show password")}</span>
        </label>
        {error ? <p className="banner">{error}</p> : null}
        <button className="primary" type="submit" disabled={pending}>{pending ? t("Accedo…", "Signing in…") : t("Accedi", "Sign in")}</button>
        <p><button className="text-button" type="button" onClick={() => switchMode("recover")}>{t("Password dimenticata", "Forgot your password?")}</button></p>
        <p>{t("Non hai un account?", "No account yet?")} <button className="text-button" type="button" onClick={() => switchMode("sign-up")}>{t("Registrati", "Sign up")}</button></p>
        <LegalLinks />
      </form>
    );
  }

  return (
    <form className="stack" onSubmit={(event) => void signUp(event)}>
      <h1 className="section-title">{t("Crea l'account", "Create your account")}</h1>
      <p className="lede">{t("Lo username è il nome che vedono gli altri. Nome e cognome li vede solo l'organizzatore.", "Your username is the name other players see. Only the organiser sees your first and last name.")}</p>
      <label>
        Username
        <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="nickname" autoCapitalize="none" minLength={3} maxLength={20} pattern="[A-Za-z0-9_.\-]{3,20}" title={t("Da 3 a 20 lettere, numeri, punti, trattini o underscore", "3 to 20 letters, numbers, dots, hyphens or underscores")} required />
        <small className="muted" data-bad={username !== "" && !/^[A-Za-z0-9_.\-]{3,20}$/.test(username)}>{t("Da 3 a 20 caratteri: lettere, numeri, punto, trattino o underscore.", "3 to 20 characters: letters, numbers, dot, hyphen or underscore.")}</small>
      </label>
      <label>
        {t("Nome", "First name")}
        <input value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" minLength={2} maxLength={40} required />
      </label>
      <label>
        {t("Cognome", "Last name")}
        <input value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" minLength={2} maxLength={40} required />
      </label>
      <label>
        Email
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
      </label>
      <label>
        {t("Ripeti l'email", "Repeat your email")}
        <input type="email" value={emailConfirm} onChange={(event) => setEmailConfirm(event.target.value)} autoComplete="email" required />
      </label>
      <label>
        {t("Password (almeno 8 caratteri)", "Password (at least 8 characters)")}
        <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} required />
      </label>
      <label className="check">
        <input type="checkbox" checked={showPassword} onChange={(event) => setShowPassword(event.target.checked)} />
        <span>{t("Mostra la password", "Show password")}</span>
      </label>
      <label>
        {t("Telefono (facoltativo)", "Phone (optional)")}
        <input value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" inputMode="tel" />
      </label>
      <label className="check">
        <input type="checkbox" checked={acceptRules} onChange={(event) => setAcceptRules(event.target.checked)} required />
        <span>
          {t("Accetto ", "I accept the ")}
          {SHOW_TERMS ? <>{t("i ", "")}<Link href="/termini" target="_blank">{t("termini", "terms")}</Link>, </> : null}
          {t("l'", "")}<Link href="/privacy" target="_blank">{t("informativa privacy", "privacy notice")}</Link>
          {t(" e il ", " and the ")}<Link href={rulesHref} target="_blank">{t("regolamento", "rules")}</Link>.
        </span>
      </label>
      <p className="small muted">{t("Salviamo email e telefono anche per proporti nuovi giochi. Se non vuoi, basta dircelo.", "We also keep your email and phone to tell you about new games. If you'd rather we didn't, just let us know.")}</p>
      {error ? <p className="banner" role="alert">{error}</p> : null}
      {taken ? <button className="ghost" type="button" onClick={() => switchMode("sign-in")}>{t("Accedi con questa email", "Sign in with this email")}</button> : null}
      <button className="primary" type="submit" disabled={pending || !acceptRules}>{pending ? t("Creo l'account…", "Creating your account…") : t("Crea account", "Create account")}</button>
      <p>{t("Hai già un account?", "Already have an account?")} <button className="text-button" type="button" onClick={() => switchMode("sign-in")}>{t("Accedi", "Sign in")}</button></p>
      <LegalLinks />
    </form>
  );
}
