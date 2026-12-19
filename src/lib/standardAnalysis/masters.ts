import { z } from "zod";

import type { ExplorerApiResponse } from "../../utils/openingExplorer";

const counts = z.object({
  white: z.number().int().nonnegative(),
  draws: z.number().int().nonnegative(),
  black: z.number().int().nonnegative(),
});
const schema = counts.extend({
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
  fen: string,
  signal: AbortSignal,
): Promise<{ response: ExplorerApiResponse }> => {
  const url = new URL("https://explorer.lichess.ovh/masters");
  url.search = new URLSearchParams({ fen, moves: "20", topGames: "0" }).toString();
  const response = await fetch(url, { signal, credentials: "omit" });
  if (!response.ok) throw new Error("The Masters database is temporarily unavailable.");
  const parsed = schema.parse(await response.json());
  return {
    response: {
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
