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

/** «Invia notifica a chi non ha scelto»: il gruppo da spuntare e il testo di partenza, da confermare a mano. */
export function messagePreset(group: unknown) {
  if (group !== "survivor-todo" && group !== "lms-todo") return null;
  const lms = group === "lms-todo";
  return {
    flag: lms ? "lmsTodo" as const : "survivorTodo" as const,
    link: lms ? "/last-man-standing" : "/survivor",
    title: "Manca la tua scelta",
    message: `Non hai ancora scelto la squadra in ${lms ? "Last Man Standing" : "Survivor"}: fallo prima della chiusura.`,
  };
}

export type MessageChannels = { push: boolean; inbox: boolean; email: boolean };

export type MessageDraft = {
  title: string;
  message: string;
  /** null = tutti gli utenti. */
  leagueId: string | null;
  /** Le persone spuntate in «Scelgo io»; null = non si è scelto per persona. */
  userIds: string[] | null;
  channels: MessageChannels;
  /** Dove porta il tocco sulla notifica; null = «Le mie leghe». */
  link?: string | null;
};

/** Le pagine su cui può aprirsi la notifica: solo queste, mai un indirizzo scritto a mano. */
export const MESSAGE_LINKS = [
  { path: "/leghe", label: "Le mie leghe" },
  { path: "/survivor", label: "Survivor" },
  { path: "/last-man-standing", label: "Last Man Standing" },
  { path: "/giochi", label: "Giochi" },
] as const;

export const DEFAULT_MESSAGE_LINK = MESSAGE_LINKS[0].path;

export function messageLink(value: unknown): string {
  return MESSAGE_LINKS.find((item) => item.path === value)?.path ?? DEFAULT_MESSAGE_LINK;
}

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

export type Recipient = { id: string; name: string; email: string; devices: number; leagueIds: string[]; survivor: boolean; lms?: boolean;
  /** In gioco, ma senza scelta nel turno aperto. */
  survivorTodo?: boolean;
  lmsTodo?: boolean;
};
export type RecipientList = { people: Recipient[]; leagues: { id: string; name: string }[] };

export function matchingRecipients(people: readonly Recipient[], search: string) {
  const needle = search.trim().toLowerCase();
  if (!needle) return [...people];
  return people.filter((person) => `${person.name} ${person.email}`.toLowerCase().includes(needle));
}

/** Il tasto di un gruppo: spunta tutti, oppure li toglie se erano già tutti spuntati. */
export function toggleGroup(selected: ReadonlySet<string>, ids: readonly string[]) {
  const next = new Set(selected);
  const all = ids.every((id) => next.has(id));
  for (const id of ids) {
    if (all) next.delete(id);
    else next.add(id);
  }
  return next;
}

export function selectedAudience(people: readonly Recipient[], selected: ReadonlySet<string>): Audience {
  const chosen = people.filter((person) => selected.has(person.id));
  return { people: chosen.length, devices: chosen.reduce((sum, person) => sum + person.devices, 0) };
}

/** La notifica sul telefono ha poco spazio: con quel canale i testi sono più corti. */
export function messageLimits(channels: Pick<MessageChannels, "push">) {
  return channels.push ? { title: 60, message: 200 } : { title: 120, message: 4000 };
}

/** Perché il messaggio non si può inviare, oppure `null`. */
export function messageIssue(draft: Pick<MessageDraft, "title" | "message" | "channels"> & { userIds?: string[] | null }) {
  const { channels } = draft;
  // Una scelta vuota non deve mai diventare «a tutti».
  if (draft.userIds && draft.userIds.length === 0) return "Spunta almeno una persona.";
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
