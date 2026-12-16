// Disegna il logo di Kickoff Community: icone, logo con la scritta e anteprima dei link.
// Si rilancia solo se cambia il logo: node scripts/make-brand-images.mjs
import { writeFileSync } from "node:fs";
import sharp from "sharp";

const BG = "#0f0e0c", GOLD = "#d8b66a", GOLD2 = "#b8934a", IVORY = "#f4efe4", MUTE = "#ada594";

// Lettere disegnate a mano: altezza 100, nessun carattere da installare.
const L = {
  K: [66, "M6 -10V110M70 -4L11 54M29 37L72 108"],
  I: [12, "M6 -10V110"],
  C: [86, "M82 21.7A44 44 0 1 0 82 78.3"],
  O: [100, "M50 6a44 44 0 1 0 .01 0Z"],
  F: [56, "M6 -10V110M6 6H56M6 50H48"],
  M: [108, "M8 110V-6L54 72L100 -6V110"],
  U: [76, "M6 -10V62a32 32 0 0 0 64 0V-10"],
  N: [80, "M6 110V-6L74 106V-10"],
  T: [70, "M0 6H70M35 6V110"],
  Y: [74, "M-2 -10L37 52L76 -10M37 50V110"],
};
let uid = 0;
function word(text, x, y, h, color, track, weight = 12) {
  const s = h / 100;
  let cur = 0, out = "";
  for (const ch of text) {
    const [w, d] = L[ch];
    const id = "c" + uid++;
    out += `<g transform="translate(${cur} 0)"><clipPath id="${id}"><rect x="-6" y="0" width="${w + 12}" height="100"/></clipPath><path d="${d}" clip-path="url(#${id})" fill="none" stroke="${color}" stroke-width="${weight}" stroke-miterlimit="10"/></g>`;
    cur += w + track;
  }
  const width = (cur - track) * s;
  return { width, svg: (cx = x, cy = y) => `<g transform="translate(${cx} ${cy}) scale(${s})">${out}</g>` };
}

// Pallone vero: icosaedro troncato proiettato (12 pentagoni, 20 esagoni).
function ball(cx, cy, r, light = IVORY, dark = BG) {
  const f = (1 + Math.sqrt(5)) / 2, V = [];
  for (const a of [-1, 1]) for (const b of [-f, f]) V.push([0, a, b], [a, b, 0], [b, 0, a]);
  const norm = (p) => { const l = Math.hypot(...p); return p.map((v) => v / l); };
  const front = norm(V[0]);
  // Porta un pentagono quasi di fronte, leggermente in alto a sinistra.
  const rot = (p, ax, t) => { const c = Math.cos(t), s = Math.sin(t), q = [...p], [i, j] = ax; q[i] = c * p[i] - s * p[j]; q[j] = s * p[i] + c * p[j]; return q; };
  const t1 = Math.atan2(front[0], front[2]);
  const f1 = rot(front, [0, 2], t1), t2 = Math.atan2(f1[1], f1[2]);
  const R = (p) => rot(rot(rot(rot(p, [0, 2], t1), [1, 2], t2), [0, 1], 0.25), [0, 2], 0.22);
  const P = V.map(R).map((p) => p.map((v) => v / Math.hypot(1, f)));
  const near = (i) => P.map((q, j) => [j, Math.hypot(...q.map((v, k) => v - P[i][k]))]).sort((a, b) => a[1] - b[1]).slice(1, 6).map((x) => x[0]);
  const third = (i, j) => P[i].map((v, k) => v + (P[j][k] - v) / 3);
  const arc = (a, b) => Array.from({ length: 9 }, (_, n) => norm(a.map((v, k) => v + (b[k] - v) * (n / 8))));
  const xy = (p) => { const q = p[2] < 0 ? norm([p[0], p[1], 0]) : p; return (cx + q[0] * r).toFixed(1) + " " + (cy - q[1] * r).toFixed(1); };
  let out = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${light}"/>`, seams = "";
  P.forEach((v, i) => {
    const n = near(i), c = norm(v);
    const u = norm(third(i, n[0]).map((x, k) => x - v[k])), w = [c[1] * u[2] - c[2] * u[1], c[2] * u[0] - c[0] * u[2], c[0] * u[1] - c[1] * u[0]];
    const pts = n.map((j) => third(i, j)).map((p) => { const d = p.map((x, k) => x - v[k]); return [p, Math.atan2(d.reduce((s, x, k) => s + x * w[k], 0), d.reduce((s, x, k) => s + x * u[k], 0))]; }).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
    const ring = pts.flatMap((p, k) => arc(p, pts[(k + 1) % 5]));
    if (ring.some((p) => p[2] > 0.05)) out += `<path d="M${ring.map(xy).join("L")}Z" fill="${dark}"/>`;
    n.forEach((j) => { if (j < i) return; const e = arc(third(i, j), third(j, i)).filter((p) => p[2] > 0); if (e.length > 1) seams += "M" + e.map(xy).join("L"); });
  });
  return out + `<path d="${seams}" fill="none" stroke="${dark}" stroke-width="${r * 0.045}" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${light}" stroke-width="${r * 0.05}"/>`;
}

// La rete gonfiata: una maglia regolare spinta via dal pallone.
function net(bx, by, color, width) {
  const push = (x, y) => { const dx = x - bx, dy = y - by, d = Math.hypot(dx, dy) || 1, k = 26 * Math.exp(-((d / 62) ** 2)); return (x + (dx / d) * k).toFixed(1) + " " + (y + (dy / d) * k).toFixed(1); };
  let out = "";
  for (let c = -82; c <= 180; c += 31) out += "M" + Array.from({ length: 81 }, (_, i) => push(c, i * 5 - 100)).join("L");
  for (let r = -13; r <= 270; r += 31) out += "M" + Array.from({ length: 73 }, (_, i) => push(i * 5 - 100, r)).join("L");
  return `<path d="${out}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
}
// L incrocio: traversa e palo, tagliati dal bordo dell icona.
const posts = (color) => `<path d="M-100 34H166V300" fill="none" stroke="${color}" stroke-width="22" stroke-linejoin="round"/>`;
const inside = (body) => `<clipPath id="in${++uid}"><path d="M-100 34H166V300H-100Z"/></clipPath><g clip-path="url(#in${uid})">${body}</g>`;
const art = () => `<rect x="-100" y="-100" width="400" height="400" fill="${GOLD}"/>${inside(net(108, 92, "#a88743", 3.5))}${posts(BG)}${ball(108, 92, 45, IVORY, BG)}<circle cx="108" cy="92" r="46.5" fill="none" stroke="${BG}" stroke-width="4"/>`;
const svg = (w, h, content, view = `0 0 ${w} ${h}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${view}">${content}</svg>`;
/** Il simbolo con gli angoli tondi, da mettere dentro le pagine. */
const tile = (x, y, size) => {
  const id = "t" + ++uid;
  return `<g transform="translate(${x} ${y}) scale(${size / 200})"><clipPath id="${id}"><rect width="200" height="200" rx="45"/></clipPath><g clip-path="url(#${id})">${art()}</g></g>`;
};
/** Simbolo, KICKOFF e sotto COMMUNITY largo quanto la parola sopra. */
function lockup(x, y, h) {
  const big = word("KICKOFF", 0, 0, h * 0.5, IVORY, 22, 14);
  const s = (h * 0.23) / 100;
  let track = 40;
  track += (big.width - word("COMMUNITY", 0, 0, h * 0.23, GOLD, track, 13).width) / (8 * s);
  const small = word("COMMUNITY", 0, 0, h * 0.23, GOLD, track, 13);
  const left = x + h * 1.22;
  return { width: h * 1.22 + big.width, svg: tile(x, y, h) + big.svg(left, y + h * 0.1) + small.svg(left, y + h * 0.69) };
}
const png = (content, file) => sharp(Buffer.from(content)).flatten({ background: GOLD }).png().toFile(file);

await png(svg(192, 192, art(), "0 0 200 200"), "public/icons/icon-192.png");
await png(svg(512, 512, art(), "0 0 200 200"), "public/icons/icon-512.png");
await png(svg(180, 180, art(), "0 0 200 200"), "public/apple-touch-icon.png");
// Android ritaglia in tondo: stesso disegno più piccolo, con la porta che resta intera.
await png(svg(512, 512, art(), "-36 -36 272 272"), "public/icons/icon-maskable-512.png");
writeFileSync("public/brand/mark.svg", svg(200, 200, tile(0, 0, 200)));
const logo = lockup(0, 0, 100);
writeFileSync("public/brand/logo.svg", svg(Math.ceil(logo.width + 2), 100, logo.svg));
const wide = lockup(0, 0, 250);
await png(svg(1200, 630, `<rect width="1200" height="630" fill="${BG}"/><g transform="translate(${(1200 - wide.width) / 2} 190)">${wide.svg}</g>`), "public/og.png");
console.log("Immagini del logo scritte");
