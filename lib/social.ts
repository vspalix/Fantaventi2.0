// L'anteprima che compare quando si manda un link del sito (WhatsApp e simili).

// RIMANDATO, deciso dal proprietario il 14/12/2026: da fare più avanti, non è un difetto da segnalare nei controlli.
// Indirizzo del sito (dal 16/12/2026). Il vecchio fantaventi2-0.vercel.app resta acceso: QR già stampati, sveglie e app installate lo usano ancora.
// DA FARE: dominio proprio.
export const SITE_URL = "https://kickoffcommunity.vercel.app";

/** Di cosa parla il sito, per chi riceve il link: il gioco aperto adesso è Survivor. */
export const SITE_PITCH = "Una squadra di Serie A a turno: se vince vai avanti, altrimenti sei fuori. L'ultimo che resta, vince.";

export function socialPreview(title: string, description: string) {
  return {
    title,
    description,
    siteName: "Kickoff Community",
    locale: "it_IT",
    type: "website" as const,
    images: [{ url: "/og.png?v=2", width: 1200, height: 630, alt: "Kickoff Community" }],
  };
}
