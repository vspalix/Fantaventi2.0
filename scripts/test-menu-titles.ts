// Il titolo di una pagina è la voce di menu che ci porta: chi cambia l'uno cambia anche l'altra.
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ADMIN_PAGES, ADMIN_TABS } from "../lib/admin-area";
import { hubTabOf } from "../lib/hub-tabs";
import { COMPETITIONS } from "../lib/survivor/competition";

type Case = { name: string; pass: boolean; detail: string };

/** Dove sta il titolo, quando non è scritto nella pagina stessa. */
const TITLE_ELSEWHERE: Record<string, string> = {
};

/** Voci della barra e di «Altro», con il file del titolo della pagina che aprono. */
const PLAYER_PAGES: [string, string][] = [
  ["Formazione", "components/leagues/HubHeader.tsx"],
  ["Risultati", "components/leagues/HubHeader.tsx"],
  ["Classifica", "components/leagues/HubHeader.tsx"],
  ["Squadra", "components/roster/RosterBuilder.tsx"],
  ["Leghe", "components/leagues/LeaguesHeader.tsx"],
  ["Albo d&apos;oro", "app/albo/page.tsx"],
  ["FAQ", "app/faq/page.tsx"],
  ["Account", "app/account/page.tsx"],
  ["Scegli il gioco", "app/giochi/page.tsx"],
];

function read(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

function headings(source: string) {
  // Nelle pagine in due lingue il titolo è t("italiano", "inglese"): conta l'italiano, come nel menu.
  return [...source.matchAll(/<h1[^>]*>(?:([^<{]+)|\{t\("([^"]+)", "[^"]+"\)\})<\/h1>/g)].map((match) => (match[1] ?? match[2]).trim());
}

export function runMenuTitleChecks() {
  const cases: Case[] = [];
  const add = (name: string, pass: boolean, detail: string) => cases.push({ name, pass, detail });

  const sections = ADMIN_PAGES.filter((section, index) => ADMIN_PAGES.findIndex((other) => other.href === section.href) === index);
  for (const tab of ADMIN_TABS) {
    const target = sections.find((section) => section.href === tab.href);
    add(`Barra admin «${tab.label}»: stesso nome della pagina`, target?.label === tab.label, target?.label ?? "pagina non trovata");
  }
  for (const section of sections) {
    const file = TITLE_ELSEWHERE[section.href] ?? `app${section.href}/page.tsx`;
    const game = Object.values(COMPETITIONS).find((item) => item.adminPath === section.href);
    const found = game
      ? read("components/survivor/AdminPages.tsx").includes(">{game.name}</h1>") ? [game.name] : []
      : headings(read(file));
    add(
      `Admin «${section.label}»: stesso titolo nella pagina`,
      found.length > 0 && found.every((title) => title === section.label),
      found.join(", ") || "titolo non trovato",
    );
  }

  const header = read("components/SiteHeader.tsx");
  for (const [label, file] of PLAYER_PAGES) {
    const inMenu = header.includes(`>${label}</Link>`);
    const inPage = headings(read(file)).includes(label);
    add(`Menu «${label.replace("&apos;", "'")}»: stesso titolo nella pagina`, inMenu && inPage, `menu ${inMenu}, pagina ${inPage}`);
  }
  // Le voci della pagina della lega seguono la stessa regola.
  const landing = read("components/leagues/LeagueLanding.tsx");
  const inside: [string, string][] = [
    ["Squadre", "components/leagues/LeagueTeams.tsx"],
    ["Coppa", "components/leagues/HubHeader.tsx"],
    ["Bacheca", "components/leagues/HubHeader.tsx"],
    ["Regolamento", "components/leagues/HubHeader.tsx"],
    ["Impostazioni lega", "components/leagues/HubHeader.tsx"],
  ];
  for (const [label, file] of inside) {
    const listed = landing.includes(`title: "${label}"`);
    const inPage = headings(read(file)).includes(label);
    add(`Pagina della lega «${label}»: stesso titolo nella pagina`, listed && inPage, `voce ${listed}, pagina ${inPage}`);
  }
  const moved = ["live", "formazioni", "gestione", "boh", undefined].map(hubTabOf).join();
  add("I link vecchi della lega portano alla pagina giusta", moved === "risultati,squadre,lega,home,home", moved);

  const failures = cases.filter((item) => !item.pass).map((item) => `${item.name}: ${item.detail}`);
  return { passed: cases.length - failures.length, total: cases.length, failures, cases };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runMenuTitleChecks();
  for (const failure of result.failures) console.log(`- ${failure}`);
  console.log(`Titoli come il menu: ${result.passed}/${result.total}`);
  if (result.failures.length > 0) process.exit(1);
}
