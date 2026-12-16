// Disegna public/og.png, l'immagine che compare quando si manda un link del sito.
// Si rilancia solo se cambiano nome, colori o frase: npx tsx scripts/make-og-image.tsx
import { writeFileSync } from "node:fs";
import { createElement as h } from "react";
import { ImageResponse } from "next/og";

const GOLD = "#d8b66a";

const jersey = h(
  "svg",
  { width: 260, height: 308, viewBox: "0 0 64 76" },
  h("path", { d: "M16 18c4-8 8-10 16-10s12 2 16 10l10 8-8 10h-6v32H20V36h-6L6 26z", fill: GOLD }),
  h("path", { d: "M32 8c6 0 10 2 14 10l10 8-8 10h-6v32H32z", fill: "#f4efe4" }),
  h("path", { d: "M26 10h12l-6 9z", fill: "#0f0e0c" }),
);

const picture = h(
  "div",
  { style: { display: "flex", width: "100%", height: "100%", alignItems: "center", justifyContent: "space-between", padding: "0 90px", background: "#0f0e0c", color: "#f4efe4" } },
  h(
    "div",
    { style: { display: "flex", flexDirection: "column", width: 700 } },
    h("div", { style: { display: "flex", fontSize: 104, color: GOLD } }, "Kickoff Community"),
    h("div", { style: { display: "flex", fontSize: 44, marginTop: 24, lineHeight: 1.35 } }, "Fantacalcio e giochi a eliminazione sulla Serie A e la Premier League."),
  ),
  h("div", { style: { display: "flex" } }, jersey),
);

async function main() {
  const image = new ImageResponse(picture, { width: 1200, height: 630 });
  writeFileSync("public/og.png", Buffer.from(await image.arrayBuffer()));
  console.log("public/og.png scritto");
}

void main();
