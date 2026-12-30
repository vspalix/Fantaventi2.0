"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { pendingInvitePath, safeJoinPath, writeInviteCookie } from "@/lib/invite";
import { createBrowserSupabase, createRecoverySupabase } from "@/lib/supabase/browser";
import { LegalLinks } from "@/components/LegalLinks";
import { SHOW_TERMS } from "@/lib/legal";
import { readableError } from "@/lib/feedback";

function signInMessage(message: string) {
  const text = message.toLowerCase();
  if (text.includes("invalid login") || text.includes("invalid credentials")) return "Email o password non corretti. Resta qui e riprova.";
  if (text.includes("email not confirmed")) return "Conferma l'email prima di accedere. Il link è nella casella con cui ti sei registrato.";
  if (text.includes("failed to fetch") || text.includes("network") || text.includes("load failed")) {
    return "Connessione assente. Resta su questa schermata, controlla la rete e riprova.";
  }
  if (text.includes("rate limit") || text.includes("too many")) return "Troppi tentativi di fila. Aspetta qualche minuto e riprova.";
  // Gli altri messaggi del servizio di accesso sono in inglese e tecnici: a chi usa l'app non si mostrano.
  return "Accesso non riuscito. Resta su questa schermata e riprova tra poco.";
}

export function AuthForm({ initialMode = "sign-in", rulesHref = "/regolamento" }: { initialMode?: "sign-in" | "sign-up"; /** Il regolamento del gioco da cui si arriva. */ rulesHref?: string }) {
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
        setError(signInMessage(result.error.message));
        return;
      }
      window.location.assign(pendingInvitePath());
    } catch (reason) {
      setError(readableError(reason, "Accesso non riuscito. Resta su questa schermata e riprova."));
    } finally {
      setPending(false);
    }
  }

  async function signUp(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setTaken(false);
    if (email.trim().toLowerCase() !== emailConfirm.trim().toLowerCase()) {
      setError("Le due email non coincidono. Controlla e riprova.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName, lastName, username, phone, email, emailConfirm, password, acceptRules }),
      });
      const body = (await response.json()) as { error?: string; email?: string };
      if (!response.ok) {
        setError(body.error ?? "Registrazione non riuscita.");
        setTaken(response.status === 409 && /email è già registrata/i.test(body.error ?? ""));
        return;
      }
      const supabase = createBrowserSupabase();
      const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) {
        setError(signInMessage(result.error.message));
        return;
      }
      window.location.assign(pendingInvitePath());
    } catch (reason) {
      setError(readableError(reason, "Registrazione non riuscita. Resta su questa schermata e riprova."));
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
        setError(signInMessage(result.error.message));
        return;
      }
      setNotice("Se l'email è registrata, ti abbiamo inviato il link per scegliere una nuova password.");
    } catch (reason) {
      setError(readableError(reason, "Recupero non riuscito. Resta su questa schermata e riprova."));
    } finally {
      setPending(false);
    }
  }

  if (mode === "recover") {
    return (
      <form className="stack" onSubmit={(event) => void recover(event)}>
        <h1 className="section-title">Recupera la password</h1>
        <p className="lede">Ti inviamo un link per sceglierne una nuova.</p>
        <label>
          Email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
        </label>
        {error ? <p className="banner">{error}</p> : null}
        {notice ? <p className="banner ok">{notice}</p> : null}
        <button className="primary" type="submit" disabled={pending}>{pending ? "Invio…" : "Invia il link"}</button>
        <p><button className="text-button" type="button" onClick={() => switchMode("sign-in")}>Torna all&apos;accesso</button></p>
        <LegalLinks />
      </form>
    );
  }

  if (mode === "sign-in") {
    return (
      <form className="stack" onSubmit={(event) => void signIn(event)}>
        <h1 className="section-title">Accedi</h1>
        <p className="lede">Entra con l&apos;email e la password dell&apos;account.</p>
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
          <span>Mostra la password</span>
        </label>
        {error ? <p className="banner">{error}</p> : null}
        <button className="primary" type="submit" disabled={pending}>{pending ? "Accedo…" : "Accedi"}</button>
        <p><button className="text-button" type="button" onClick={() => switchMode("recover")}>Password dimenticata</button></p>
        <p>Non hai un account? <button className="text-button" type="button" onClick={() => switchMode("sign-up")}>Registrati</button></p>
        <LegalLinks />
      </form>
    );
  }

  return (
    <form className="stack" onSubmit={(event) => void signUp(event)}>
      <h1 className="section-title">Crea l&apos;account</h1>
      <p className="lede">Bastano username, email e password. Lo username è il nome che vedono gli altri.</p>
      <label>
        Username
        <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="nickname" autoCapitalize="none" minLength={3} maxLength={20} pattern="[A-Za-z0-9_.\-]{3,20}" title="Da 3 a 20 lettere, numeri, punti, trattini o underscore" required />
        <small className="muted" data-bad={username !== "" && !/^[A-Za-z0-9_.\-]{3,20}$/.test(username)}>Da 3 a 20 caratteri: lettere, numeri, punto, trattino o underscore.</small>
      </label>
      <label>
        Email
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
      </label>
      <label>
        Ripeti l&apos;email
        <input type="email" value={emailConfirm} onChange={(event) => setEmailConfirm(event.target.value)} autoComplete="email" required />
      </label>
      <label>
        Password (almeno 8 caratteri)
        <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} required />
      </label>
      <label className="check">
        <input type="checkbox" checked={showPassword} onChange={(event) => setShowPassword(event.target.checked)} />
        <span>Mostra la password</span>
      </label>
      <details className="optional-fields">
        <summary>Nome e telefono (facoltativi)</summary>
        <div className="stack">
          <label>
            Nome
            <input value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" />
          </label>
          <label>
            Cognome
            <input value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" />
          </label>
          <label>
            Telefono
            <input value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" inputMode="tel" />
          </label>
        </div>
      </details>
      <label className="check">
        <input type="checkbox" checked={acceptRules} onChange={(event) => setAcceptRules(event.target.checked)} required />
        <span>Accetto {SHOW_TERMS ? <>i <Link href="/termini" target="_blank">termini</Link>, </> : null}l&apos;<Link href="/privacy" target="_blank">informativa privacy</Link> e il <Link href={rulesHref} target="_blank">regolamento</Link>.</span>
      </label>
      <p className="small muted">Salviamo email e telefono anche per proporti nuovi giochi. Se non vuoi, basta dircelo.</p>
      {error ? <p className="banner" role="alert">{error}</p> : null}
      {taken ? <button className="ghost" type="button" onClick={() => switchMode("sign-in")}>Accedi con questa email</button> : null}
      <button className="primary" type="submit" disabled={pending || !acceptRules}>{pending ? "Creo l'account…" : "Crea account"}</button>
      <p>Hai già un account? <button className="text-button" type="button" onClick={() => switchMode("sign-in")}>Accedi</button></p>
      <LegalLinks />
    </form>
  );
}
