// Scudetti disegnati da noi per FantaSurvivor: solo colori e motivo, nessuno stemma ufficiale.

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
