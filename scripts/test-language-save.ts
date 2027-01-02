// La lingua scelta arriva davvero all'account e al profilo. Un finto servizio registra le richieste: il database vero non si tocca.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const USER = "11111111-1111-4111-8111-111111111111";

const OTHER = "22222222-2222-4222-8222-222222222222";

type Sent = { method: string; path: string; body: Record<string, unknown> };

async function main() {
  const sent: Sent[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const path = (request.url ?? "").split("?")[0];
      const text = Buffer.concat(chunks).toString();
      const method = request.method ?? "GET";
      if (method !== "GET") sent.push({ method, path, body: text ? JSON.parse(text) : {} });
      response.writeHead(200, { "Content-Type": "application/json" });
      const reading = method === "GET" && path === "/rest/v1/profiles" && (request.url ?? "").includes("locale=eq.en") ? [{ id: USER }] : [];
      response.end(JSON.stringify(path.startsWith("/auth/") ? { id: USER, email: "a@prova.test" } : reading));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "finta";

  const failures: string[] = [];
  let total = 0;
  const check = (name: string, ok: boolean) => {
    total += 1;
    if (!ok) failures.push(`${name}: ${JSON.stringify(sent)}`);
  };
  const account = () => (sent.find((item) => item.path.startsWith("/auth/"))?.body.user_metadata ?? {}) as Record<string, unknown>;
  const profile = () => sent.find((item) => item.path === "/rest/v1/profiles")?.body ?? {};

  const { registerAccount } = await import("../lib/server/register-account");
  const { saveLanguage } = await import("../lib/server/language");
  const basic = { username: "Mister_7", firstName: "Anna", lastName: "Rossi", email: "a@prova.test", emailConfirm: "a@prova.test", password: "password-lunga", acceptRules: true };

  await registerAccount({ ...basic, language: "en" });
  check("Chi si iscrive in inglese resta in inglese", account().language === "en" && profile().locale === "en" && account().first_name === "Anna");
  sent.length = 0;
  await registerAccount(basic);
  check("Senza scelta l'account nasce in italiano", account().language === "it" && profile().locale === "it");
  sent.length = 0;
  await saveLanguage(USER, "en");
  check("Da Account cambia solo la lingua", JSON.stringify(account()) === '{"language":"en"}' && JSON.stringify(profile()) === '{"locale":"en"}' && sent.length === 2);

  // Le notifiche: si prepara il testo di ognuno, senza inviare niente.
  const { englishReaders, pushText } = await import("../lib/server/web-push");
  const { survivorReminderText } = await import("../lib/server/matchday-notices");
  const { createAdminSupabase } = await import("../lib/supabase/admin");
  const closing = Date.UTC(2027, 0, 15, 17, 30);
  const reminder = survivorReminderText(closing, closing - 3 * 3_600_000);
  const readers = await englishReaders(createAdminSupabase(), [USER, OTHER]);
  const [english, italian] = [USER, OTHER].map((id) => JSON.parse(pushText(reminder, readers.has(id))) as Record<string, string>);
  check(`Promemoria in inglese a chi l'ha scelto: ${JSON.stringify(english)}`, english.title === "Survivor: pick your team" && english.body.includes("18:30 today (Italian time)") && english.url === "/survivor" && !("english" in english));
  check(`Promemoria in italiano agli altri: ${JSON.stringify(italian)}`, italian.title === "Survivor: scegli la squadra" && italian.body.includes("oggi alle 18:30") && !("english" in italian));

  server.close();
  server.closeAllConnections();
  for (const failure of failures) console.log(`- ${failure}`);
  console.log(`Lingua salvata: ${failures.length === 0 ? "PASSED" : "FAILED"} ${total - failures.length}/${total}`);
  if (failures.length > 0) process.exit(1);
}

void main();
