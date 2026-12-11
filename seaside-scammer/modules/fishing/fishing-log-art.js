import { readFile } from "node:fs/promises";
import sharp from "sharp";

import { fishingArtFile } from "./fishing-catalog.js";

const columns = 3;
const tileWidth = 264;
const tileHeight = 206;
const gap = 12;
const artSize = 110;
const width = columns * tileWidth + (columns - 1) * gap;
const fill = {
  Common: "#9bc9c7",
  Uncommon: "#9dcafa",
  Rare: "#ceacf8",
  Exceptional: "#f0ce8d",
  Special: "#7be5de",
};
const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

async function catchArt(name, discovered) {
  const readArt = (file) => readFile(new URL(`../../assets/fishing/${file}`, import.meta.url));
  const source = await readArt(fishingArtFile({ name })).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return readArt("empty.webp");
  });
  const art = await sharp(source)
    .resize(artSize, artSize, { fit: "contain", background: "transparent" })
    .ensureAlpha()
    .png()
    .toBuffer();
  if (discovered) return art;
  return sharp({
    create: { width: artSize, height: artSize, channels: 4, background: "#4d6779" },
  }).composite([{ input: art, blend: "dest-in" }]).png().toBuffer();
}

export async function renderFishingLog(entries) {
  const height = Math.ceil(entries.length / columns) * (tileHeight + gap) - gap;
  const tiles = await Promise.all(entries.map(async (entry, index) => {
    const x = (index % columns) * (tileWidth + gap);
    const y = Math.floor(index / columns) * (tileHeight + gap);
    const { name, count, habitat, rarity, conditions } = entry;
    const art = await catchArt(name, Boolean(count));
    const text = (value, i, size, color, weight = 500) =>
      `<text x="${tileWidth / 2}" y="${i}" text-anchor="middle" font-size="${size}" fill="${color}" font-weight="${weight}">${escape(value)}</text>`;
    const metadata = [habitat, rarity].filter(Boolean).join(" · ");
    return {
      background: `<g transform="translate(${x} ${y})">
        <rect x="1" y="1" width="${tileWidth - 2}" height="${tileHeight - 2}" rx="16"
          fill="${count ? "#172a36" : "#13222c"}" stroke="${count ? "#405969" : "#293d4b"}"/>
        ${count ? `
        <text x="${tileWidth - 15}" y="30" text-anchor="end" font-size="21"
          font-weight="700" fill="#dcecf4">${escape(count)}</text>
        ${text(name, 148, Math.min(26, 475 / name.length), "#eef7fb", 700)}
        ${text(metadata, 172, 18, fill[rarity] ?? "#a9c9d7")}
        ${conditions ? text(conditions, 193, Math.min(16, 410 / conditions.length), "#acc1cf") : ""}
        ` : ""}
      </g>`,
      sprite: { input: art, left: x + (tileWidth - artSize) / 2, top: y + (count ? 14 : 48) },
    };
  }));
  const backdrop = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
      font-family="DejaVu Sans, Arial, sans-serif">${tiles.map(({ background }) => background).join("")}</svg>`,
  );
  return sharp(backdrop).composite(tiles.map(({ sprite }) => sprite)).png().toBuffer();
}
