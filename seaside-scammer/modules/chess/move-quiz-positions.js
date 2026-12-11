import { makeFen } from "chessops/fen";
import { makeSan, parseSan } from "chessops/san";
import { parseUci } from "chessops/util";
import { atomicDbQueryUrl } from "../../../shared/domain/chess/atomicDbPositionUrl.ts";
import { site } from "../../atomic-puzzles.js";
import { positionAtPly } from "./elo-replay.js";
import { rankWithStockfish } from "./theory-engine.js";

const cutoff = -600;
const batchSize = 20;

export function guessMove(position, input) {
  if (!input) return null;
  const san = /^([o0]-){1,2}[o0][+#]?$/i.test(input)
    ? input.toUpperCase().replaceAll("0", "O")
    : input;
  const uci = parseUci(input.toLowerCase());
  const move =
    uci && position.isLegal(uci)
      ? uci
      : (parseSan(position, san) ?? parseSan(position, san[0].toUpperCase() + san.slice(1)));
  return move && "from" in move ? makeSan(position, move) : null;
}

export function candidatesFor(game, plies) {
  return plies.flatMap((ply) => {
    try {
      const { position } = positionAtPly(game, ply);
      return position.isEnd() ? [] : [{ game, ply, position, fen: makeFen(position.toSetup()) }];
    } catch {
      // Skip positions the archive cannot replay.
      return [];
    }
  });
}

async function atomicDbRankings(candidates) {
  const response = await fetch(`${site}/api/atomicdb-analysis`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fens: [...new Set(candidates.map(({ fen }) => fen))] }),
    signal: AbortSignal.timeout(3_000),
  });
  if (!response.ok) throw new Error(`AtomicDB returned HTTP ${response.status}.`);
  return (await response.json()).positions;
}

export async function lookupAtomicDbKey(position) {
  const fen = makeFen(position.toSetup());
  const positions = await atomicDbRankings([{ fen }]).catch(() => null);
  return positions?.[fen]?.key;
}

function atomicDbMoves(position) {
  if (!position) return [];
  const evaluated = ({ score, mate, status }) =>
    Number.isFinite(score) ||
    Number.isFinite(mate) ||
    ["WHITE_WIN", "BLACK_WIN", "DRAW"].includes(status);
  const moves = (position.moves ?? []).filter(evaluated);
  const best = moves.find(({ uci }) => uci === position.best_move);
  if (!best && (!position.best_move || !evaluated(position))) return moves;
  return [
    best ?? { ...position, uci: position.best_move },
    ...moves.filter((move) => move !== best),
  ];
}

function atomicDbMate(value) {
  const distance = 10_000 - Math.abs(value);
  return Number.isInteger(value) && distance > 0 && distance < 500
    ? Math.sign(value) * distance
    : null;
}

function formatEvaluation(line, source) {
  const { score, point, closure, status } = line;
  const mate = Number.isFinite(line.mate)
    ? line.mate
    : source === "AtomicDB"
      ? (atomicDbMate(score) ??
        (closure === "MATE_PV" &&
        Math.abs(score) === 10_000 &&
        Math.sign(score) === Math.sign(point)
          ? atomicDbMate(point)
          : null))
      : null;
  if (mate !== null) return mate < 0 ? `−#${-mate}` : `#${mate}`;
  if (status === "WHITE_WIN") return "White wins";
  if (status === "BLACK_WIN") return "Black wins";
  if (status === "DRAW") return "0.00";
  const pawns = (line.cp ?? score) / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}

function rankedSan(position, moves, source, limit = 5) {
  const ranked = new Map();
  for (const line of moves) {
    const san = guessMove(position, line.uci);
    if (san && !ranked.has(san))
      ranked.set(san, { san, evaluation: formatEvaluation(line, source) });
    if (ranked.size === limit) break;
  }
  return [...ranked.values()];
}

export async function extendedMoveRankings(position, source) {
  const fen = makeFen(position.toSetup());
  if (source === "AtomicDB") {
    const response = await fetch(atomicDbQueryUrl(fen), { signal: AbortSignal.timeout(3_000) });
    if (!response.ok) return [];
    return rankedSan(position, atomicDbMoves(await response.json()), source, Infinity);
  }
  return rankedSan(position, await rankWithStockfish(fen, 256), source, Infinity);
}

export function nextSameSideCandidates(game, ply) {
  return ply + 2 < game.moves.length ? candidatesFor(game, [ply + 2]) : [];
}

function clearsCutoff(line, turn) {
  if (!line) return undefined;
  if (Number.isFinite(line.mate)) return line.mate > 0;
  if (line.status === "WHITE_WIN") return turn === "white";
  if (line.status === "BLACK_WIN") return turn === "black";
  if (line.status === "DRAW") return true;
  const score = line.cp ?? line.score;
  return Number.isFinite(score) ? score > cutoff : undefined;
}

export async function chooseQuizPosition(
  candidates,
  { ranked = false, recentPositions = [] } = {},
) {
  if (ranked) {
    const seen = new Set(recentPositions);
    candidates = candidates.flatMap((candidate) => {
      const positionKey = candidate.fen.split(" ", 4).join(" ");
      if (seen.has(positionKey)) return [];
      seen.add(positionKey);
      return [{ ...candidate, positionKey }];
    });
  }
  const fallback = [];
  for (let start = 0; start < candidates.length; start += batchSize) {
    const batch = candidates.slice(start, start + batchSize);
    let positions;
    try {
      positions = await atomicDbRankings(batch);
    } catch (error) {
      console.warn("Quiz AtomicDB lookup failed:", error.message);
      fallback.push(...batch.slice(0, 2 - fallback.length));
      break;
    }
    for (const candidate of batch) {
      const { game, ply, position, fen, positionKey } = candidate;
      const entry = positions?.[fen];
      const lines = atomicDbMoves(entry);
      const suitable = clearsCutoff(entry, position.turn) ?? clearsCutoff(lines[0], position.turn);
      if (suitable === false) continue;
      if (suitable) {
        if (!ranked) return { game, ply };
        const moves = rankedSan(position, lines, "AtomicDB");
        if (moves.length)
          return {
            game,
            ply,
            source: "AtomicDB",
            moves,
            atomicDbKey: entry.key,
            positionKey,
            turn: position.turn,
          };
      }
      if (fallback.length < 2) fallback.push(candidate);
    }
  }

  for (const { game, ply, position, fen, positionKey } of fallback) {
    try {
      const lines = await rankWithStockfish(fen);
      if (!lines.length) break;
      if (!clearsCutoff(lines[0], position.turn)) continue;
      if (!ranked) return { game, ply };
      const moves = rankedSan(position, lines, "Atomic Stockfish");
      if (moves.length)
        return { game, ply, source: "Atomic Stockfish", moves, positionKey, turn: position.turn };
    } catch (error) {
      console.warn("Quiz Stockfish fallback failed:", error.message);
      break;
    }
  }
  return null;
}
