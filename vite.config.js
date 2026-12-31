import { Buffer } from "node:buffer";
import { URLSearchParams } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

import { homeSeoPlugin } from "./scripts/home-seo-plugin.js";
import { localNnuePlugin } from "./scripts/local-nnue-plugin.js";
import { isMatchListRequest } from "./shared/domain/archiveAccess.ts";
import { fetchXiangqiCloud, XIANGQI_CLOUD_PATH } from "./shared/xiangqiCloud.ts";

const MAX_LOCAL_FUNCTION_BODY_BYTES = 1_000_000;

const readRequestBody = async (req) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_LOCAL_FUNCTION_BODY_BYTES) throw new Error("Request body is too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
};

const requestHeaders = (headers) =>
  Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      Array.isArray(value) ? value.join(", ") : value,
    ]),
  );

const DEFAULT_LOCAL_ARCHIVE_ORIGIN = "https://atomicpuzzles.org";
const DEFAULT_LOCAL_OPENING_EXPLORER_ORIGIN = "https://atomicpuzzles.org";

const fetchArchiveResponse = (archiveOrigin, search, options) => {
  // Proxy the function's stable Netlify URL directly. The public /api route can
  // be shadowed by the SPA fallback on an older deploy, which returns index.html
  // with a 200 and makes valid archive requests look like malformed JSON.
  const upstreamUrl = new URL("/.netlify/functions/archive-data", archiveOrigin);
  upstreamUrl.search = search;
  return fetch(upstreamUrl, options);
};

const proxyArchiveRequest = async (req, res, archiveOrigin) => {
  const requestUrl = new URL(req.url ?? "/", "http://localhost");
  const response = await fetchArchiveResponse(archiveOrigin, requestUrl.search, {
    method: req.method,
    headers: { Accept: req.headers.accept ?? "application/json" },
  });

  res.statusCode = response.status;
  for (const name of ["content-type", "cache-control"]) {
    const value = response.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  res.end(Buffer.from(await response.arrayBuffer()));
};

const proxyOpeningExplorerRequest = async (req, res, origin, route) => {
  const requestUrl = new URL(req.url ?? "/", "http://localhost");
  const suffix = requestUrl.pathname === "/" ? "" : requestUrl.pathname;
  const upstreamUrl = new URL(`${route}${suffix}`, origin);
  upstreamUrl.search = requestUrl.search;
  const forwardedHeaders = Object.fromEntries(
    ["accept", "x-explorer-intent", "x-explorer-session", "x-explorer-sequence"].flatMap((name) => {
      const value = req.headers[name];
      return value ? [[name, Array.isArray(value) ? value.join(", ") : value]] : [];
    }),
  );
  const response = await fetch(upstreamUrl, {
    method: req.method,
    headers: forwardedHeaders,
  });

  res.statusCode = response.status;
  for (const name of ["content-type", "cache-control", "server-timing", "retry-after"]) {
    const value = response.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  res.end(Buffer.from(await response.arrayBuffer()));
};

const remoteOpeningExplorerPlugin = (origin) => {
  const configure = (server) => {
    for (const route of ["/api/opening-players", "/api/opening-explorer"]) {
      server.middlewares.use(route, async (req, res) => {
        try {
          await proxyOpeningExplorerRequest(req, res, origin, route);
        } catch (error) {
          res.statusCode = 502;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(
            JSON.stringify({
              error:
                error instanceof Error ? error.message : "Remote opening explorer request failed.",
            }),
          );
        }
      });
    }
  };

  return {
    name: "atomic-remote-opening-explorer-api",
    enforce: "pre",
    configureServer(server) {
      console.log(`[opening-explorer] Remote API proxy mounted from ${origin}`);
      configure(server);
    },
    configurePreviewServer: configure,
  };
};

const localPuzzleFunctionsPlugin = ({ archiveOrigin, useLocalArchive }) => {
  // Use the same archive for the game page and the server-side puzzle lookup in dev.
  const fetchPuzzleGame = async (gameId) => {
    const search = new URLSearchParams({ resource: "game", gameId });
    const response = await fetchArchiveResponse(archiveOrigin, search.toString(), {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`Game archive lookup returned HTTP ${response.status}.`);
    return response.json();
  };
  const puzzleHandlers = new WeakMap();
  const functions = new Map([
    ["/api/auth/session", "/netlify/functions/auth-session.ts"],
    ["/api/puzzles/submit", "/netlify/functions/puzzle-submit.ts"],
    ["/api/puzzles/review", "/netlify/functions/puzzle-review.ts"],
    ["/api/puzzles/admin", "/netlify/functions/puzzle-admin.ts"],
    ["/api/puzzles/issues", "/netlify/functions/puzzle-issues.ts"],
    ["/api/puzzles/tags", "/netlify/functions/puzzle-tags.ts"],
    ["/api/puzzles/rating", "/netlify/functions/puzzle-rating.ts"],
    ["/api/puzzles/explanation", "/netlify/functions/puzzle-explanation.ts"],
    ["/api/puzzles/community", "/netlify/functions/puzzle-community.ts"],
    ["/api/puzzles/progress", "/netlify/functions/puzzle-progress.ts"],
    ["/api/puzzles/play", "/netlify/functions/puzzle-play.ts"],
    ["/api/puzzle-sets", "/netlify/functions/puzzle-sets.ts"],
    ["/api/notifications", "/netlify/functions/notifications.ts"],
    ["/api/tournament-raffle", "/netlify/functions/tournament-raffle.ts"],
    ["/api/referrals", "/netlify/functions/referrals.ts"],
    ["/api/coins", "/netlify/functions/coins.ts"],
    ["/api/discord-coins", "/netlify/functions/discord-coins.ts"],
    ["/api/openings", "/netlify/functions/openings.ts"],
    ["/api/standard-explorer", "/netlify/functions/standard-explorer.ts"],
    ["/api/betting", "/netlify/functions/betting.ts"],
    ["/api/markets/admin", "/netlify/functions/market-admin.ts"],
    ["/api/badges", "/netlify/functions/badges.ts"],
    ["/api/public-data", "/netlify/functions/public-data.ts"],
    ["/api/atomicdb-analysis", "/netlify/functions/atomicdb-analysis.ts"],
    ["/api/atomicdb-request", "/netlify/functions/atomicdb-request.ts"],
    ["/api/endgame-practice", "/netlify/functions/endgame-practice.ts"],
    ["/api/game-analysis", "/netlify/functions/game-analysis.ts"],
    ["/api/archive-data", "/netlify/functions/archive-data.ts"],
    ["/api/player-social", "/netlify/functions/player-social.ts"],
  ]);

  return {
    name: "atomic-local-puzzle-functions",
    enforce: "pre",
    configureServer(server) {
      for (const [route, modulePath] of functions) {
        server.middlewares.use(route, async (req, res) => {
          try {
            const requestUrl = new URL(req.url ?? "/", "http://localhost");
            // Local session cookies must stay on localhost. Check them in the local handler.
            if (
              route === "/api/archive-data" &&
              !useLocalArchive &&
              !isMatchListRequest(requestUrl.searchParams)
            ) {
              await proxyArchiveRequest(req, res, archiveOrigin);
              return;
            }
            const module = await server.ssrLoadModule(modulePath);
            let handler = module.handler;
            if (route === "/api/puzzles/submit" && !useLocalArchive) {
              // Retain rate-limiter state until the function module is reloaded.
              const factory = module.createPuzzleSubmissionHandler;
              handler = puzzleHandlers.get(factory);
              if (!handler) {
                handler = factory(fetchPuzzleGame);
                puzzleHandlers.set(factory, handler);
              }
            }
            const response = await handler({
              httpMethod: req.method,
              headers: requestHeaders(req.headers),
              body: await readRequestBody(req),
              queryStringParameters: Object.fromEntries(requestUrl.searchParams),
            });
            res.statusCode = response.statusCode;
            for (const [name, value] of Object.entries(response.headers ?? {})) {
              res.setHeader(name, value);
            }
            res.end(response.body ?? "");
          } catch (error) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.setHeader("Cache-Control", "no-store");
            res.end(
              JSON.stringify({
                error: error instanceof Error ? error.message : "Local puzzle function failed.",
              }),
            );
          }
        });
      }
    },
  };
};

const xiangqiCloudPlugin = () => {
  const configure = (server) => {
    server.middlewares.use(XIANGQI_CLOUD_PATH, async (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const response = await fetchXiangqiCloud(
        url.searchParams.get("fen"),
        url.searchParams.get("action") ?? undefined,
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
    });
  };
  return { name: "xiangqi-cloud", configureServer: configure, configurePreviewServer: configure };
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const setRuntimeEnv = (name, ...candidates) => {
    if (process.env[name]?.trim()) return;
    const value = candidates.find((candidate) => candidate?.trim())?.trim();
    if (value) process.env[name] = value;
  };
  setRuntimeEnv("SUPABASE_URL", env.SUPABASE_URL, env.VITE_SUPABASE_URL);
  setRuntimeEnv("SUPABASE_SERVICE_ROLE_KEY", env.SUPABASE_SERVICE_ROLE_KEY);
  setRuntimeEnv("SITE_SESSION_SECRET", env.SITE_SESSION_SECRET);
  setRuntimeEnv("DISCORD_COIN_SYNC_TOKEN", env.DISCORD_COIN_SYNC_TOKEN);
  setRuntimeEnv("SITE_SESSION_PREVIOUS_SECRETS", env.SITE_SESSION_PREVIOUS_SECRETS);
  setRuntimeEnv("TURSO_DATABASE_URL", env.TURSO_DATABASE_URL);
  setRuntimeEnv("TURSO_AUTH_TOKEN", env.TURSO_AUTH_TOKEN);
  setRuntimeEnv("TURSO_STANDARD_FILTERED_DATABASE_URL", env.TURSO_STANDARD_FILTERED_DATABASE_URL);
  setRuntimeEnv("TURSO_STANDARD_FILTERED_AUTH_TOKEN", env.TURSO_STANDARD_FILTERED_AUTH_TOKEN);
  setRuntimeEnv("TURSO_STANDARD_FILTERED_SHARDS", env.TURSO_STANDARD_FILTERED_SHARDS);
  setRuntimeEnv("TURSO_STANDARD_PROFILES_DATABASE_URL", env.TURSO_STANDARD_PROFILES_DATABASE_URL);
  setRuntimeEnv("TURSO_STANDARD_PROFILES_AUTH_TOKEN", env.TURSO_STANDARD_PROFILES_AUTH_TOKEN);
  setRuntimeEnv("TURSO_MATCHES_DATABASE_URL", env.TURSO_MATCHES_DATABASE_URL);
  setRuntimeEnv("TURSO_MATCHES_AUTH_TOKEN", env.TURSO_MATCHES_AUTH_TOKEN);
  const useLocalArchive = env.LOCAL_ARCHIVE_DATA_SOURCE?.trim().toLowerCase() === "turso";
  const archiveOrigin = env.LOCAL_ARCHIVE_ORIGIN?.trim() || DEFAULT_LOCAL_ARCHIVE_ORIGIN;
  const openingExplorerOrigin =
    env.LOCAL_OPENING_EXPLORER_ORIGIN?.trim() || DEFAULT_LOCAL_OPENING_EXPLORER_ORIGIN;

  return {
    server: {
      headers: {
        "Cross-Origin-Opener-Policy": "same-origin",
        // credentialless is not supported by Safari; the threaded engine needs isolation there too.
        "Cross-Origin-Embedder-Policy": "require-corp",
      },
    },
    preview: {
      headers: {
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      },
    },
    base: "/",
    css: { preprocessorOptions: { scss: { api: "modern-compiler" } } },
    build: {
      assetsInlineLimit: 0,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes("node_modules")) return undefined;
            if (id.includes("react")) return "vendor-react";
            if (id.includes("@tanstack")) return "vendor-router";
            if (id.includes("chessops") || id.includes("chessground")) return "vendor-chess";
            if (id.includes("fortawesome")) return "vendor-icons";
            if (id.includes("supabase")) return "vendor-data";
            return undefined;
          },
        },
      },
    },
    plugins: [
      react(),
      homeSeoPlugin(),
      xiangqiCloudPlugin(),
      localNnuePlugin(),
      localPuzzleFunctionsPlugin({ archiveOrigin, useLocalArchive }),
      remoteOpeningExplorerPlugin(openingExplorerOrigin),
    ],
  };
});
