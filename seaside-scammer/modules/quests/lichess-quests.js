import { Readable } from "node:stream";
import { createInterface } from "node:readline";

import { archiveQuery } from "../../atomic-puzzles.js";

const idPattern = /^[A-Za-z0-9]{8}$/;
const gamePath = /^\/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:\/(?:white|black))?\/?$/;
const finishingStatuses = new Set([
  "mate", "resign", "stalemate", "timeout", "outoftime", "draw",
  "variantEnd", "insufficientMaterialClaim",
]);
const initialPosition = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";

export function questGameId(input) {
  const value = input.replace(/^<(.+)>$/, "$1");
  if (idPattern.test(value)) return value;
  const link = URL.parse(value.startsWith("lichess.org/") ? `https://${value}` : value);
  if (link?.origin === "https://lichess.org" && !link.username && !link.password) {
    return gamePath.exec(link.pathname)?.[1];
  }
}

let pending = Promise.resolve();
let retryAt = 0;

function lichess(path, { headers, timeout = 8_000, ...options } = {}, read = (res) => res.json()) {
  const result = pending.then(async () => {
    if (Date.now() < retryAt) throw new Error("Lichess is rate limiting quest checks.");
    const response = await fetch(`https://lichess.org${path}`, {
      ...options,
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(timeout),
      redirect: "error",
    });
    if (response.ok) return read(response);
    await response.body?.cancel();
    if (response.status === 404) return null;
    if (response.status === 429) retryAt = Date.now() + 60_000;
    throw new Error(`Lichess quest check failed (HTTP ${response.status}).`);
  });
  pending = result.catch(() => {});
  return result;
}

async function lookupArenaGame(game, player) {
  const id = game.arenaTour?.id;
  if (!idPattern.test(id ?? "")) return null;
  const params = new URLSearchParams({ player, moves: "false", opening: "false" });
  // The Arena export includes per-player Berserk flags. The ordinary game export does not.
  return lichess(`/api/tournament/${id}/games?${params}`, {
    headers: { Accept: "application/x-ndjson" },
    timeout: 20_000,
  }, async (response) => {
    const stream = Readable.fromWeb(response.body);
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        if (!line) continue;
        const found = JSON.parse(line);
        if (found.id === game.id) return found;
      }
      return null;
    } finally {
      lines.close();
      stream.destroy();
    }
  });
}

function speedFor(seconds) {
  if (seconds < 180) return "bullet";
  if (seconds < 480) return "blitz";
  if (seconds < 1500) return "rapid";
  return "classical";
}

async function checkBerserk(game, player, loadArenaGame) {
  if (!game.arenaTour && game.source !== "arena" && game.source !== "tournament") return;
  const { initial, increment } = game.clock ?? {};
  if (!Number.isInteger(initial) || !Number.isInteger(increment)) {
    return "Lichess didn’t provide the tournament clock.";
  }
  // Lichess drops the increment and also halves the base time unless it is below 40 increments.
  const berserkTime = initial < 40 * increment ? initial : initial / 2;
  if (speedFor(berserkTime) === game.speed) return;
  const arenaGame = await loadArenaGame(game, player);
  if (!arenaGame?.players?.white || !arenaGame.players.black) {
    return "Lichess didn’t provide enough Arena data to verify Berserk.";
  }
  if (arenaGame.players.white.berserk || arenaGame.players.black.berserk) {
    return `Berserk changed a player’s time control out of ${game.speed}.`;
  }
}

const accountId = (seat) => seat?.user?.id?.toLowerCase();
const humanAccount = (profile) => profile && !profile.disabled && !profile.tosViolation
  && profile.title !== "BOT";
const isLichessAlias = (row) => !["p", "c"].includes(row.count_games);

export async function loadQuestAccounts(username, load = archiveQuery) {
  const canonical = username.toLowerCase();
  const rows = await load({ resource: "aliases", username: canonical });
  const accounts = new Set([canonical]);
  for (const row of rows) {
    if (row.alias && row.username?.toLowerCase() === canonical && isLichessAlias(row)) {
      accounts.add(row.alias.toLowerCase());
    }
  }
  return accounts;
}

async function eligibleOpponent(opponent) {
  const profile = await lichess(`/api/user/${encodeURIComponent(opponent)}`);
  if (!humanAccount(profile)) return false;
  const aliases = await archiveQuery({ resource: "aliases", username: opponent });
  return !aliases.some((row) => row.alias?.toLowerCase() === opponent &&
    isLichessAlias(row) && (row.banned || row.bot));
}

export async function questGameProblem(
  quest, game, username,
  {
    accounts = new Set([username.toLowerCase()]),
    checkOpponent = eligibleOpponent,
    loadArena = lookupArenaGame,
  } = {},
) {
  if (game.variant !== "atomic" || game.source === "import" || game.import) {
    return "Submit a game played on Lichess in the Atomic variant.";
  }
  if (game.rated !== true) return "Only rated Lichess games qualify.";
  const moves = game.moves?.trim().split(/\s+/) ?? [];
  if (!finishingStatuses.has(game.status) || moves.length < 2) return "The game must be finished and played.";
  if (!Number.isFinite(game.createdAt) || game.createdAt < Date.parse(quest.startsAt)) {
    return "The game started before this quest opened.";
  }
  const { white, black } = game.players ?? {};
  const ownsWhite = accounts.has(accountId(white));
  const ownsBlack = accounts.has(accountId(black));
  if (ownsWhite && ownsBlack) return "The opponent must play on an account outside your aliases.";
  const side = ownsWhite ? "white" : ownsBlack ? "black" : null;
  if (!side) return `Play on your linked Lichess account, ${username}, or one of its archived Lichess aliases.`;
  const player = game.players[side];
  const opponent = side === "white" ? black : white;
  const opponentId = accountId(opponent);
  if (!opponentId || !Number.isInteger(opponent.rating)) return "The opponent needs a Lichess rating.";

  if (quest.kind === "rapid") {
    if (game.speed !== "rapid") return "Lichess must classify the game as Rapid.";
    if (!Number.isInteger(player.rating) || Math.abs(player.rating - opponent.rating) > 300) {
      return "The pregame ratings must be within 300 points.";
    }
    if (opponent.user.title === "BOT" || !(await checkOpponent(opponentId))) {
      return "Rapid opponents must be human players without a ban.";
    }
  } else {
    if (game.speed !== "blitz") return "lichess must classify the game as blitz.";
    if (side !== "black" || game.winner !== "black") return "You must win as Black.";
    if (!Number.isInteger(player.rating)) return "You need a pregame lichess rating.";
    const minimumRating = Math.min(player.rating - 200, 2200);
    if (opponent.rating < minimumRating) {
      return `The opponent’s pregame lichess rating must be at least ${minimumRating} for this game.`;
    }
    const startingPosition = game.initialFen?.split(/\s+/).slice(0, 4).join(" ");
    if ((startingPosition && startingPosition !== initialPosition) || moves[1] !== "d6") {
      return "Your first move must be 1...d6 from the normal starting position.";
    }
  }
  return checkBerserk(game, accountId(player), loadArena);
}

export async function loadQuestGames(gameIds) {
  const games = await lichess("/api/games/export/_ids?opening=false", {
    method: "POST",
    headers: { Accept: "application/x-ndjson", "Content-Type": "text/plain" },
    body: gameIds.join(","),
  }, async (response) => (await response.text()).trim().split("\n").filter(Boolean).map(JSON.parse));
  return new Map((games ?? []).map((game) => [game.id, game]));
}
