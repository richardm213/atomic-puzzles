import { CONNECT_FOUR_HEIGHT, connectFourPosition } from "../../shared/domain/connectFour";
import { defineFunction, type FunctionEvent } from "../platform/defineFunction";
import { HttpError } from "../platform/errors";
import { jsonResponse } from "../platform/response";

const solve = async ({ queryStringParameters }: FunctionEvent) => {
  const sequence = queryStringParameters?.position;
  const position = sequence === undefined ? null : connectFourPosition(sequence);
  if (sequence === undefined || !position || position.outcome) {
    throw new HttpError(400, "Choose a playable Connect Four position.");
  }

  // Pascal Pons's solver uses its opening book and returns exact scores for the side to move.
  const source = new URL("https://connect4.gamesolver.org/solve");
  source.searchParams.set("pos", sequence);
  const unavailable = () => new HttpError(503, "Solver unavailable.");
  const data: unknown = await fetch(source, { signal: AbortSignal.timeout(6_000) })
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null);
  if (!data || typeof data !== "object" || !("pos" in data) || !("score" in data)) {
    throw unavailable();
  }

  const { pos, score } = data;
  if (pos !== sequence || !Array.isArray(score) || score.length !== position.columns.length) {
    throw unavailable();
  }
  const scores = position.columns.map((column, file) => {
    if (column.length === CONNECT_FOUR_HEIGHT) return null;
    const value: unknown = score[file];
    if (typeof value !== "number" || !Number.isInteger(value) || Math.abs(value) > 21) {
      throw unavailable();
    }
    return value;
  });

  return jsonResponse(
    200,
    { scores },
    {
      "Cache-Control": "public, max-age=86400",
      "Netlify-CDN-Cache-Control":
        "public, durable, s-maxage=2592000, stale-while-revalidate=86400",
      "Netlify-Vary": "query=position",
    },
  );
};

export const handler = defineFunction(solve, {
  methods: ["GET"],
  fallbackMessage: "Solver unavailable.",
});

export const config = {
  path: "/api/connect4-solve",
  rateLimit: { windowLimit: 90, windowSize: 60, aggregateBy: ["ip", "domain"] },
} as const;
