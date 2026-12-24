import { INITIAL_FEN } from "chessops/fen";
import { makeSan } from "chessops/san";
import { z } from "zod";

import { createAtomicPosition, parseAtomicMove } from "../../../../shared/domain/chess/pgn";
import { matchPuzzleGameHistory } from "../../../../shared/domain/puzzles/gameHistory";
import { resolveCanonicalArchiveUsername } from "../../../archive/aliases";
import { HttpError } from "../../../platform/errors";

const gameExportSchema = z.object({
  id: z.string(),
  variant: z.string(),
  status: z.string(),
  initialFen: z.string().optional(),
  moves: z.string(),
  createdAt: z.number().finite(),
  players: z.object({
    white: z.object({ user: z.object({ id: z.string() }).optional() }),
    black: z.object({ user: z.object({ id: z.string() }).optional() }),
  }),
});

export const lichessGameId = (value: string): string => {
  let url: URL;
  try {
    url = new URL(/^lichess\.org\//i.test(value) ? `https://${value}` : value);
  } catch {
    throw new HttpError(400, "Enter a valid Lichess game URL.");
  }
  const match = /^\/([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:\/(?:white|black))?\/?$/.exec(
    url.pathname,
  );
  if (
    url.protocol !== "https:" ||
    url.host !== "lichess.org" ||
    url.username ||
    url.password ||
    !match?.[1]
  ) {
    throw new HttpError(400, "Enter a valid Lichess game URL.");
  }
  return match[1];
};

const canonicalPlayer = async (name?: string): Promise<string> => {
  if (!name) return "";
  const fallback = name.toLowerCase();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      resolveCanonicalArchiveUsername(name, true),
      new Promise<string>((resolve) => {
        timeout = setTimeout(() => resolve(fallback), 2_000);
      }),
    ]);
  } catch {
    // A recently played game can be imported even if the archive is unavailable.
    return fallback;
  } finally {
    clearTimeout(timeout);
  }
};

export const loadLichessPuzzleGame = async (url: string, fen: string) => {
  const gameId = lichessGameId(url.trim());
  let response: Response;
  try {
    response = await fetch(
      `https://lichess.org/game/export/${gameId}?clocks=false&evals=false&opening=false`,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
        redirect: "error",
      },
    );
  } catch {
    throw new HttpError(503, "Lichess did not respond. Try again in a moment.");
  }
  if (response.status === 404) throw new HttpError(400, "Lichess game not found.");
  if (!response.ok)
    throw new HttpError(503, "Unable to load the Lichess game. Try again in a moment.");
  const parsed = gameExportSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success || parsed.data.id !== gameId)
    throw new HttpError(502, "Lichess returned incomplete game data.");
  const game = parsed.data;
  if (game.variant !== "atomic") throw new HttpError(400, "The linked game must be atomic chess.");
  if (
    ![
      "mate",
      "resign",
      "stalemate",
      "timeout",
      "draw",
      "outoftime",
      "cheat",
      "noStart",
      "unknownFinish",
      "variantEnd",
    ].includes(game.status)
  )
    throw new HttpError(400, "Link a completed atomic game.");

  const initialFen = game.initialFen || INITIAL_FEN;
  const moves = game.moves.trim().split(/\s+/).filter(Boolean);
  if (!moves.length || moves.length > 1000)
    throw new HttpError(400, "The linked game has no supported move history.");
  const gameMoves: string[] = [];
  try {
    const position = createAtomicPosition(initialFen);
    for (const token of moves) {
      const move = parseAtomicMove(position, token);
      if (!move) throw new Error("Invalid game move");
      gameMoves.push(makeSan(position, move));
      position.play(move);
    }
  } catch {
    throw new HttpError(502, "Lichess returned an invalid atomic move history.");
  }
  const history = matchPuzzleGameHistory(fen, gameMoves, initialFen);
  if (!history) {
    throw new HttpError(
      400,
      "The puzzle starting position does not match a unique position in the linked game. Check the FEN and game URL.",
    );
  }
  const [whitePlayer, blackPlayer] = await Promise.all([
    canonicalPlayer(game.players.white.user?.id),
    canonicalPlayer(game.players.black.user?.id),
  ]);
  const date = new Date(game.createdAt);
  return {
    gameId,
    gameMoves,
    gameInitialFen: initialFen,
    positionFen: history.fen,
    positionMoves: history.moves,
    whitePlayer,
    blackPlayer,
    eventDate: Number.isFinite(date.valueOf()) ? date.toISOString().slice(0, 10) : "",
  };
};
