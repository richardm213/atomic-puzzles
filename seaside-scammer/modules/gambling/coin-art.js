import sharp from "sharp";

import { engravingArt } from "./coin-engravings.js";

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

const renderClassic = (side) =>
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
    ${side === "heads" ? `<g transform="translate(-4 5)">${portrait}</g>` : galley}
    <path d="M106 198h28m-21 4h14" fill="none" stroke="#865d36" stroke-width="1.4" stroke-linecap="round"/>
  `,
  );

function renderLetter(side) {
  const heads = side === "heads";
  const accent = heads ? "#194958" : "#663c25";
  return png(
    240,
    240,
    `
    <defs>
      <linearGradient id="field" x2=".8" y2="1">
        <stop stop-color="#f9fcff"/><stop offset="1" stop-color="#b7c6d4"/>
      </linearGradient>
    </defs>
    <circle cx="120" cy="124" r="105" fill="#536779"/>
    <circle cx="120" cy="119" r="105" fill="url(#field)" stroke="#d7e3eb" stroke-width="2"/>
    <circle cx="120" cy="119" r="95" fill="none" stroke="#738899" stroke-width="2"/>
    <circle cx="120" cy="119" r="90" fill="none" stroke="#f9fcff" stroke-width="1"/>
    <g fill="${accent}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700">
      <text x="120" y="143" font-size="83">${heads ? "H" : "T"}</text>
      <text x="120" y="174" font-size="15" letter-spacing="3">${side.toUpperCase()}</text>
    </g>
    <path d="M54 119h13m106 0h13" fill="none" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
  `,
  );
}

const mintedPortrait = `
  <path class="stamp" d="M69 161c9-10 26-15 39-23l2-13c-10-8-19-22-19-34-1-19 12-34 33-35 15-1 29 7 34 18l2 13 8 11c2 3 0 5-3 5l-6 1v7l-4 3 1 7c0 7-8 10-18 7l-3 13c15 6 27 14 32 23-33 10-66 10-98-3Z"/>
  <path class="shadow" d="M96 105c-13-9-13-34 2-45 17-14 44-8 55 7-13-3-24-2-35 4 1 10-1 16-9 21l-6 16Zm3 41 10-10 2 4 25 16 1 15-19 1c-6-10-12-18-19-26Z"/>
  <path class="detail" d="M104 106q-6-10 2-13 5-1 7 4m20-9q11-6 19 1m-15 5 11-1m-24 24q7 9 17 11m4-15 8 1m-44 26q12 11 27 17l-9 15m-22-20-13 8"/>
  <path class="edge-light" d="M94 80q8-22 32-23m-13 29q2-9 11-14m9 28 13-2m-7 36-2 6m1 16 13 6"/>
`;

const mintedLighthouse = `
  <path class="shadow" d="M58 159 79 146l22 4 18-7 25 4 16-5 21 13v7H58Z"/>
  <path class="stamp" d="M103 146l6-54h22l6 54 9 5v6H94v-6Z
    M105 78h30v14h-30z M101 78l19-15 19 15z"/>
  <path class="detail" d="M113 78v14m14-14v14m-25 2h36m-30 14h24m-27 18h29m-11 20v-9h-6v9m3-84v-6m-25 27-17-5m67 5 17-5"/>
  <path class="edge-light" d="M111 96l-4 49m1-66 12-10m-54 85 16-5m65 0 12-3"/>
  <path class="detail" d="M65 166q9-4 18 0t18 0 18 0 18 0 18 0 18 0m-88 9q9-4 18 0t18 0 18 0 18 0M65 113q8-4 14 3 5-5 11-3m59 8q6-3 12 2 5-5 12-2"/>
`;

function renderModern(side) {
  return png(
    240,
    240,
    `
    <defs>
      <linearGradient id="rim" x2=".83" y2="1">
        <stop stop-color="#f5deb0"/><stop offset=".43" stop-color="#d7b676"/><stop offset=".73" stop-color="#b4864c"/><stop offset="1" stop-color="#e6c68b"/>
      </linearGradient>
      <linearGradient id="center" x2=".81" y2="1">
        <stop stop-color="#e4e9ea"/><stop offset=".43" stop-color="#c1ccd1"/><stop offset="1" stop-color="#8c9ba5"/>
      </linearGradient>
      <linearGradient id="stamp" x2=".82" y2="1">
        <stop stop-color="#f5f6f4"/><stop offset="1" stop-color="#a4b1b9"/>
      </linearGradient>
      <style>
        .stamp {fill:url(#stamp);stroke:#536571;stroke-width:1.7;stroke-linejoin:round}
        .shadow {fill:#7c8b94}
        .detail {fill:none;stroke:#485b68;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
        .edge-light {fill:none;stroke:#f1f4f3;stroke-width:1.6;stroke-linecap:round}
      </style>
    </defs>
    <circle cx="120" cy="125" r="105" fill="#7a5939"/>
    <circle cx="120" cy="125" r="103" fill="none" stroke="#cba369" stroke-width="4" stroke-dasharray="1 2.6"/>
    <circle cx="120" cy="118" r="105" fill="url(#rim)" stroke="#fff0c8" stroke-width="1.2"/>
    <circle cx="120" cy="118" r="101" fill="none" stroke="#875f39" stroke-width="1.4"/>
    <circle cx="120" cy="118" r="78" fill="url(#center)" stroke="#8f7758" stroke-width="1.6"/>
    <circle cx="120" cy="118" r="76" fill="none" stroke="#f1f3ee" stroke-width="1"/>
    <g fill="#644729" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="12">
      <text x="120" y="34" letter-spacing="3.1">SEASIDE</text>
      <text x="120" y="210" letter-spacing="2.3">ONE COIN</text>
    </g>
    <path d="m29 113 1.8 5.2 5.2 1.8-5.2 1.8-1.8 5.2-1.8-5.2-5.2-1.8 5.2-1.8Zm182 0 1.8 5.2 5.2 1.8-5.2 1.8-1.8 5.2-1.8-5.2-5.2-1.8 5.2-1.8Z" fill="#7d5b37"/>
    ${side === "heads" ? mintedPortrait : mintedLighthouse}
  `,
  );
}

function renderEngraving(art) {
  return png(
    240,
    240,
    `
    <defs>
      <radialGradient id="bronze" cx=".34" cy=".29" r=".76">
        <stop stop-color="#eaca91"/><stop offset=".6" stop-color="#be8b50"/><stop offset="1" stop-color="#925c32"/>
      </radialGradient>
      <linearGradient id="engraving" x1=".14" y1="0" x2=".85" y2="1">
        <stop stop-color="#f7daa0"/><stop offset=".62" stop-color="#d4a162"/><stop offset="1" stop-color="#b47d43"/>
      </linearGradient>
      <pattern id="hatch" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
        <path d="M0 0v3" stroke="#75451f" stroke-width="1.25" opacity=".64"/>
      </pattern>
      <pattern id="metalGrain" width="13" height="11" patternUnits="userSpaceOnUse">
        <path d="M3 2h1m4 4h1M2 9h1m8 0h1" stroke="#603919" opacity=".16"/>
      </pattern>
      <style>
        .relief {fill:url(#engraving);stroke:#774820;stroke-width:2.6}
        .shade {fill:url(#hatch)}
        .groove {fill:none;stroke:#71441f;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}
        .ink {fill:#6a401e}
        .cut {fill:#583319;stroke:#ab733b;stroke-width:1.15}
        .shine {fill:#efd29a}
        .glint {fill:none;stroke:#f6d8a0;stroke-width:1.65;stroke-linecap:round}
      </style>
    </defs>
    <circle cx="120" cy="125" r="104" fill="#523720"/>
    <circle cx="120" cy="119" r="105" fill="url(#bronze)" stroke="#825530" stroke-width="2"/>
    <circle cx="120" cy="119" r="99" fill="none" stroke="#eed296" stroke-width="2"/>
    <circle cx="120" cy="119" r="94" fill="none" stroke="#80532d" stroke-width="2.5"
      stroke-dasharray="1 4" stroke-linecap="round"/>
    <g transform="translate(0 4)">${art}</g>
    <circle cx="120" cy="119" r="96" fill="url(#metalGrain)"/>
  `,
  );
}

const engravingStyles = {
  emotes: { heads: "kekw", tails: "cmonbrug" },
  emotes2: { heads: "weirdchamp", tails: "kreygasm" },
};

export function renderCoin(side, { style, [side]: override } = {}) {
  const emote = override ?? engravingStyles[style]?.[side];
  if (emote) return engravingArt(emote).then(renderEngraving);
  if (style === "modern") return renderModern(side);
  if (style === "letter") return renderLetter(side);
  return renderClassic(side);
}

export async function renderCoinFlips(flips, appearance) {
  const size = 112;
  const gap = 12;
  const columns = Math.min(flips.length, 5);
  const rows = Math.ceil(flips.length / columns);
  const faces = Object.fromEntries(
    await Promise.all(
      [...new Set(flips)].map(async (side) => [
        side,
        await sharp(await renderCoin(side, appearance))
          .resize(size)
          .png()
          .toBuffer(),
      ]),
    ),
  );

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
