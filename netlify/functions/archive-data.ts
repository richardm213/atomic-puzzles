import { isMatchListRequest } from "../../shared/domain/archiveAccess";
import { nextUtcDay } from "../../shared/domain/playerOfDay";
import { ArchiveRequestError, queryArchiveResource } from "../archive/queries";
import { readSiteSession } from "../lib/siteSession";
import { defineFunction, type FunctionEvent } from "../platform/defineFunction";
import { HttpError } from "../platform/errors";
import { jsonResponse } from "../platform/response";

const archiveDataRoute = async (event: FunctionEvent) => {
  const params = new URLSearchParams();
  Object.entries(event.queryStringParameters ?? {}).forEach(([key, value]) => {
    if (value !== undefined) params.append(key, value);
  });
  try {
    const matchList = isMatchListRequest(params);
    if (matchList && !readSiteSession(event.headers)) {
      throw new HttpError(401, "Log in to view match history.");
    }
    const timestamp = Date.now();
    const data = await queryArchiveResource(params, timestamp);
    if (matchList) {
      return jsonResponse(200, data, {
        "Cache-Control": "private, max-age=60, stale-while-revalidate=300",
        "Netlify-CDN-Cache-Control": "no-store",
        Vary: "Cookie",
      });
    }
    if (params.get("resource")?.trim() === "player_of_day") {
      const maxAge = Math.max(
        0,
        Math.min(3600, Math.floor((nextUtcDay(timestamp) - Date.now()) / 1000)),
      );
      return jsonResponse(200, data, {
        "Cache-Control": `public, max-age=${maxAge}, must-revalidate`,
        "Netlify-CDN-Cache-Control": `public, durable, s-maxage=${maxAge}, must-revalidate`,
      });
    }
    return jsonResponse(200, data, {
      "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
      // Share public archive responses across Netlify regions so an edge miss
      // does not automatically become another Turso query.
      "Netlify-CDN-Cache-Control": "public, durable, s-maxage=60, stale-while-revalidate=300",
    });
  } catch (error) {
    if (error instanceof ArchiveRequestError) {
      throw new HttpError(400, error.message, {}, "invalid_archive_query");
    }
    throw error;
  }
};

export const handler = defineFunction(archiveDataRoute, {
  methods: ["GET"],
  fallbackMessage: "Archive query failed",
  rateLimit: {
    buckets: [
      { capacity: 120, refillPerSecond: 8 },
      { capacity: 1_200, refillPerSecond: 2 },
    ],
    cost: (event) => {
      const params = event.queryStringParameters ?? {};
      const resource = params.resource;
      if (resource === "matches") return params.includeTotal === "false" ? 1 : 4;
      if (resource === "aliases") return params.username || params.query ? 1 : 5;
      if (resource === "player_directory") return 5;
      if (resource === "leaderboard") return params.month || params.username ? 1 : 4;
      return 1;
    },
    message: "Too many archive requests. Please wait and try again.",
  },
});

export const config = {
  path: "/api/archive-data",
  rateLimit: {
    windowLimit: 300,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
  },
} as const;
