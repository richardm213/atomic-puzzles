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
