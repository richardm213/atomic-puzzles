import sharp from "sharp";

import { describeCard, jokerCard } from "./casino-rules.js";

const png = (width, height, body) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}">${body}</svg>`,
    ),
  )
    .png()
    .toBuffer();

const flan =
  "M114 13c25-2 49 5 68 19 25 18 39 45 44 72 5 30-4 61-21 83-19 23-48 38-77 39-29 2-62-7-83-27-22-19-32-46-32-75-1-29 9-55 28-76C60 27 88 15 114 13Z";
const bust =
  "M67 175c10-13 25-19 39-24l7-19c-13-12-19-25-18-40 1-18 13-33 30-37 17-4 33 5 40 18l3 15-3 6 11 12q3 4-1 6l-10 1 1 7-4 3 2 4-3 4c2 7-3 11-10 11l-15-2-1 12c11 5 20 13 26 22-29 12-62 13-94 1Z";
const portrait = `
  <path d="${bust}" transform="translate(1 2)" fill="#785126" opacity=".6"/>
  <path d="${bust}" fill="url(#relief)" stroke="#80552b" stroke-width="1.7"/>
  <path d="M97 106c-6-13-4-26 6-37 10-11 28-16 42-9l11 10c-10-4-17-2-23 4l-4 13-9 13-7 28c-7-6-13-13-16-22Z" fill="#b18447" stroke="#896337" stroke-width="1.3"/>
  <path d="M107 84q5-11 17-16m-15 21q7-10 14-11m-19 34q2-11 12-20m-8 27q3-11 8-15m5 15q9 13 14 16m-12-23q-8-5-2-13 3-4 8-1m-4 11 2-7m15-9q8-5 14-1m-12 7 10-1m2 9 5 3m-6 10 8-2m-26 34-8 10m-25-9q9 11 27 24m-37-19q7 9 21 17m17-13 13 10" fill="none" stroke="#80562e" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M103 92q14-26 47-29m-35 34q11-16 37-23" fill="none" stroke="#644821" stroke-width="1.4"/>
  <path d="M111 80q-5-10 1-18 7 8 2 15m9-6q-2-10 4-16 4 6 1 13m5-2q4-9 14-10-2 7-12 10m-31 23q-8-7-7-15 7 3 10 10m11-1q8-8 19-7-4 6-12 8m10-12q7-6 15-4-5 5-12 6" fill="#efcd89" stroke="#8b6131" stroke-width="1"/>
  <path d="M138 87q10-7 22-2m-15 26 7 4m-31 33q-10 8-13 14m-33 11q17 4 31 5" fill="none" stroke="#ffe2a3" stroke-width="1.8" stroke-linecap="round"/>
`;
const galley = `
  <g fill="none" stroke="#815a31" stroke-linecap="round" stroke-linejoin="round">
    <path d="M119 53v94m-4-93q15-6 32 2l-16 4-13-1m-30 26 65-9M83 133l37-68 37 53" stroke-width="2"/>
    <path d="M95 83l53-7q-2 25 15 44-31 13-64 4 8-18-4-41Z" fill="url(#relief)" stroke-width="1.6"/>
    <path d="M111 84q8 19 1 41m10-42q7 23 2 43m10-45q2 26 5 44m5-46q1 26 8 43m-66 13 22-9m33 5 17-11"/>
    <path d="M58 138q23 14 74 12 32 0 57-17l-12 21q-13 18-47 19l-38-1q-25 0-34-34Z" fill="url(#relief)" stroke-width="2"/>
    <path d="M58 138q-13-13-8-22 3-5 9-3 6 3 1 8m124 20 9-11 4 2m-132 13q34 20 109 4m-102 8q32 15 92 2m-77-7 15 24m0-20 14 23m2-22 14 22m1-22 14 20m2-22 14 18" stroke-width="2"/>
    <path d="M56 179q12 5 24 0m-9 8 12-2 10 2 12-2 13 2 14-2 13 2 14-2 12 2m-6-8q11 4 23-1" stroke-width="1.5"/>
    <path d="M71 148q36 14 98 0m-67-61 42-6m-32 39q21 6 43-3" stroke="#ffe1a0" stroke-width="1.8"/>
  </g>
`;

export const renderCoin = (side) =>
  png(
    240,
    240,
    `
    <defs>
      <linearGradient id="edge" x2=".78" y2="1"><stop stop-color="#f2d59a"/><stop offset=".45" stop-color="#ab7c40"/><stop offset=".7" stop-color="#744620"/><stop offset="1" stop-color="#c3985d"/></linearGradient>
      <radialGradient id="metal" cx=".37" cy=".28" r=".78"><stop stop-color="#f6d799"/><stop offset=".59" stop-color="#d9ae65"/><stop offset="1" stop-color="#9e6e39"/></radialGradient>
      <linearGradient id="relief" x1=".17" y1="0" x2=".72" y2="1"><stop stop-color="#fff0bd"/><stop offset=".5" stop-color="#d9ad64"/><stop offset="1" stop-color="#a8773b"/></linearGradient>
      <pattern id="grain" width="19" height="17" patternUnits="userSpaceOnUse"><path d="M3 5h1m6 7h2m5-8h1m-3 11h1M2 16h1" stroke="#75502d" opacity=".2"/><path d="M6 8h1m6-1h1m-7 7h1" stroke="#fff1bd" opacity=".35"/></pattern>
      <path id="legend" d="M40 100a83 83 0 0 1 160 0"/>
    </defs>
    <path d="${flan}" transform="translate(0 4)" fill="#553821" stroke="#4b321d" stroke-width="2"/>
    <path d="${flan}" fill="url(#edge)" stroke="#76502c" stroke-width="1.8"/>
    <path d="${flan}" transform="translate(7 7) scale(.94)" fill="url(#metal)" stroke="#f2d6a0" stroke-width="1.2"/>
    <path d="${flan}" transform="translate(7 7) scale(.94)" fill="url(#grain)"/>
    <circle cx="120" cy="119" r="92" fill="none" stroke="#875b30" stroke-width="2.7" stroke-dasharray="1 5" stroke-linecap="round"/>
    <text fill="#73502e" font-family="Georgia, serif" font-size="15" font-weight="700" letter-spacing="2.4" text-anchor="middle"><textPath xlink:href="#legend" startOffset="50%">${side === "heads" ? "LITVS · AVREVS" : "NAVIS · MARIS"}</textPath></text>
    ${side === "heads" ? portrait : galley}
    <path d="M106 198h28m-21 4h14" fill="none" stroke="#865d36" stroke-width="1.4" stroke-linecap="round"/>
  `,
  );

export async function renderCoinFlips(flips) {
  const size = 112;
  const gap = 12;
  const columns = Math.min(flips.length, 5);
  const rows = Math.ceil(flips.length / columns);
  const heads = await renderCoin("heads");
  const tails = await renderCoin("tails");
  const faces = {
    heads: await sharp(heads).resize(size).png().toBuffer(),
    tails: await sharp(tails).resize(size).png().toBuffer(),
  };

  return sharp({
    create: {
      width: columns * (size + gap) + gap,
      height: rows * (size + gap) + gap,
      channels: 4,
      background: { r: 14, g: 35, b: 49, alpha: 1 },
    },
  })
    .composite(
      flips.map((side, index) => ({
        input: faces[side],
        left: gap + (index % columns) * (size + gap),
        top: gap + Math.floor(index / columns) * (size + gap),
      })),
    )
    .png()
    .toBuffer();
}

const skull = `<path fill="#813344" d="M84 73c-23 0-41 17-41 39 0 14 8 25 21 30l3 13h34l3-13c13-5 21-16 21-30 0-22-18-39-41-39Z"/>
  <g fill="#fcf5e5">
    <ellipse cx="68" cy="111" rx="9" ry="8"/><ellipse cx="100" cy="111" rx="9" ry="8"/>
    <path d="m84 117-6 13h12Zm-9 21h3v10h-3zm7 0h4v10h-4zm8 0h3v10h-3z"/>
  </g>`;

const jokerFace = `<path d="M52 124c6-21 9-28-9-43 23 0 34 10 41 27 5-19 13-29 32-34-10 17-9 29-1 48Z" fill="#713b77"/>
  <path d="M55 121q29 13 58-2l1 12q-32 13-61 1Z" fill="#b27b47"/>
  <circle cx="42" cy="81" r="5" fill="#b27b47"/><circle cx="116" cy="74" r="5" fill="#b27b47"/>
  <text x="84" y="154" font-size="16" font-weight="800" letter-spacing="2">JOKER</text>`;

export const renderCard = (card, deathCard = false) => {
  const joker = card === jokerCard;
  const label = describeCard(card);
  const rank = joker ? "J" : label.slice(0, -1);
  const suit = joker ? "✦" : label.slice(-1);
  const ink = joker ? "#713b77" : suit === "♥" || suit === "♦" ? "#a2273e" : "#182a38";
  const corner = `<text x="30" y="46" font-size="29" font-weight="800">${rank}</text>
    <text x="30" y="70" font-size="25">${suit}</text>`;

  return png(
    168,
    232,
    `
    <defs>
      <linearGradient id="paper" x2="1" y2="1"><stop stop-color="#fffdf2"/><stop offset="1" stop-color="#eadcbc"/></linearGradient>
    </defs>
    <rect x="8" y="7" width="152" height="218" rx="14" fill="#1a2530" opacity=".46"/>
    <rect x="8" y="4" width="152" height="216" rx="13" fill="url(#paper)" stroke="#b3a185" stroke-width="2"/>
    <rect x="16" y="12" width="136" height="200" rx="8" fill="none" stroke="#bead8f" opacity=".7"/>
    <g fill="${ink}" font-family="DejaVu Sans, Arial, sans-serif" text-anchor="middle">
      ${corner}
      <g transform="rotate(180 84 112)">${corner}</g>
      ${joker ? jokerFace : deathCard ? skull : `<text x="84" y="150" font-size="101">${suit}</text>`}
    </g>
  `,
  );
};
