// Controllo incrociato 4: come si leggono i numeri a schermo (formato italiano, segni, arrotondamenti).
import { formatNumber } from "../../lib/format-points";
import { signedPoints } from "../../lib/admin-leagues";
const cases: [number, string, string][] = [
  [0, "0", "0"], [-0, "0", "0"], [0.5, "0,5", "+0,5"], [-0.5, "-0,5", "−0,5"], [67.5, "67,5", "+67,5"], [100, "100", "+100"],
  [931, "931", "+931"], [1234.5, "1234,5", "+1234,5"], [12345.5, "12.345,5", "+12.345,5"],
  [0.1 + 0.2, "0,3", "+0,3"], [66.49999999999999, "66,5", "+66,5"], [71.62, "71,62", "+71,62"], [0.004, "0", "0"], [-0.004, "0", "0"],
];
let bad = 0;
for (const [value, plain, signed] of cases) {
  const a = formatNumber(value); const b = signedPoints(value);
  const okA = a === plain || (plain === "-0,5" && (a === "-0,5" || a === "−0,5"));
  if (!okA || b !== signed) { bad += 1; console.log(`  valore ${Object.is(value, -0) ? "-0" : value}: formatNumber «${a}» (atteso «${plain}»), signedPoints «${b}» (atteso «${signed}»)`); }
}
console.log(`Formattazione: ${cases.length - bad}/${cases.length} casi come previsto`);
