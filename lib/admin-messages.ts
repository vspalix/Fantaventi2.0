// Area superadmin, «Messaggi»: regole del messaggio da inviare, usate sia dal server sia dal browser.

/** Le schede della pagina «Messaggi»; la prima è quella di partenza. */
export const MESSAGE_TABS = [
  { id: "invia", label: "Invia" },
  { id: "app", label: "Nell'app" },
  { id: "automatici", label: "Automatici" },
] as const;

export type MessageTab = (typeof MESSAGE_TABS)[number]["id"];

export function messageTab(value: unknown): MessageTab {
  return MESSAGE_TABS.find((tab) => tab.id === value)?.id ?? MESSAGE_TABS[0].id;
}

export type MessageChannels = { push: boolean; inbox: boolean; email: boolean };

export type MessageDraft = {
  title: string;
  message: string;
  /** null = tutti gli utenti. */
  leagueId: string | null;
  channels: MessageChannels;
};

/** A quante persone arriva, e su quanti telefoni o computer con le notifiche accese. */
export type Audience = { people: number; devices: number };

export type SendResult = {
  people: number;
  inbox: number;
  mailed: number;
  push: { sent: number; skipped: number } | null;
  /** Le notifiche non sono partite, ma il resto sì: non va rispedito tutto. */
  pushFailed: boolean;
};

/** La notifica sul telefono ha poco spazio: con quel canale i testi sono più corti. */
export function messageLimits(channels: Pick<MessageChannels, "push">) {
  return channels.push ? { title: 60, message: 200 } : { title: 120, message: 4000 };
}

/** Perché il messaggio non si può inviare, oppure `null`. */
export function messageIssue(draft: Pick<MessageDraft, "title" | "message" | "channels">) {
  const { channels } = draft;
  if (!channels.push && !channels.inbox && !channels.email) return "Scegli dove mandarlo.";
  const title = draft.title.trim();
  const message = draft.message.trim();
  if (title.length < 2) return "Scrivi il titolo.";
  if (message.length < 2) return "Scrivi il messaggio.";
  const limits = messageLimits(channels);
  if (title.length > limits.title) return `Il titolo è troppo lungo: al massimo ${limits.title} caratteri.`;
  if (message.length > limits.message) return `Il messaggio è troppo lungo: al massimo ${limits.message} caratteri.`;
  return null;
}

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

export const peopleText = (value: number) => count(value, "persona", "persone");
export const devicesText = (value: number) => count(value, "dispositivo", "dispositivi");

/** La riga che dice, prima di inviare, chi riceverà il messaggio. */
export function reachText(channels: MessageChannels, audience: Audience) {
  const parts = [
    channels.push ? `notifica su ${devicesText(audience.devices)}` : "",
    channels.inbox ? `campanella a ${peopleText(audience.people)}` : "",
    channels.email ? `email a ${peopleText(audience.people)}` : "",
  ].filter(Boolean);
  const text = parts.join(", ");
  return text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : "";
}

/** Cosa è successo davvero, in una frase. */
export function resultText(result: SendResult, channels: MessageChannels, test: boolean) {
  const parts = [
    result.push ? `notifica su ${devicesText(result.push.sent)}${result.push.skipped ? ` (non raggiunti: ${devicesText(result.push.skipped)})` : ""}` : "",
    channels.inbox ? `campanella a ${peopleText(result.inbox)}` : "",
    channels.email ? `email a ${peopleText(result.mailed)}` : "",
  ].filter(Boolean);
  const head = test ? "Prova inviata a te" : "Inviato";
  const tail = result.pushFailed ? " Le notifiche sul telefono non sono partite: il resto sì." : "";
  return `${head}${parts.length ? `: ${parts.join(", ")}` : ""}.${tail}`;
}
