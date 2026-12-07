// Input: [AtomicDB key, label, UCI route, optional target FEN] rows, then [notation, moves] per archived game.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";

import { makeFen, parseFen } from "chessops/fen";
import { makeSanAndPlay, parseSan } from "chessops/san";
import { makeUci, parseUci } from "chessops/util";
import { Atomic } from "chessops/variant";

const [targetsPath, gamesPath] = process.argv.slice(2);
if (!targetsPath || !gamesPath) {
  throw new Error("Usage: node scripts/rank-atomic-opening-routes.mjs targets.json games.ndjson");
}

const positionFen = (position) => makeFen(position.toSetup()).replace(/ \d+ \d+$/, " 0 1");
const atomicDbKey = (fen) => createHash("sha256").update(fen).digest("hex");
const quickKey = ({ board: { occupied }, turn }) =>
  occupied.lo ^ Math.imul(occupied.hi, 31) ^ Number(turn === "white");
const describeRoute = (moves) => {
  const position = Atomic.default();
  const san = moves.map((uci) => {
    const move = parseUci(uci);
    if (!move || !position.isLegal(move)) throw new Error(`Invalid opening move: ${uci}`);
    return makeSanAndPlay(position, move);
  });
  return { position, san };
};

const targets = JSON.parse(await readFile(targetsPath, "utf8")).map(
  ([id, name, source, sourceFen]) => {
    let position;
    try {
      position = describeRoute(source).position;
    } catch {
      // Some explorer lines start from a custom setup.
    }
    const routeVerified = position && atomicDbKey(positionFen(position)) === id;
    if (!routeVerified) {
      if (!sourceFen) throw new Error(`Missing target FEN for ${name} (${id})`);
      position = Atomic.fromSetup(parseFen(sourceFen).unwrap()).unwrap();
    }
    const fen = positionFen(position);
    if (atomicDbKey(fen) !== id) throw new Error(`Unexpected target FEN for ${name} (${id})`);
    return {
      id,
      name,
      fen,
      source: routeVerified ? source : [],
      quick: quickKey(position),
      routes: new Map(),
    };
  },
);
const possiblePositions = new Set(targets.map(({ quick }) => quick));
const targetsByFen = new Map(targets.map((target) => [target.fen, target]));
const games = createInterface({ input: createReadStream(gamesPath), crlfDelay: Infinity });
let gamesCount = 0;
for await (const line of games) {
  const [notation, moves] = JSON.parse(line);
  const position = Atomic.default();
  const prefix = [];
  for (const token of moves) {
    const move = notation === "uci" ? parseUci(token) : parseSan(position, token);
    if (!move || !("from" in move) || !position.board[position.turn].has(move.from)) break;
    prefix.push(makeUci(move));
    position.play(move);
    if (!possiblePositions.has(quickKey(position))) continue;
    const target = targetsByFen.get(positionFen(position));
    if (!target) continue;
    const route = prefix.join(" ");
    target.routes.set(route, (target.routes.get(route) ?? 0) + 1);
  }
  gamesCount++;
}

const rows = targets.map(({ id, name, fen, routes, source }) => {
  const [route, games] = [...routes.entries()].sort(
    ([left, leftCount], [right, rightCount]) =>
      rightCount - leftCount || left.length - right.length || left.localeCompare(right),
  )[0] ?? ["", 0];
  const moves = route ? route.split(" ") : source;
  const { san } = describeRoute(moves);
  return { id, name, fen, moves, san, games };
});
console.error(
  `${gamesCount} games, ${rows.length} openings, ${rows.filter(({ games }) => games > 0).length} observed routes`,
);
console.log(JSON.stringify(rows));
