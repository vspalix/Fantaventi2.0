import Link from "next/link";
import type { ReactNode } from "react";
import { TeamBadge } from "@/components/TeamBadge";
import { SERIE_A_CLUBS } from "@/lib/club-colors";
import type { Translate } from "@/lib/i18n/language";
import type { GameId } from "@/lib/games";
import { PREMIER_CLUBS } from "@/lib/premier/clubs";

/** I club della Serie A mostrati nelle schede (senza le tre neopromosse non ancora in campo). */
export const SERIE_A_HOME_CLUBS = SERIE_A_CLUBS.filter(({ code }) => !["cremonese", "pisa", "verona"].includes(code));
export { PREMIER_CLUBS };

export const fantaventiTagline = (t: Translate) => t("Venti calciatori, una formazione a giornata.", "Twenty players, one line-up every matchday.");
export const fantaventiChips = (t: Translate) => t(["20 calciatori", "Uno per club", "Leghe con gli amici"], ["20 players", "One per club", "Leagues with friends"]);
export const playerSurvivorTagline = (t: Translate) => t("Un difensore, un centrocampista e un attaccante a giornata.", "One defender, one midfielder and one forward every matchday.");
export const playerSurvivorChips = (t: Translate) => t(["Difensore", "Centrocampista", "Attaccante"], ["Defender", "Midfielder", "Forward"]);

/** I bollini sulle schede, uguali nella pagina iniziale e in «Scegli il gioco». All'apertura del gioco basta togliere la sua voce. */
export const GAME_BADGES: Partial<Record<GameId, string>> = { lms: "Coming soon" };

type Club = { code: string; name: string };

/**
 * La scheda di un gioco: la stessa nella pagina iniziale (solo da guardare) e in «Scegli il gioco» (si tocca per entrare).
 * Con `onClick` diventa un pulsante; i club o, in loro assenza, le etichette stanno sotto il titolo.
 */
export function GameCard({ logo, title, subtitle, clubs, clubsLabel, chips, chipsLabel, note, status, badge, onClick, href }: {
  logo: ReactNode;
  title: string;
  subtitle: string;
  clubs?: readonly Club[];
  clubsLabel?: string;
  chips?: readonly string[];
  chipsLabel?: string;
  note?: string;
  /** Se ci si può ancora iscrivere, per esempio «Iscrizioni aperte». */
  status?: string;
  /** Il bollino davanti alla scheda, che va in sottofondo (per esempio «Coming soon»): prende il posto di `status` e la scheda non si tocca. */
  badge?: string;
  onClick?: () => void;
  /** Per chi non ha fatto l'accesso: la scheda porta alla pagina del gioco. */
  href?: string;
}) {
  const inner = (
    <>
      {badge ? <span className="survivor-landing__badge">{badge}</span> : null}
      {logo}
      <div className="survivor-landing__competition-heading">
        {badge || onClick || href ? <strong className="survivor-landing__title">{title}</strong> : <h2>{title}</h2>}
        <p>{subtitle}</p>
        {status && !badge ? <small className="survivor-landing__status">{status}</small> : null}
      </div>
      {clubs ? (
        <ul className="survivor-landing__teams" aria-label={clubsLabel}>
          {clubs.map((club) => (
            <li key={club.code} className="survivor-team-logo">
              <span role="img" aria-label={`Logo ${club.name}`}>
                <TeamBadge teamName={club.name} size={30} />
              </span>
            </li>
          ))}
        </ul>
      ) : chips ? (
        <ul className="survivor-landing__chips" aria-label={chipsLabel}>
          {chips.map((chip) => <li key={chip}>{chip}</li>)}
        </ul>
      ) : null}
      {note ? <small className="muted survivor-landing__note">{note}</small> : null}
    </>
  );
  if (badge) return <article className="card survivor-landing__competition">{inner}</article>;
  if (href) return <Link className="card survivor-landing__competition survivor-landing__competition--button" href={href}>{inner}</Link>;
  return onClick
    ? <button type="button" className="card survivor-landing__competition survivor-landing__competition--button" onClick={onClick}>{inner}</button>
    : <article className="card survivor-landing__competition">{inner}</article>;
}

/** La scritta sotto il nome dei giochi a torneo. */
export function entryLabel(status: "open" | "closed" | "none" | undefined, t: Translate) {
  return status === "open" ? t("Iscrizioni aperte", "Entries open") : status === "closed" ? t("Torneo in corso: iscrizioni chiuse", "Tournament under way: entries closed") : status === "none" ? t("Nessun torneo aperto", "No open tournament") : undefined;
}
