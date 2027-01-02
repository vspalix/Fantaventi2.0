"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/i18n/LanguageProvider";
import { markTelegramJoined } from "@/lib/telegram-client";

/** Le prime schermate che si vedono entrando: lì il riquadro salta all'occhio. */
const HOMES = ["/", "/giochi", "/survivor", "/last-man-standing"];

/**
 * Il riquadro del gruppo Telegram. `url` arriva vuoto se l'admin non ha messo il link o se la
 * persona ha già toccato «Entra». Con `onlyHomes` sta in cima alle prime schermate.
 */
export function TelegramGroupCard({ url, onlyHomes = false }: { url: string; onlyHomes?: boolean }) {
  const t = useT();
  const pathname = usePathname();
  const router = useRouter();
  const [tapped, setTapped] = useState("");

  if (!url || tapped === url || (onlyHomes && !HOMES.includes(pathname))) return null;

  /** «No grazie»: come chi è già entrato, il riquadro non torna più su questo account. */
  function dismiss() {
    setTapped(url);
    markTelegramJoined(() => router.refresh());
  }

  function join() {
    // Un attimo dopo, così il tocco fa in tempo ad aprire Telegram.
    window.setTimeout(() => setTapped(url), 300);
    markTelegramJoined(() => router.refresh());
  }

  return (
    <section className="card tg-card" aria-label={t("Gruppo Telegram", "Telegram group")}>
      <p>{t("Unisciti alla community e ricevi le novità sui giochi", "Join the community and get the latest news about the games")}</p>
      <a className="tg-btn" href={url} target="_blank" rel="noopener noreferrer" onClick={join}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M21.5 4.2 18.4 19c-.2 1-.9 1.3-1.7.8l-4.7-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.3-4.8 8.8-7.9c.4-.3-.1-.5-.6-.2L6.4 13 1.7 11.5c-1-.3-1-1 .2-1.5L20.2 3c.8-.3 1.6.2 1.3 1.2z" fill="currentColor" />
        </svg>
        Telegram
      </a>
      <button type="button" className="tg-close" aria-label={t("Chiudi, non mostrarlo più", "Close, don't show this again")} onClick={dismiss}>×</button>
    </section>
  );
}
