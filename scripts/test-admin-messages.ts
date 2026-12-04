// Area superadmin, «Messaggi»: regole del messaggio, destinatari e blocco degli invii fuori dal sito.
// Finto Supabase in memoria: nessun database vero, nessuna rete.
import { FakeSupabase, type Tables } from "./fake-supabase";
import { matchingRecipients, messageIssue, messageTab, reachText, resultText, selectedAudience, toggleGroup, type MessageChannels } from "../lib/admin-messages";
import { FAKE_NOTICE } from "../lib/outbound";

function seed(): Tables {
  return {
    profiles: ["anna", "bruno", "carla"].map((key) => ({ id: `user-${key}`, email: `${key}@posta.test` })),
    push_subscriptions: [
      { endpoint: "a-1", user_id: "user-anna" },
      { endpoint: "a-2", user_id: "user-anna" },
      { endpoint: "c-1", user_id: "user-carla" },
    ],
    private_league_members: [
      { private_league_id: "league-bar", fantasy_team_id: "team-anna" },
      { private_league_id: "league-bar", fantasy_team_id: "team-bruno" },
    ],
    fantasy_teams: ["anna", "bruno"].map((key) => ({ id: `team-${key}`, user_id: `user-${key}` })),
    notification_templates: [
      { kind: "bonus", title: "Gol!", body: "{player} ha segnato", enabled: false },
      // Il sorpasso non esiste più: la riga rimasta nel database non deve ricomparire.
      { kind: "overtake", title: "Sorpasso", body: "{opponent}", enabled: true },
    ],
    user_notices: [],
  };
}

export async function runAdminMessageChecks() {
  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean, detail = "") => {
    total += 1;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };

  // --- Regole, senza database
  const all: MessageChannels = { push: true, inbox: true, email: false };
  const quiet: MessageChannels = { push: false, inbox: true, email: false };
  const long = "x".repeat(80);
  const issues = [
    messageIssue({ title: "Ciao", message: "Testo", channels: { push: false, inbox: false, email: false } }),
    messageIssue({ title: " ", message: "Testo", channels: all }),
    messageIssue({ title: "Ciao", message: "", channels: all }),
    messageIssue({ title: long, message: "Testo", channels: all }),
    messageIssue({ title: long, message: "Testo", channels: quiet }),
    messageIssue({ title: "Ciao", message: "x".repeat(201), channels: all }),
  ].map(Boolean).join();
  check("Messaggio: serve un canale, titolo e testo; col telefono i testi sono più corti", issues === "true,true,true,true,false,true", issues);
  const reach = reachText(all, { people: 21, devices: 1 });
  check("Prima di inviare si vede a chi arriva", reach === "Notifica su 1 dispositivo, campanella a 21 persone", reach);
  const done = resultText({ people: 3, inbox: 3, mailed: 0, push: { sent: 2, skipped: 1 }, pushFailed: false }, all, false);
  check("Dopo l'invio si dice cosa è successo", done === "Inviato: notifica su 2 dispositivi (non raggiunti: 1 dispositivo), campanella a 3 persone.", done);
  const partial = resultText({ people: 3, inbox: 3, mailed: 0, push: null, pushFailed: true }, all, false);
  check("Invio a metà: si dice di non ripetere tutto", /non sono partite: il resto sì/.test(partial), partial);
  check("Schede: quella sconosciuta porta a «Invia»", messageTab("app") === "app" && messageTab("boh") === "invia" && messageTab(undefined) === "invia");

  const folk = [
    { id: "a", name: "Anna", email: "anna@posta.test", devices: 2, leagueIds: [], survivor: false },
    { id: "b", name: "Bruno", email: "b@posta.test", devices: 0, leagueIds: [], survivor: true },
  ];
  check("Scelgo io: senza spunte non si invia (e non diventa «a tutti»)", messageIssue({ title: "Ciao", message: "Testo", channels: all, userIds: [] }) === "Spunta almeno una persona.");
  check("Scelgo io: ricerca per nome o email", matchingRecipients(folk, "ANN").map((item) => item.id).join() === "a" && matchingRecipients(folk, "b@").length === 1);
  const group = toggleGroup(new Set(["a"]), ["a", "b"]);
  check("Scelgo io: il gruppo si spunta e poi si toglie", [...group].join() === "a,b" && toggleGroup(group, ["a", "b"]).size === 0);
  const reached = selectedAudience(folk, new Set(["a", "b"]));
  check("Scelgo io: conta persone e dispositivi", reached.people === 2 && reached.devices === 2, JSON.stringify(reached));

  // --- Con il finto database
  const fake = new FakeSupabase(seed());
  const url = await fake.start();
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chiave-finta";
  for (const name of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET", "ALLOW_REAL_NOTIFICATIONS", "VERCEL", "VERCEL_ENV"]) delete process.env[name];

  try {
    const { loadAudience, loadAutoAlerts, parseMessage, sendMessage } = await import("../lib/server/messages");
    const everyone = await loadAudience(null);
    const league = await loadAudience("league-bar");
    check("Destinatari: tutti", everyone.people === 3 && everyone.devices === 3, JSON.stringify(everyone));
    check("Destinatari: una lega, con i suoi dispositivi", league.people === 2 && league.devices === 2, JSON.stringify(league));

    const alerts = await loadAutoAlerts();
    check(
      "Avvisi automatici: testo salvato, e quello di partenza per il resto",
      alerts.ready && alerts.templates.map((item) => `${item.kind}:${item.enabled}`).join() === "bonus:false" && alerts.templates[0].title === "Gol!",
      JSON.stringify(alerts.templates),
    );

    const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
    let refused = "";
    try {
      parseMessage({ title: "Ciao", message: "Testo", channels: all });
    } catch (error) {
      refused = message(error);
    }
    check("Invio vero: serve la conferma", /Conferma/.test(refused), refused);
    const chosen = parseMessage({ title: "Ciao", message: "Testo", channels: all, userIds: ["user-anna", "user-anna", 7], confirm: true });
    check("Scelgo io: arrivano solo le persone spuntate", chosen.userIds?.join() === "user-anna", JSON.stringify(chosen.userIds));
    let empty = "";
    try {
      parseMessage({ title: "Ciao", message: "Testo", channels: all, userIds: "tutti", confirm: true });
    } catch (error) {
      empty = message(error);
    }
    check("Scelgo io: una scelta illeggibile si rifiuta", /Spunta/.test(empty), empty);

    check("Prova a se stessi: senza conferma", parseMessage({ title: "Ciao", message: "Testo", channels: all, test: true }).test);

    let blocked = "";
    try {
      await sendMessage({ title: "Ciao", message: "Testo", channels: all, confirm: true }, { id: "user-anna", email: null });
    } catch (error) {
      blocked = message(error);
    }
    check("Fuori dal sito non parte niente, nemmeno la campanella", blocked === FAKE_NOTICE && fake.writes().length === 0, `${blocked} ${fake.writes().length}`);
  } catch (error) {
    check("Prova completata", false, error instanceof Error ? error.message : String(error));
  } finally {
    await fake.stop();
  }

  return { passed: total - failures.length, total, failures };
}

runAdminMessageChecks().then((result) => {
  console.log(`${result.failures.length === 0 ? "PASSED" : "FAILED"} ${result.passed}/${result.total}`);
  for (const failure of result.failures) console.log(`- ${failure}`);
  process.exit(result.failures.length === 0 ? 0 : 1);
});
