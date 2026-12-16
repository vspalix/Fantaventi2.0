// Il sito vero dopo una pubblicazione: solo richieste senza accesso, non cambia niente.
const SITE = process.env.SITE_URL || "https://kickoffcommunity.vercel.app";
const failures = [];

async function check(label, path, expected, init, inspect) {
  try {
    const response = await fetch(`${SITE}${path}`, { redirect: "follow", signal: AbortSignal.timeout(30_000), ...init });
    const problem = response.status !== expected ? `risponde ${response.status}, atteso ${expected}` : inspect?.(response);
    if (problem) failures.push(`${label}: ${problem}`);
    else console.log(`ok  ${label}`);
  } catch {
    failures.push(`${label}: non risponde`);
  }
}

for (const path of ["/", "/leghe", "/rosa", "/privacy", "/regolamento", "/survivor/faq"]) {
  await check(`Pagina ${path}`, path, 200);
}
await check("Dati riservati chiusi senza accesso", "/api/players", 401);
await check("Sveglia dei voti chiusa e invii veri", "/api/cron/sync-match-votes", 401, { method: "POST" }, (response) => {
  const state = response.headers.get("x-fantaventi-invii");
  return state === "veri" ? "" : `invii «${state}»: il sito non manda notifiche e non legge i voti`;
});

for (const failure of failures) console.error(`NO  ${failure}`);
console.log(failures.length === 0 ? "Sito a posto." : `Controlli falliti: ${failures.length}`);
if (failures.length > 0) process.exitCode = 1;
