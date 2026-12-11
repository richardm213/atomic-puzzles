import { readFile } from "node:fs/promises";

const kreyBust = `
  <path class="relief" d="M90 139q12 16 30 16t28-16l-4 22c5 4 11 7 18 9l21 11-5 7c-35 10-82 10-116 0l-5-7 21-11c7-2 13-5 17-9Z"/>
  <path class="shade" d="M96 154q11 14 27 14 11-2 21-13l-1 10q-18 16-43 5Zm-22 20q14 13 40 19l-36-1-15-10Zm93-1q-14 13-36 20l29-1 18-8Z"/>
  <path class="groove" d="M94 163q7 13 26 15 15 0 24-15m-55 4q11 14 31 16 17-1 28-16m-85 15 10-5m93 0 10 6m-97 3 8 4m73-4-8 4"/>
  <path class="glint" d="M97 165q9 12 23 12 14 0 22-12m-74 17 9-4m87 0 9 5"/>
`;

const portraits = {
  kekw: { x: 46, y: 43, size: 148 },
  cmonbrug: { x: 46, y: 43, size: 148 },
  // Wider frame from Cross Counter TV: https://www.youtube.com/watch?v=g9TNY75jhcs&t=26s
  weirdchamp: { x: 44, y: 40, size: 152 },
  kreygasm: { x: 62, y: 48, size: 116, surround: kreyBust },
};

export async function engravingArt(emote) {
  const { x, y, size, surround = "" } = portraits[emote];
  const stamp = await readFile(new URL(`../../assets/coin-emotes/${emote}.png`, import.meta.url));
  return `${surround}<image x="${x}" y="${y}" width="${size}" height="${size}" xlink:href="data:image/png;base64,${stamp.toString("base64")}"/>`;
}
