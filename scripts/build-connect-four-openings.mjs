import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";

import { connectFourPosition } from "../shared/domain/connectFour.ts";

const [path, source, sourceUrl, minRatingText] = process.argv.slice(2);
const minRating = minRatingText === undefined ? undefined : Number(minRatingText);
if (!path || !source || !sourceUrl || (minRating !== undefined && !Number.isFinite(minRating))) {
  throw new Error(
    "Usage: node scripts/build-connect-four-openings.mjs <games.jsonl|teacher-v2.txt> <source label> <source URL> [minimum rating for both players]",
  );
}

const teacherTranscript = path.endsWith(".txt");
const openingPlies = 6;
const totals = ["Red", "Draw", "Yellow"];
const counts = new Map();
const games = createInterface({
  input: createReadStream(path, { encoding: teacherTranscript ? "latin1" : "utf8" }),
  crlfDelay: Infinity,
});
let complete = 0;
let skipped = 0;
let incomplete = 0;

for await (const record of games) {
  if (!record.trim()) continue;
  let game;
  if (teacherTranscript) {
    if (record.length % 10 !== 0 || record.length > 420) {
      skipped++;
      continue;
    }
    game = {
      moves: Array.from({ length: record.length / 10 }, (_, ply) =>
        String.fromCharCode(record.charCodeAt(ply * 10 + 9) - 16),
      ).join(""),
    };
  } else {
    game = JSON.parse(record);
  }

  const position = typeof game?.moves === "string" ? connectFourPosition(game.moves) : null;
  if (
    !position ||
    (minRating !== undefined &&
      ![game.redRating, game.yellowRating].every(
        (rating) => Number.isFinite(rating) && rating >= minRating,
      ))
  ) {
    skipped++;
    continue;
  }
  if (!position.outcome) {
    incomplete++;
    continue;
  }
  complete++;
  const outcome = totals.indexOf(position.outcome);
  for (let ply = 0; ply < Math.min(openingPlies, game.moves.length); ply++) {
    const prefix = game.moves.slice(0, ply);
    const move = Number(game.moves[ply]) - 1;
    if (!counts.has(prefix)) counts.set(prefix, Array(21).fill(0));
    counts.get(prefix)[move * 3 + outcome]++;
  }
}

if (complete === 0) throw new Error("No completed standard Connect Four games.");
const output = resolve("public/connect-four-openings");
await mkdir(output, { recursive: true });
const write = (name, data) => writeFile(resolve(output, name), JSON.stringify(data) + "\n");
await write("index.json", {
  source,
  sourceUrl,
  games: complete,
  openingPlies,
  firstMoves: counts.get(""),
});
for (let file = 1; file <= 7; file++) {
  const shard = Object.fromEntries(
    [...counts]
      .filter(([prefix]) => prefix.startsWith(String(file)))
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  await write(`${file}.json`, shard);
}
console.log({ complete, incomplete, skipped, prefixes: counts.size });
