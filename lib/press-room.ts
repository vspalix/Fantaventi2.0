import { formatNumber } from "@/lib/format-points";

export type HomeInsight = {
  badge: string;
  tone: "up" | "mid" | "down" | "rank" | "peak";
  text: string;
};

/** Una giornata contata: i punti, la media della lega e il posto in classifica dopo quella giornata. */
export type PressRound = { points: number; average: number; place: number };

/** Entro un punto dalla media la giornata non è né sopra né sotto. */
export function roundTone(points: number, average: number): "up" | "mid" | "down" {
  if (Math.abs(points - average) < 1) return "mid";
  return points > average ? "up" : "down";
}

function many(count: number, one: string, more: string) {
  return count === 1 ? `1 ${one}` : `${formatNumber(count)} ${more}`;
}

/** Quante delle ultime giornate, di fila, hanno lo stesso andamento. */
function streak(trail: PressRound[], tone: "up" | "down") {
  let count = 0;
  for (let index = trail.length - 1; index >= 0; index -= 1) {
    if (roundTone(trail[index].points, trail[index].average) !== tone) break;
    count += 1;
  }
  return count;
}

/**
 * La «sala stampa» della Dashboard: solo ciò che i riquadri sopra non dicono già.
 * Posizione, punti totali e ultima giornata stanno lì, e qui non si ripetono.
 */
export function pressRoom({
  rank,
  total,
  ahead,
  behind,
  trail,
}: {
  rank: number | null;
  total: number | null;
  /** I punti di chi sta un posto sopra e di chi sta un posto sotto. */
  ahead: number | null;
  behind: number | null;
  trail: PressRound[];
}): HomeInsight[] {
  const lines: HomeInsight[] = [];
  const last = trail.at(-1);
  const before = trail.at(-2);

  if (rank !== null && last && before && last.place !== before.place) {
    const moved = Math.abs(before.place - last.place);
    const up = last.place < before.place;
    lines.push({
      badge: up ? "Salita" : "Discesa",
      tone: up ? "up" : "down",
      text: `Nell'ultima giornata hai ${up ? "guadagnato" : "perso"} ${many(moved, "posizione", "posizioni")}.`,
    });
  }

  const other = rank === 1 ? behind : ahead;
  if (rank !== null && total !== null && other !== null) {
    const gap = Math.round(Math.abs(total - other) * 100) / 100;
    if (rank === 1) {
      lines.push({
        badge: "Vetta",
        tone: "rank",
        text: gap === 0 ? "Sei in testa a pari punti." : `Sei in testa con ${many(gap, "punto", "punti")} di vantaggio.`,
      });
    } else {
      lines.push({
        badge: "Inseguimento",
        tone: "rank",
        text: gap === 0 ? `Sei a pari punti con il ${rank - 1}° posto.` : `Il ${rank - 1}° posto è a ${many(gap, "punto", "punti")}.`,
      });
    }
  }

  const above = streak(trail, "up");
  const below = streak(trail, "down");
  if (above >= 2) lines.push({ badge: "Striscia", tone: "up", text: `${above} giornate di fila sopra la media.` });
  else if (below >= 2) lines.push({ badge: "Striscia", tone: "down", text: `${below} giornate di fila sotto la media.` });

  if (last && trail.length >= 3 && trail.slice(0, -1).every((round) => round.points < last.points)) {
    lines.push({ badge: "Record", tone: "peak", text: "L'ultima è la tua giornata migliore finora." });
  }
  return lines.slice(0, 3);
}
