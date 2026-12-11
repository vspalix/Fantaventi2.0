"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** Le prime schermate che si vedono entrando: lì la fascia salta all'occhio. */
const HOMES = ["/", "/giochi", "/survivor", "/last-man-standing"];
/** Il link già toccato su questo dispositivo. Con un gruppo nuovo la fascia ricompare. */
const TAPPED = "fv-telegram-tapped";

/**
 * Il tasto per il gruppo Telegram. Senza link salvato dall'admin non compare nulla.
 * Con `onlyHomes` sta in cima alle prime schermate e se ne va dopo il primo tocco.
 */
export function TelegramGroupCard({ url, onlyHomes = false }: { url: string; onlyHomes?: boolean }) {
  const pathname = usePathname();
  const [tapped, setTapped] = useState(false);

  useEffect(() => {
    try {
      setTapped(window.localStorage.getItem(TAPPED) === url);
    } catch {
      // Memoria del browser non disponibile: la fascia resta.
    }
  }, [url]);

  if (!url || (onlyHomes && (tapped || !HOMES.includes(pathname)))) return null;

  function remember() {
    try {
      window.localStorage.setItem(TAPPED, url);
    } catch {
      return;
    }
    setTapped(true);
  }

  return (
    <a className="tg-join" href={url} target="_blank" rel="noopener noreferrer" onClick={remember}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M21.5 4.2 18.4 19c-.2 1-.9 1.3-1.7.8l-4.7-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.3-4.8 8.8-7.9c.4-.3-.1-.5-.6-.2L6.4 13 1.7 11.5c-1-.3-1-1 .2-1.5L20.2 3c.8-.3 1.6.2 1.3 1.2z" fill="currentColor" />
      </svg>
      <span>
        <strong>Entra nel gruppo Telegram</strong>
        <small>Avvisi e chiacchiere con tutti i giocatori</small>
      </span>
      <b>Entra</b>
    </a>
  );
}
