// Le 20 squadre di Premier. Il codice è il nome di Sky in minuscolo: così calendario e diretta si abbinano da soli.
// Gli stessi dati sono nel database (supabase/migrations/20261211090000_last_man_standing.sql).

export const PREMIER_COMPETITION_ID = "b7f3a1c2-0000-4000-8000-000000000001";

export type PremierClub = { code: string; name: string; short: string; colors: [string, string] };

export const PREMIER_CLUBS: PremierClub[] = [
  { code: "arsenal", name: "Arsenal", short: "ARS", colors: ["#EF0107", "#FFFFFF"] },
  { code: "aston villa", name: "Aston Villa", short: "AVL", colors: ["#670E36", "#95BFE5"] },
  { code: "bournemouth", name: "Bournemouth", short: "BOU", colors: ["#DA291C", "#111111"] },
  { code: "brentford", name: "Brentford", short: "BRE", colors: ["#E30613", "#FFFFFF"] },
  { code: "brighton", name: "Brighton", short: "BHA", colors: ["#0057B8", "#FFFFFF"] },
  { code: "chelsea", name: "Chelsea", short: "CHE", colors: ["#034694", "#FFFFFF"] },
  { code: "coventry city", name: "Coventry", short: "COV", colors: ["#78D0F3", "#FFFFFF"] },
  { code: "crystal palace", name: "Crystal Palace", short: "CRY", colors: ["#1B458F", "#C4122E"] },
  { code: "everton", name: "Everton", short: "EVE", colors: ["#003399", "#FFFFFF"] },
  { code: "fulham", name: "Fulham", short: "FUL", colors: ["#FFFFFF", "#111111"] },
  { code: "hull city", name: "Hull City", short: "HUL", colors: ["#F5971D", "#111111"] },
  { code: "ipswich town", name: "Ipswich", short: "IPS", colors: ["#3A64A3", "#FFFFFF"] },
  { code: "leeds", name: "Leeds", short: "LEE", colors: ["#FFFFFF", "#1D428A"] },
  { code: "liverpool", name: "Liverpool", short: "LIV", colors: ["#C8102E", "#00B2A9"] },
  { code: "man. city", name: "Man City", short: "MCI", colors: ["#6CABDD", "#FFFFFF"] },
  { code: "man. united", name: "Man United", short: "MUN", colors: ["#DA291C", "#FBE122"] },
  { code: "newcastle", name: "Newcastle", short: "NEW", colors: ["#111111", "#FFFFFF"] },
  { code: "nottingham forest", name: "Nottingham Forest", short: "NFO", colors: ["#DD0000", "#FFFFFF"] },
  { code: "sunderland", name: "Sunderland", short: "SUN", colors: ["#EB172B", "#FFFFFF"] },
  { code: "tottenham", name: "Tottenham", short: "TOT", colors: ["#FFFFFF", "#132257"] },
];
