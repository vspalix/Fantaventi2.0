// Rifiniture: nome squadra, sala stampa, classifica corta, pagina di lega già vista,
// pagine admin per il super admin senza una lega. Solo database finto.
import { readFileSync } from "node:fs";
import path from "node:path";
import { forgetRemembered } from "../lib/client-memory";
import { forgetHub, HUB_KEEP_MS, recallHub, rememberHub } from "../lib/hub-memory";
import { pressRoom, type PressRound } from "../lib/press-room";
import { isLongBoard } from "../lib/screen-notes";
import { hasOwnTeamName } from "../lib/team-name";
import type { LeagueHubData } from "../lib/types";
import { FakeSupabase } from "./fake-supabase";

let total = 0;
const failures: string[] = [];

function check(name: string, got: unknown, want: unknown) {
  total += 1;
  if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${name}: ${JSON.stringify(got)} invece di ${JSON.stringify(want)}`);
}

function read(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

function round(points: number, average: number, place: number): PressRound {
  return { points, average, place };
}

function screenChecks() {
  // Toccando la schermata in cui si è già, l'indirizzo non cambia: il menu va chiuso dal tocco.
  const bar = /<nav className="tabbar"[\s\S]*?<\/nav>/.exec(read("components/SiteHeader.tsx"))?.[0] ?? "";
  const links = bar.split("\n").filter((line) => line.includes("<Link "));
  check("Ogni voce della barra in basso chiude «Altro»", [links.length, links.filter((line) => !/onClick=\{(closeMenus\}|\(event\) => openLeague\()/.test(line))], [4, []]);

  check("Il nome di partenza non conta come scelto", [hasOwnTeamName("La mia squadra"), hasOwnTeamName("  la mia   SQUADRA "), hasOwnTeamName(""), hasOwnTeamName("A")], [false, false, false, false]);
  check("Un nome scelto conta", hasOwnTeamName("Atletico Divano"), true);
  check("La ricerca in classifica serve oltre le dieci squadre", [isLongBoard(2), isLongBoard(10), isLongBoard(11)], [false, false, true]);

  const texts = (input: Parameters<typeof pressRoom>[0]) => pressRoom(input).map((line) => line.text);
  check("Senza classifica la sala stampa tace", texts({ rank: null, total: null, ahead: null, behind: null, trail: [] }), []);
  check("In testa si dice il vantaggio", texts({ rank: 1, total: 931, ahead: null, behind: 926, trail: [] }), ["Sei in testa con 5 punti di vantaggio."]);
  check("In testa a pari punti", texts({ rank: 1, total: 12, ahead: null, behind: 12, trail: [] }), ["Sei in testa a pari punti."]);
  check("Dietro si dice la distanza", texts({ rank: 3, total: 909.5, ahead: 910.5, behind: 900, trail: [] }), ["Il 2° posto è a 1 punto."]);
  check("A pari punti con chi precede", texts({ rank: 2, total: 20, ahead: 20, behind: null, trail: [] }), ["Sei a pari punti con il 1° posto."]);
  check(
    "Salita, distanza e striscia",
    texts({ rank: 2, total: 150, ahead: 157.5, behind: 100, trail: [round(80, 70, 4), round(75, 70, 3), round(76, 70, 2)] }),
    ["Nell'ultima giornata hai guadagnato 1 posizione.", "Il 1° posto è a 7,5 punti.", "3 giornate di fila sopra la media."],
  );
  check(
    "Il record compare solo con l'ultima giornata migliore",
    texts({ rank: null, total: null, ahead: null, behind: null, trail: [round(60, 70, 1), round(70, 70, 1), round(90, 70, 1)] }),
    ["L'ultima è la tua giornata migliore finora."],
  );
  const everything = pressRoom({ rank: 1, total: 300, ahead: null, behind: 280, trail: [round(80, 70, 3), round(85, 70, 2), round(95, 70, 1)] });
  check("Al massimo tre righe, senza ripetere posizione e punti totali", [everything.length, everything.some((line) => /con 300 punti|Giornata \d/.test(line.text))], [3, false]);
}

function memoryChecks() {
  const hub = { league: { id: "lega" }, selectedGameweekId: "g1" } as unknown as LeagueHubData;
  forgetRemembered();
  check("Una lega mai vista non torna", recallHub("lega"), null);
  rememberHub(hub, 1000);
  check("La lega vista torna subito", recallHub("lega", 1000 + HUB_KEEP_MS)?.selectedGameweekId, "g1");
  check("Dopo dieci minuti si aspetta quella nuova", recallHub("lega", 1001 + HUB_KEEP_MS), null);
  check("Le altre leghe non la vedono", recallHub("altra", 1000), null);
  forgetHub("lega");
  check("Cambiata la rosa si dimentica", recallHub("lega", 1000), null);
  rememberHub(hub, 1000);
  forgetRemembered();
  check("Cambiando utente non resta niente", recallHub("lega", 1000), null);

  const screen = read("components/leagues/LeagueHub.tsx");
  check("La versione tenuta non segna la lega attiva", screen.includes("if (preview) return;\n    void fetch(\"/api/active-league\"") || screen.includes("if (preview) return;\r\n    void fetch(\"/api/active-league\""), true);
  check("La versione tenuta non rilegge la formazione", /if \(preview \|\| !week/.test(read("components/leagues/useLineupEditor.ts")), true);
  const loading = read("components/leagues/LeagueLoading.tsx");
  check("La versione tenuta non si può toccare", /<div className="hub-preview"[^>]*\binert\b/.test(loading), true);
  check("Un link a una giornata aspetta la pagina nuova", loading.includes('query.get("giornata") ? null'), true);
  check("Lo zoom con due dita è libero", read("app/layout.tsx").includes("maximumScale"), false);
}

async function accessChecks() {
  const fake = new FakeSupabase({
    profiles: [
      { id: "capo", platform_role: "super_admin" },
      { id: "padrone", platform_role: "member" },
      { id: "altro", platform_role: "member" },
    ],
    private_leagues: [{ id: "lega", owner_user_id: "padrone", season_id: "stagione" }],
  });
  process.env.NEXT_PUBLIC_SUPABASE_URL = await fake.start();
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  try {
    const { assertSeasonAccess } = await import("../lib/server/season-access");
    const { createAdminSupabase } = await import("../lib/supabase/admin");
    const admin = createAdminSupabase();
    const outcome = (user: string, season: string) => assertSeasonAccess(admin, user, season, "No.")
      .then(() => "passa", (error: Error & { status?: number }) => `${error.status} ${error.message}`);
    check("Il super admin passa anche senza una lega", await outcome("capo", "stagione"), "passa");
    check("Chi ha creato una lega della stagione passa", await outcome("padrone", "stagione"), "passa");
    check("La sua lega non vale per un'altra stagione", await outcome("padrone", "vecchia"), "403 No.");
    check("Chiunque altro resta fuori", await outcome("altro", "stagione"), "403 No.");
    check("Uno sconosciuto resta fuori", await outcome("ignoto", "stagione"), "403 No.");
    check("Il controllo non scrive niente", fake.writes().length, 0);
  } finally {
    await fake.stop();
  }
}

/** Immagini e file fissi non fanno partire `proxy.ts`; pagine, API, inviti e QR sì. */
async function proxyChecks() {
  const { config } = await import("../proxy");
  const runs = (address: string) => config.matcher.some((rule) => new RegExp(`^${rule}$`).test(address));
  const still = ["/api/club-logo/inter", "/api/announcement-image/1", "/brand/logo.svg", "/icons/icon-192.png", "/sw.js", "/og.png", "/apple-touch-icon.png", "/manifest.webmanifest", "/robots.txt", "/favicon.ico", "/_next/static/a.js"];
  const needed = ["/", "/survivor", "/survivor/invito/ABC", "/qr/GINOBAR", "/join", "/admin", "/admin/laboratorio/brand", "/accesso", "/api/survivor", "/api/admin/club-badges", "/api/admin/brand"];
  check("Le immagini non fanno partire il controllo", still.filter(runs), []);
  check("Pagine, inviti, QR e API passano sempre dal controllo", needed.filter((address) => !runs(address)), []);
}

async function main() {
  screenChecks();
  await proxyChecks();
  memoryChecks();
  await accessChecks();
  console.log(`${failures.length === 0 ? "PASSED" : "FAILED"} ${total - failures.length}/${total}`);
  for (const failure of failures) console.log(`- ${failure}`);
  process.exit(failures.length === 0 ? 0 : 1);
}

void main();
