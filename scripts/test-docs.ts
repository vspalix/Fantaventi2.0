// La guida del progetto (CLAUDE.md) è pubblica e la leggono tutti: non deve invecchiare né contenere segreti.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { GAME_IDS, GAME_NAMES } from "../lib/games";

type Case = { name: string; pass: boolean; detail: string };

const MAX_CHARS = 12_000;
const ROOTS = /^(app|components|lib|scripts|supabase|docs|\.github)\//;

const SECRETS: [string, RegExp][] = [
  ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ["chiave Supabase", /sb_(secret|publishable)_[A-Za-z0-9_-]{8,}/],
  ["chiave lunga (JWT)", /eyJ[A-Za-z0-9_-]{20,}\./],
  ["token GitHub", /gh[pousr]_[A-Za-z0-9]{20,}/],
  ["token Telegram", /\b\d{8,10}:[A-Za-z0-9_-]{30,}/],
  ["indirizzo del database", /postgres(ql)?:\/\/\S+:\S+@/],
];

export function runDocsChecks() {
  const cases: Case[] = [];
  const add = (name: string, pass: boolean, detail: string) => cases.push({ name, pass, detail });
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

  const guide = read("CLAUDE.md");
  const scripts = Object.keys((JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts);

  add("La guida resta corta", guide.length <= MAX_CHARS, `${guide.length} caratteri, massimo ${MAX_CHARS}`);

  for (const match of guide.matchAll(/npm run ([a-z][a-z:-]*)/g)) {
    add(`Il comando «npm run ${match[1]}» esiste`, scripts.includes(match[1]), "non è in package.json");
  }
  for (const match of guide.matchAll(/`([^`\s]+)`/g)) {
    const file = match[1];
    if (!ROOTS.test(file)) continue;
    add(`Il percorso ${file} esiste`, existsSync(path.join(process.cwd(), file)), "non c'è nel progetto");
  }
  for (const game of GAME_IDS) {
    add(`La guida parla di ${GAME_NAMES[game]}`, guide.includes(GAME_NAMES[game]), "gioco non citato");
  }
  for (const file of ["CLAUDE.md", "docs/COLLABORATORI.md"]) {
    const text = read(file);
    for (const [label, pattern] of SECRETS) add(`${file}: nessun segreto (${label})`, !pattern.test(text), "trovato");
  }

  const failures = cases.filter((item) => !item.pass).map((item) => `${item.name}: ${item.detail}`);
  return { passed: cases.length - failures.length, total: cases.length, failures, cases };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runDocsChecks();
  for (const failure of result.failures) console.log(`- ${failure}`);
  console.log(`Guida del progetto: ${result.passed}/${result.total}`);
  if (result.failures.length > 0) process.exit(1);
}
