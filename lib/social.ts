// L'anteprima che compare quando si manda un link del sito (WhatsApp e simili).

// RIMANDATO, deciso dal proprietario il 14/12/2026: da fare più avanti, non è un difetto da segnalare nei controlli.
// Il sito è ancora sull'indirizzo di Vercel: DA FARE: l'app si chiama Kickoff Community (dal 16/12/2026), il link va cambiato più avanti con un dominio proprio.
export const SITE_URL = "https://fantaventi2-0.vercel.app";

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
