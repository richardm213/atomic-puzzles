import { readFileSync } from "node:fs";
import sharp from "sharp";
import { slotMultipliers } from "./casino-rules.js";

const slotArt = {
  wave: '<path d="M6 39c14-1 15-23 31-25 12-2 20 7 20 17-5-6-13-6-16-1-3 7 5 12 17 12-12 10-21 9-32 4-7-4-13-5-20-2z" fill="#2d8794"/><path d="M25 29c6-12 20-14 26-7" fill="none" stroke="#b5e8dd"/>',
  shell:
    '<path d="M28 54 10 39C-3 20 16 9 22 12c6-6 14-6 20 0 6-3 25 8 12 27L36 54Z" fill="#d98391"/><path d="M32 48 16 26m16 22-7-29m7 29 7-29m-7 29 16-22" fill="none" stroke="#8e3b57"/>',
  compass:
    '<circle cx="32" cy="32" r="26" fill="#183f4d" stroke="#f4d695"/><path d="m42 17-5 20-15 10 5-20Z" fill="#f7d994"/><path d="m27 27 10 10-15 10Z" fill="#df8c6c"/><circle cx="32" cy="32" r="2" fill="#173846"/>',
  anchor:
    '<circle cx="32" cy="13" r="6" fill="none" stroke="#99703a"/><path d="M32 19v35M21 26h22M9 37c0 10 8 17 23 17s23-7 23-17M5 42l4-7 8 5m30 0 8-5 4 7" fill="none" stroke="#99703a"/>',
  treasure:
    '<path d="M7 29c0-9 5-15 12-15h26c7 0 12 6 12 15v24H7Z" fill="#8b573e" stroke="#462e25"/><path d="M7 29h50M16 16v37m32-37v37" stroke="#e9bc64" fill="none"/><rect x="27" y="25" width="10" height="13" rx="2" fill="#ffdf88" stroke="#734a2a"/><path d="M32 30v4" stroke="#523528"/><path d="m48 6 3 5 5 3-5 2-3 5-2-5-5-2 5-3Z" fill="#f7de9a"/>',
  lighthouse:
    '<path d="M24 56h16l-2-31H26zm-2-34h20v-9H22Zm-4-9h28L32 4Z" fill="#bd935a"/><path d="M25 34h14l1 8H24zm-3-12h20v5H22Z" fill="#ca5b65"/><path d="m15 15-9-4m9 11H5m44-7 9-4m-9 11h10" fill="none" stroke="#b39259"/>',
};

const emoteArt = Object.fromEntries(
  [...Object.keys(slotMultipliers.emotes), ...Object.keys(slotMultipliers.players), "nh3d4"].map(
    (symbol) => {
      const path = new URL(`../../assets/slot-emotes/${symbol}.png`, import.meta.url);
      return [symbol, readFileSync(path).toString("base64")];
    },
  ),
);

const bulbXs = [126, 153, 180, 207, 234, 261, 288];

function reel(symbol, index) {
  const x = 64 + index * 100;
  const symbolArt = emoteArt[symbol]
    ? `<image x="8" y="30" width="78" height="78" xlink:href="data:image/png;base64,${emoteArt[symbol]}"/>`
    : `<g transform="translate(14 35)" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round">${slotArt[symbol]}</g>`;
  return `<g transform="translate(${x} 113)">
    <rect width="94" height="137" rx="11" fill="url(#reel)" stroke="#171b22" stroke-width="2"/>
    <path d="M4 17h86M4 120h86" stroke="#625446" stroke-opacity=".35"/>
    ${symbolArt}
    <path d="M9 15v107" stroke="#fff5dc" stroke-opacity=".37" stroke-width="1.5" stroke-linecap="round"/>
  </g>`;
}

export function renderSlots(reels) {
  const jackpot = reels.every((symbol) => symbol === reels[0]);
  const lights = bulbXs
    .map(
      (x) =>
        `<circle cx="${x}" cy="75" r="5" fill="url(#${jackpot ? "lit" : "bulb"})" stroke="#7d5632"/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="460" height="382" viewBox="0 0 460 382">
    <defs>
      <linearGradient id="enamel" x1="0" y1="0" x2="1" y2="1">
        <stop stop-color="#3c7477"/><stop offset=".42" stop-color="#184850"/><stop offset="1" stop-color="#0d2631"/>
      </linearGradient>
      <linearGradient id="metal" x1="0" y1="0" x2=".95" y2="1">
        <stop stop-color="#f8db9e"/><stop offset=".25" stop-color="#b08448"/><stop offset=".55" stop-color="#6a482f"/><stop offset="1" stop-color="#e8bc77"/>
      </linearGradient>
      <linearGradient id="reel" x2="0" y2="1">
        <stop stop-color="#a89883"/><stop offset=".22" stop-color="#e4d5b9"/><stop offset=".56" stop-color="#fff3db"/><stop offset=".79" stop-color="#ded0b5"/><stop offset="1" stop-color="#9a8671"/>
      </linearGradient>
      <radialGradient id="knob" cx=".3" cy=".25">
        <stop stop-color="#f3968d"/><stop offset=".46" stop-color="#bf4f57"/><stop offset="1" stop-color="#67282f"/>
      </radialGradient>
      <radialGradient id="bulb" cx=".35" cy=".30"><stop stop-color="#efcf90"/><stop offset="1" stop-color="#8e6538"/></radialGradient>
      <radialGradient id="lit" cx=".36" cy=".32"><stop stop-color="#fffbea"/><stop offset=".4" stop-color="#ffe191"/><stop offset="1" stop-color="#c27c34"/></radialGradient>
    </defs>
    <ellipse cx="216" cy="354" rx="182" ry="13" fill="#080f17" opacity=".58"/>
    <path d="M381 215h12q11 0 11-12v-83" fill="none" stroke="#1a2833" stroke-width="15" stroke-linecap="round"/>
    <path d="M381 214h12q11 0 11-12v-83" fill="none" stroke="url(#metal)" stroke-width="9" stroke-linecap="round"/>
    <path d="M404 126v51" fill="none" stroke="#fbdfa6" stroke-width="2" stroke-opacity=".65" stroke-linecap="round"/>
    <circle cx="404" cy="112" r="18" fill="#462532" stroke="#271d22" stroke-width="2"/>
    <circle cx="404" cy="109" r="17" fill="url(#knob)" stroke="#e19183" stroke-width="1.1"/>
    <path d="M38 94q0-33 37-43 132-69 264 0 37 10 37 43v229q0 22-22 22H60q-22 0-22-22Z" fill="#0c1f2a" stroke="#1a2828" stroke-width="3" transform="translate(6 5)"/>
    <path d="M38 94q0-33 37-43 132-69 264 0 37 10 37 43v229q0 22-22 22H60q-22 0-22-22Z" fill="url(#enamel)" stroke="url(#metal)" stroke-width="3.3"/>
    <path d="M47 92q2-23 32-34 128-67 256 0 28 9 32 34" fill="none" stroke="#f5d699" stroke-opacity=".56" stroke-width="1.5"/>
    <path d="M111 82q15-36 96-36t96 36" fill="none" stroke="#b68c59" stroke-opacity=".6" stroke-width="1.3"/>
    ${lights}
    <rect x="53" y="102" width="308" height="159" rx="17" fill="url(#metal)"/>
    <rect x="59" y="108" width="296" height="147" rx="13" fill="#101e2c"/>
    ${reels.map(reel).join("")}
    <path d="m58 174 7 7-7 7m298-14-7 7 7 7" fill="none" stroke="#fde1a3" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M40 275h334l-14 22H53Z" fill="url(#metal)" stroke="#715236" stroke-width="1"/>
    <path d="M54 283h306" fill="none" stroke="#fee6b2" stroke-opacity=".62" stroke-width="1.2"/>
    <rect x="135" y="307" width="144" height="23" rx="10" fill="#13222a" stroke="#b78b53" stroke-width="1.3"/>
    <path d="M146 324h122" fill="none" stroke="#d5b07a" stroke-opacity=".6" stroke-width="2" stroke-linecap="round"/>
    <path d="M65 317h36m212 0h36" fill="none" stroke="#b28b5f" stroke-opacity=".65" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
