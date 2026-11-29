// L'anteprima che compare quando si manda un link del sito (WhatsApp e simili).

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
