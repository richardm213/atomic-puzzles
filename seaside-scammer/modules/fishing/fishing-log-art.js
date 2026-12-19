import { readFile } from "node:fs/promises";
import sharp from "sharp";

import { fishingArtFile } from "./fishing-catalog.js";

const tileWidth = 264;
const tileHeight = 206;
const gap = 12;
const artSize = 122;
const gridWidth = (columns) => columns * tileWidth + (columns - 1) * gap;
const fill = {
  Common: "#9bc9c7",
  Uncommon: "#9dcafa",
  Rare: "#ceacf8",
  Exceptional: "#f0ce8d",
  Special: "#7be5de",
  Treasure: "#f0ce8d",
};
const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

async function catchArt(name, rarity) {
  const readArt = (file) => readFile(new URL(`../../assets/fishing/${file}`, import.meta.url));
  const source = await readArt(fishingArtFile({ name, kind: rarity === "Treasure" ? "treasure" : "" })).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return readArt("empty.webp");
  });
  return sharp(source)
    .resize(artSize, artSize, { fit: "contain", background: "transparent" })
    .ensureAlpha()
    .png()
    .toBuffer();
}

export async function renderFishingLog(entries) {
  const columns = Math.min(3, entries.length);
  const width = gridWidth(columns);
  const height = Math.ceil(entries.length / columns) * (tileHeight + gap) - gap;
  const tiles = await Promise.all(entries.map(async (entry, index) => {
    const row = Math.floor(index / columns);
    const rowColumns = Math.min(columns, entries.length - row * columns);
    const x = (width - gridWidth(rowColumns)) / 2 + (index % columns) * (tileWidth + gap);
    const y = row * (tileHeight + gap);
    const { name, count, habitat, rarity, conditions } = entry;
    if (!count) {
      return {
        background: `<g transform="translate(${x} ${y})">
          <rect x="1" y="1" width="${tileWidth - 2}" height="${tileHeight - 2}" rx="16"
            fill="#131f2a" stroke="#2c3b49"/>
          <text x="${tileWidth / 2}" y="${tileHeight / 2 + 17}" text-anchor="middle"
            font-size="54" font-weight="600" fill="#889faf">?</text>
        </g>`,
      };
    }
    const art = await catchArt(name, rarity);
    const text = (value, i, size, color, weight = 500) =>
      `<text x="${tileWidth / 2}" y="${i}" text-anchor="middle" font-size="${size}" fill="${color}" font-weight="${weight}">${escape(value)}</text>`;
    const metadata = [habitat, rarity].filter(Boolean).join(" · ");
    const badgeWidth = 22 + count.length * 9;
    return {
      background: `<g transform="translate(${x} ${y})">
        <rect x="1" y="1" width="${tileWidth - 2}" height="${tileHeight - 2}" rx="16"
          fill="#162633" stroke="#364858"/>
        <path d="M2 135H${tileWidth - 2}V190Q${tileWidth - 2} 204 ${tileWidth - 16} 204H16Q2 204 2 190Z" fill="#101d28"/>
        <rect x="${tileWidth - badgeWidth - 12}" y="12" width="${badgeWidth}" height="25"
          rx="9" fill="#223744"/>
        <text x="${tileWidth - 12 - badgeWidth / 2}" y="30" text-anchor="middle" font-size="16"
          font-weight="700" fill="#e3eff6">${escape(count)}</text>
        ${text(name, 158, Math.min(24, 465 / name.length), "#f1f6fa", 700)}
        ${text(metadata, conditions ? 178 : 184, 17, fill[rarity] ?? "#a9c9d7")}
        ${conditions ? text(conditions, 195, Math.min(14, 400 / conditions.length), "#a6b7c6") : ""}
      </g>`,
      sprite: { input: art, left: x + (tileWidth - artSize) / 2, top: y + 7 },
    };
  }));
  const backdrop = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
      font-family="DejaVu Sans, Arial, sans-serif">${tiles.map(({ background }) => background).join("")}</svg>`,
  );
  return sharp(backdrop).composite(tiles.flatMap(({ sprite }) => sprite ? [sprite] : [])).png().toBuffer();
}
