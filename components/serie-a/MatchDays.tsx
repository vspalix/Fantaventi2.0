import { Fragment, type ComponentType, type ReactNode } from "react";
import { useLanguage } from "@/components/i18n/LanguageProvider";
import { TeamBadge } from "@/components/TeamBadge";
import { romeDate } from "@/lib/i18n/dates";
import { translator, type Language } from "@/lib/i18n/language";

// Le partite divise per giorno, con orario o risultato: usate dal Calendario Serie A e da Survivor.

export type ListedMatch = {
  id: string;
  /** Null nei tornei di prova: nessun orario. */
  kickoffAt: string | number | null;
  /** Nome breve, usato per lo stemma. */
  home: string;
  away: string;
  homeName: string;
  awayName: string;
  homeGoals: number | null;
  awayGoals: number | null;
  /** Rinviata o sospesa. */
  held?: boolean;
  /** In corso: i gol sono parziali. */
  live?: boolean;
};

/** Le partite sono già in ordine di orario: si aprono i giorni man mano. */
function byDay<T extends ListedMatch>(matches: T[], language: Language) {
  const t = translator(language);
  const days: { name: string; matches: T[] }[] = [];
  for (const match of matches) {
    const name = match.kickoffAt === null
      ? t("Partite", "Matches")
      : `${romeDate(language, { weekday: "long", day: "numeric", month: "long" }, new Date(match.kickoffAt))}${t("", " (Italian time)")}`;
    const last = days[days.length - 1];
    if (last?.name === name) last.matches.push(match);
    else days.push({ name, matches: [match] });
  }
  return days;
}

export function MatchDays<T extends ListedMatch>({
  matches,
  team,
  below,
  badge: Badge = TeamBadge,
}: {
  matches: T[];
  /** Per rendere toccabile una squadra; senza, si vedono solo stemma e nome. */
  team?: (match: T, side: "home" | "away", content: ReactNode) => ReactNode;
  below?: (match: T) => ReactNode;
  /** Lo stemma da mostrare: Survivor usa i suoi scudetti. */
  badge?: ComponentType<{ teamName: string; size?: number }>;
}) {
  const { language, t } = useLanguage();
  const cell = (match: T, side: "home" | "away") => {
    const content = (
      <>
        <Badge teamName={match[side]} size={30} />
        <span>{side === "home" ? match.homeName : match.awayName}</span>
      </>
    );
    return team ? team(match, side, content) : <div className="cs-team">{content}</div>;
  };

  return byDay(matches, language).map((day) => (
    <section className="cs-day" key={day.name}>
      <h2>{day.name}</h2>
      <ul>
        {day.matches.map((match) => (
          <li className="cs-match" key={match.id}>
            <Fragment key="home">{cell(match, "home")}</Fragment>
            <div className="cs-middle">
              {match.held ? <strong className="cs-time">{t("Rinviata", "Postponed")}</strong>
                : match.homeGoals != null && match.awayGoals != null ? (
                  <>
                    <strong className="cs-score">{match.homeGoals} – {match.awayGoals}</strong>
                    <small data-live={match.live || undefined}>{match.live ? t("In corso", "Live") : t("Finale", "Full time")}</small>
                  </>
                ) : <strong className="cs-time">{match.kickoffAt === null ? "–" : romeDate(language, { hour: "2-digit", minute: "2-digit" }, new Date(match.kickoffAt))}</strong>}
            </div>
            <Fragment key="away">{cell(match, "away")}</Fragment>
            {below?.(match)}
          </li>
        ))}
      </ul>
    </section>
  ));
}
