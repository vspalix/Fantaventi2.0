// Scudetti disegnati da noi per FantaSurvivor: colori, motivo e un simbolo della città, nessuno stemma ufficiale.

export type ShieldPattern = "stripes" | "halves" | "band" | "chevron" | "sash" | "cross";

export const SHIELD_PATTERNS: Record<string, ShieldPattern> = {
  atalanta: "stripes",
  bologna: "stripes",
  cagliari: "halves",
  como: "band",
  cremonese: "stripes",
  fiorentina: "chevron",
  frosinone: "band",
  genoa: "halves",
  inter: "stripes",
  juventus: "stripes",
  lazio: "band",
  lecce: "stripes",
  milan: "stripes",
  monza: "chevron",
  napoli: "band",
  parma: "cross",
  pisa: "stripes",
  roma: "sash",
  sassuolo: "stripes",
  torino: "chevron",
  udinese: "halves",
  venezia: "sash",
  verona: "halves",
};

/** Disegni centrati sullo zero, in un cerchio di raggio 10: pieni, a tratto e scavati nel pieno. */
export type ShieldSymbol = { name: string; fill: string; line?: string; cut?: string };

export const SHIELD_SYMBOLS: Record<string, ShieldSymbol> = {
  atalanta: { name: "Mura di Bergamo", fill: "M-6 5V-3H-4V-1H-2V-3H0V-1H2V-3H4V-1H6V-3V5Z" },
  bologna: { name: "Le due torri", fill: "M-4-6H-1V5H-4ZM1 5L2.5-3H5L3.8 5Z" },
  cagliari: { name: "Sole sul mare", fill: "M-2.8 -2a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0Z", line: "M-6 3q1.5-2 3 0t3 0t3 0t3 0" },
  como: { name: "Monti sul lago", fill: "M-6 2L-2-5L1-1L3-3L6 2Z", line: "M-5 5q1.7-1.6 3.4 0t3.4 0t3.4 0" },
  cremonese: { name: "Il Torrazzo", fill: "M-2 6V-3H-1.2V-5H-.6L0-8L.6-5H1.2V-3H2V6Z" },
  fiorentina: { name: "La cupola", fill: "M-5 5V1C-5-2-2-3.5-.7-3.8V-6.5H.7V-3.8C2-3.5 5-2 5 1V5Z" },
  frosinone: { name: "Il campanile", fill: "M-2.5 6V-2H2.5V6ZM-3-2.8L0-7L3-2.8Z" },
  genoa: { name: "La Lanterna", fill: "M-2.5 6L-1.5-2H1.5L2.5 6ZM-2-5H2V-3H-2Z", line: "M-6-6L-3.5-4.7M6-6L3.5-4.7" },
  inter: { name: "Guglie del Duomo", fill: "M-6 6V0L-4.5-4L-3 0V-2L0-7L3-2V0L4.5-4L6 0V6Z" },
  juventus: { name: "La Mole", fill: "M-4.5 6V2L-3 1C-2-1-.8-1.5-.5-3V-7.5H.5V-3C.8-1.5 2-1 3 1L4.5 2V6Z" },
  lazio: { name: "Colonna antica", fill: "M-4-6H4V-4H-4ZM-4 4H4V6H-4ZM-2.6-3.4H-1.2V3.4H-2.6ZM-.7-3.4H.7V3.4H-.7ZM1.2-3.4H2.6V3.4H1.2Z" },
  lecce: { name: "Il rosone", fill: "M-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z", line: "M0-5.5V5.5M-5.5 0H5.5M-3.9-3.9L3.9 3.9M-3.9 3.9L3.9-3.9M-5.5 0a5.5 5.5 0 1 0 11.0 0a5.5 5.5 0 1 0 -11.0 0Z" },
  milan: { name: "Il Castello", fill: "M-6 6V0H-3V-3H-2V-5H-1V-3H-.5V-7H.5V-3H1V-5H2V-3H3V0H6V6H1.5V3H-1.5V6Z" },
  monza: { name: "La pista", fill: "M-4-6H5V2H-4Z", line: "M-5 7V-6", cut: "M-4-6h3v2.7h-3zM2-6h3v2.7H2zM-1-3.3h3v2.6h-3zM-4-.7h3V2h-3zM2-.7h3V2H2z" },
  napoli: { name: "Il Vesuvio", fill: "M-7 5L-2.5-2L-1 0H1L2.5-2L7 5ZM-1.5 -4a1.5 1.5 0 1 0 3.0 0a1.5 1.5 0 1 0 -3.0 0ZM0.9 -6a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0Z" },
  parma: { name: "La violetta", fill: "M-2.4 -3.4a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0ZM0.83 -1.05a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0ZM-0.4 2.75a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0ZM-4.4 2.75a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0ZM-5.63 -1.05a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0Z", cut: "M-1.5 0a1.5 1.5 0 1 0 3.0 0a1.5 1.5 0 1 0 -3.0 0Z" },
  pisa: { name: "La Torre pendente", fill: "M-3.5 6L-1.5-6L3-5.2L1 6.8Z", cut: "M-1.9-2.6L2.4-1.8L2.2-.8L-2.1-1.6ZM-2.6 1.6L1.7 2.4L1.5 3.4L-2.8 2.6Z" },
  roma: { name: "Il Colosseo", fill: "M-6.5 5V-3C-3-5.5 3-5 6.5-1V5Z", cut: "M-4.5 3V0a1 1 0 0 1 2 0V3ZM-1 3V0a1 1 0 0 1 2 0V3ZM2.5 3V1a1 1 0 0 1 2 0V3Z" },
  sassuolo: { name: "La ceramica", fill: "M0-6.5L2.8-3.5L0-.5L-2.8-3.5ZM0 .5L2.8 3.5L0 6.5L-2.8 3.5ZM-3.5-2.8L-.5 0L-3.5 2.8L-6.5 0ZM3.5-2.8L6.5 0L3.5 2.8L.5 0Z" },
  torino: { name: "Superga", fill: "M-7 6V-3L-5.8-5L-4.6-3V1H-3C-3-2-1-3-.5-3.5V-6H.5V-3.5C1-3 3-2 3 1H4.6V-3L5.8-5L7-3V6Z" },
  udinese: { name: "Colle e castello", fill: "M-7 6C-3 1 3 1 7 6ZM-4 2V-4H-2.5V-2.5H-.8V-4H.8V-2.5H2.5V-4H4V2Z" },
  venezia: { name: "La gondola", fill: "M-7 1C-2 4 4 3 6-4L7.5-3C7 4-2 7-7 1Z", line: "M-3-6L2 3" },
  verona: { name: "L'Arena", fill: "M-7 5V-2C-4-5 4-5 7-2V5Z", cut: "M-5.5 3V1a1 1 0 0 1 2 0V3ZM-1 3V0a1 1 0 0 1 2 0V3ZM3.5 3V1a1 1 0 0 1 2 0V3Z" },
};
