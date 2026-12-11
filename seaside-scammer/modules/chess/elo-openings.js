import { normalizeMove } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { makeSan, parseSan } from "chessops/san";
import { makeUci, parseUci } from "chessops/util";
import { Atomic } from "chessops/variant";

import { atomicOpenings } from "../../../shared/domain/atomicOpenings.ts";
import { SPEED_FILTERS } from "../../../src/features/analysisWorkspace/openingExplorerSettings.ts";
import { site } from "../../atomic-puzzles.js";

const compact = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const aliases = new Map(
  atomicOpenings.flatMap((opening) =>
    [opening.id, opening.name, opening.tag.label].map((name) => [compact(name), opening]),
  ),
);
const speedsByMode = new Map(SPEED_FILTERS.map(({ key, value }) => [key, value]));

function legalMove(position, token) {
  const castle = token.toUpperCase().replaceAll("0", "O");
  if (/^O-O(?:-O)?[+#]?$/.test(castle)) return parseSan(position, castle);
  const coordinate = parseUci(token.toLowerCase());
  if (coordinate && position.isLegal(coordinate)) return coordinate;
  return parseSan(position, token) ?? parseSan(position, token[0].toUpperCase() + token.slice(1));
}

function readOpening(tokens, position, moves, budget) {
  if (!tokens) return moves;
  const compound = tokens.match(/^[a-z0-9=+#-]{2,}$/i);
  if (!compound || moves.length >= 24 || budget.remaining-- <= 0) return null;
  for (let end = Math.min(7, tokens.length); end >= 2; end--) {
    const token = tokens.slice(0, end);
    const move = legalMove(position, token);
    if (!move || !("from" in move)) continue;
    const next = position.clone();
    const uci = makeUci(normalizeMove(position, move));
    next.play(move);
    const parsed = readOpening(tokens.slice(end), next, [...moves, uci], budget);
    if (parsed) return parsed;
  }
  return null;
}

function readTokens(tokens) {
  const position = Atomic.default();
  const moves = [];
  const san = [];
  for (const token of tokens) {
    const move = legalMove(position, token);
    if (!move || !("from" in move)) return null;
    moves.push(makeUci(normalizeMove(position, move)));
    san.push(makeSan(position, move));
    position.play(move);
  }
  return { moves, fen: makeFen(position.toSetup()), san: san.join(" ") };
}

export function parseEloOpening(input) {
  const named = aliases.get(compact(input));
  const text = (named?.setup ?? input).replace(/\b\d+\.(?:\.\.)?/g, " ").trim();
  const tokens = text.split(/[\s,]+/).filter(Boolean);
  if (!tokens.length || tokens.length > 24 || text.length > 140) return null;
  const parsed = readTokens(tokens);
  if (parsed) return { ...parsed, name: named?.tag.label ?? parsed.san };
  if (tokens.length !== 1) return null;
  const joined = readOpening(text, Atomic.default(), [], { remaining: 256 });
  if (!joined) return null;
  const canonical = readTokens(joined);
  return { ...canonical, name: canonical.san };
}

export function openingMatches(game, opening) {
  const position = Atomic.default();
  for (const [index, expected] of opening.moves.entries()) {
    const move = game.moves[index] && parseUci(game.moves[index]);
    if (!move || !position.isLegal(move) || makeUci(normalizeMove(position, move)) !== expected) {
      return false;
    }
    position.play(move);
  }
  return true;
}

const month = (date) => new Date(date).toISOString().slice(0, 7);

export async function* openingGameBatches(
  { opening, mode, year, player, windows: requestedWindows },
  fetcher = fetch,
  now = Date.now(),
) {
  const speed = speedsByMode.get(mode);
  if (mode && speed === undefined) return;

  const speeds = speed === undefined ? "0,1,2" : String(speed);
  const recentYear = new Date(now).getUTCFullYear();
  const windows =
    requestedWindows ??
    (year
      ? [
          { startDate: `${year}-01`, endDate: `${year}-12` },
          { startDate: `${year}-01`, endDate: `${year}-06` },
        ]
      : [{}, { endDate: month(now - 15_552_000_000) }, { endDate: `${recentYear - 3}-12` }]);
  const playerQueries = player
    ? [...new Set([player.requested, player.canonical])]
        .filter((name) => /^[a-z0-9_-]{1,40}$/.test(name ?? ""))
        .flatMap((username) => ["white", "black"].map((color) => ({ username, color })))
    : [{}];

  const loadWindow = async (window) => {
    const result = await Promise.allSettled(
      playerQueries.map(async (query) => {
        const params = new URLSearchParams({ fen: opening.fen, speeds, ...window, ...query });
        const response = await fetcher(`${site}/api/opening-explorer?${params}`, {
          signal: AbortSignal.timeout(3_000),
        });
        if (!response.ok) return [];
        const { recentGames } = await response.json();
        return Array.isArray(recentGames) ? recentGames : [];
      }),
    );
    return result.flatMap((entry) =>
      entry.status === "fulfilled" ? entry.value.map(({ gameId }) => gameId) : [],
    );
  };
  const seen = new Set();
  const loaded = requestedWindows ? await Promise.all(windows.map(loadWindow)) : null;
  for (const [index, window] of windows.entries()) {
    const ids = (loaded?.[index] ?? (await loadWindow(window))).filter((id) => {
      if (!/^[a-z0-9]{8}$/i.test(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    if (ids.length) yield ids;
  }
}
