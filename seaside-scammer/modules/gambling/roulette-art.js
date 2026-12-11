import sharp from "sharp";

import { rouletteColor, rouletteWheel } from "./casino-rules.js";

const palettes = {
  red: { light: "#b4454d", dark: "#53222e" },
  black: { light: "#303945", dark: "#121823" },
  green: { light: "#327d66", dark: "#123b37" },
};
const center = 210;

const point = (radius, radians) =>
  [
    (center + radius * Math.sin(radians)).toFixed(2),
    (center - radius * Math.cos(radians)).toFixed(2),
  ].join(" ");

function pockets(number) {
  const wheel = number === "00" ? [...rouletteWheel.slice(0, 19), "00", ...rouletteWheel.slice(19)] : rouletteWheel;
  const selected = wheel.indexOf(number);
  const pocketAngle = (Math.PI * 2) / wheel.length;
  return wheel
    .map((pocket, index) => {
      const middle = (index - selected) * pocketAngle;
      const start = middle - pocketAngle / 2;
      const end = middle + pocketAngle / 2;
      const winner = pocket === number;
      const [x, y] = point(151, middle).split(" ");
      return `<path fill="url(#${rouletteColor(pocket)})" stroke="${winner ? "#f8e5b5" : "#a98152"}" stroke-width="${winner ? 2 : 0.9}"
        d="M ${point(185, start)} A 185 185 0 0 1 ${point(185, end)}
        L ${point(138, end)} A 138 138 0 0 0 ${point(138, start)} Z"/>
      <text x="${x}" y="${Number(y) + 5}" fill="${winner ? "#fff7dc" : "#f0e5d3"}" font-size="15"
        transform="rotate(${(middle * 180) / Math.PI} ${x} ${y})">${pocket}</text>`;
    })
    .join("");
}

export function renderRoulette(number) {
  const pocketColor = rouletteColor(number);
  const colorStops = Object.entries(palettes)
    .map(
      ([name, { light, dark }]) =>
        `<linearGradient id="${name}" x2="0" y2="1"><stop stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420" viewBox="0 0 420 420">
    <defs>
      ${colorStops}
      <radialGradient id="felt" cx=".46" cy=".3" r=".74"><stop stop-color="#244748"/><stop offset="1" stop-color="#0e1c2b"/></radialGradient>
      <radialGradient id="bowl"><stop stop-color="#315657"/><stop offset=".66" stop-color="#203f44"/><stop offset="1" stop-color="#101f2b"/></radialGradient>
      <linearGradient id="metal" x1="0" y1="0" x2=".85" y2="1">
        <stop stop-color="#f0d195"/><stop offset=".32" stop-color="#aa8553"/><stop offset=".52" stop-color="#5d4534"/>
        <stop offset=".8" stop-color="#c79f66"/><stop offset="1" stop-color="#745638"/>
      </linearGradient>
      <radialGradient id="ball" cx=".3" cy=".25"><stop stop-color="#fffdf5"/><stop offset=".63" stop-color="#eae0c9"/><stop offset="1" stop-color="#a09583"/></radialGradient>
      <pattern id="weave" width="6" height="6" patternUnits="userSpaceOnUse">
        <path d="M0 1h6M1 0v6" stroke="#cbe3e2" stroke-width=".4" opacity=".16"/>
      </pattern>
    </defs>
    <rect width="420" height="420" rx="22" fill="url(#felt)"/>
    <rect width="420" height="420" rx="22" fill="url(#weave)"/>
    <circle cx="210" cy="214" r="201" fill="#080e16" opacity=".7"/>
    <circle cx="210" cy="210" r="201" fill="#27252a" stroke="#c8a572" stroke-width="1.1"/>
    <circle cx="210" cy="210" r="196" fill="none" stroke="url(#metal)" stroke-width="5"/>
    <circle cx="210" cy="210" r="189" fill="none" stroke="#634932" stroke-width="3"/>
    <circle cx="210" cy="210" r="139" fill="url(#bowl)" stroke="#e2be81" stroke-width="2"/>
    <circle cx="210" cy="210" r="129" fill="none" stroke="#d3ae73" stroke-opacity=".4"/>
    <path d="M210 81v258M81 210h258M119 119l182 182m0-182L119 301" fill="none" stroke="#92b7ac" stroke-opacity=".18" stroke-width="2"/>
    <circle cx="210" cy="210" r="109" fill="none" stroke="#9cbfb5" stroke-opacity=".18" stroke-dasharray="2 5"/>
    <g text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700">
      ${pockets(number)}
      <circle cx="210" cy="210" r="163" fill="none" stroke="#e8bb6e" stroke-opacity=".35"/>
      <circle cx="210" cy="210" r="85" fill="#10212b" stroke="url(#metal)" stroke-width="2.4"/>
      <circle cx="210" cy="210" r="76" fill="url(#${pocketColor})" stroke="#e3be80" stroke-opacity=".53"/>
      <text x="210" y="235" fill="#fff1d5" font-size="74" letter-spacing="-2">${number}</text>
    </g>
    <circle cx="210" cy="36.5" r="7.9" fill="#141317" opacity=".75"/>
    <circle cx="210" cy="35" r="7" fill="url(#ball)" stroke="#ffefd7" stroke-width=".7"/>
  </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}
