import type { PlayerFormData } from "@/lib/player-form";
import type { CatalogPlayer } from "@/lib/types";

function decimal(value: number) {
  return value.toLocaleString("it-IT", { maximumFractionDigits: 2 });
}

/** Prossima partita, medie e ultimi voti di un calciatore. */
export function PlayerFormLine({ player, form }: { player: Pick<CatalogPlayer, "id" | "clubId">; form: PlayerFormData | null }) {
  if (!form) return null;
  const numbers = form.players[player.id];
  const match = form.next[player.clubId];
  return (
    <span className="pform">
      {match ? (
        <span className="pform-match" data-held={match.held}>
          {match.held ? `Rinviata con ${match.opponent}` : `${match.home ? "In casa" : "Fuori"} con ${match.opponent}`}
        </span>
      ) : null}
      {numbers && numbers.average !== null && numbers.fantaAverage !== null ? (
        <>
          <span>Voto {decimal(numbers.average)} · Fanta {decimal(numbers.fantaAverage)}</span>
          <span className="pform-last" role="img" aria-label={`Ultimi voti: ${numbers.last.map((vote) => (vote === null ? "senza voto" : decimal(vote))).join(", ")}`}>
            {numbers.last.map((vote, index) => (
              <i key={index} data-tone={vote === null ? "none" : vote >= 6.5 ? "up" : vote < 6 ? "down" : "mid"} aria-hidden="true">
                {vote === null ? "–" : decimal(vote)}
              </i>
            ))}
          </span>
        </>
      ) : <span>Ancora senza voti</span>}
    </span>
  );
}
