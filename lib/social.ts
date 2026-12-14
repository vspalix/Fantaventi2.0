// L'anteprima che compare quando si manda un link del sito (WhatsApp e simili).

// RIMANDATO, deciso dal proprietario il 14/12/2026: da fare più avanti, non è un difetto da segnalare nei controlli.
// Il sito è ancora sull'indirizzo di Vercel: arriverà un dominio proprio (con il nuovo nome).
export const SITE_URL = "https://fantaventi2-0.vercel.app";

export function socialPreview(title: string, description: string) {
  return {
    title,
    description,
    siteName: "FantaVenti",
    locale: "it_IT",
    type: "website" as const,
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "FantaVenti" }],
  };
}
