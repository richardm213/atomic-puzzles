import { expect, it } from "vitest";

import guard from "../edge-functions/crawler-guard";

const visit = (path: string, agent: string) =>
  guard(new Request(`https://atomicpuzzles.org${path}`, { headers: { "User-Agent": agent } }));

it("stops high-volume crawlers before serving the app, assets or API", () => {
  for (const agent of [
    "ExaSearchBot/1.0",
    "Baiduspider-render/2.0",
    "Mozilla/5.0; ShapBot/0.1.0",
  ]) {
    expect(visit("/robots.txt", agent)).toBeUndefined();
    for (const path of ["/game/id", "/assets/app.js", "/api/archive-data"]) {
      const response = visit(path, agent);
      expect(response?.status).toBe(403);
      expect(response?.headers.get("Cache-Control")).toContain("no-store");
    }
  }
});

it("preserves ordinary search indexing and browser engine downloads", () => {
  const engine = "/engines/atomic-stockfish/atomic-ft5-0p8B.nnue-gzip";
  const searchBot = "Mozilla/5.0 (compatible; Googlebot/2.1)";
  expect(visit("/rankings", searchBot)).toBeUndefined();
  expect(visit(engine, searchBot)?.status).toBe(403);
  expect(visit(engine, "Mozilla/5.0 Firefox/153.0")).toBeUndefined();
});
