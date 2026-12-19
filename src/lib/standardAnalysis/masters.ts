import { z } from "zod";

import type { ExplorerApiResponse } from "../../utils/openingExplorer";
import { parseSolutionUciLines } from "../chess/pgn";

const counts = z.object({
  white: z.number().int().nonnegative(),
  draws: z.number().int().nonnegative(),
  black: z.number().int().nonnegative(),
});
const schema = counts.extend({
  opening: z.object({ eco: z.string(), name: z.string() }).nullish(),
  moves: z.array(
    counts.extend({
      uci: z.string().regex(/^[a-h][1-8][a-h][1-8][nbrq]?$/),
    }),
  ),
});
const totals = (row: z.infer<typeof counts>) => ({
  games: row.white + row.draws + row.black,
  whiteWins: row.white,
  draws: row.draws,
  blackWins: row.black,
});

export const fetchMastersExplorer = async (
  rootFen: string,
  moveText: string,
  signal: AbortSignal,
): Promise<{ response: ExplorerApiResponse }> => {
  const url = new URL("https://explorer.lichess.ovh/masters");
  const played =
    parseSolutionUciLines(rootFen, moveText, "chess")[0]?.map((move) => move.uci) ?? [];
  url.search = new URLSearchParams({
    fen: rootFen,
    play: played.join(","),
    moves: "20",
    topGames: "0",
  }).toString();
  const response = await fetch(url, { signal, credentials: "omit" });
  if (!response.ok) throw new Error("The Masters database is temporarily unavailable.");
  const parsed = schema.parse(await response.json());
  return {
    response: {
      opening: parsed.opening ?? null,
      summary: totals(parsed),
      moves: parsed.moves.map((move) => ({
        uci: move.uci,
        ...totals(move),
        avgOpponentRating: null,
      })),
      recentGames: [],
    },
  };
};
