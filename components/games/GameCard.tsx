import type { ReactNode } from "react";
import { TeamBadge } from "@/components/TeamBadge";
import { SERIE_A_CLUBS } from "@/lib/club-colors";
import { PREMIER_CLUBS } from "@/lib/premier/clubs";

/** I club della Serie A mostrati nelle schede (senza le tre neopromosse non ancora in campo). */
export const SERIE_A_HOME_CLUBS = SERIE_A_CLUBS.filter(({ code }) => !["cremonese", "pisa", "verona"].includes(code));
export { PREMIER_CLUBS };

type Club = { code: string; name: string };

/**
 * La scheda di un gioco: la stessa nella pagina iniziale (solo da guardare) e in «Scegli il gioco» (si tocca per entrare).
 * Con `onClick` diventa un pulsante; i club o, in loro assenza, la descrizione stanno sotto il titolo.
 */
export function GameCard({ logo, title, subtitle, clubs, clubsLabel, description, note, onClick }: {
  logo: ReactNode;
  title: string;
  subtitle: string;
  clubs?: readonly Club[];
  clubsLabel?: string;
  description?: string;
  note?: string;
  onClick?: () => void;
}) {
  const inner = (
    <>
      {logo}
      <div className="survivor-landing__competition-heading">
        {onClick ? <strong className="survivor-landing__title">{title}</strong> : <h2>{title}</h2>}
        <p>{subtitle}</p>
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
      ) : description ? <p className="survivor-landing__description">{description}</p> : null}
      {note ? <small className="muted survivor-landing__note">{note}</small> : null}
    </>
  );
  return onClick
    ? <button type="button" className="card survivor-landing__competition survivor-landing__competition--button" onClick={onClick}>{inner}</button>
    : <article className="card survivor-landing__competition">{inner}</article>;
}
