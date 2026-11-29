import { afterEach, expect, it, vi } from "vitest";

import { handler } from "../functions/connect4-solve";

const solve = (position: string) => handler({ queryStringParameters: { position } });

afterEach(() => vi.unstubAllGlobals());

it("returns exact scores in column order and masks a full column", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ pos: "111111", score: [100, -2, 0, 1, -2, 0, -2] }));
  vi.stubGlobal("fetch", fetch);

  const response = await solve("111111");
  expect(response.statusCode).toBe(200);
  expect(JSON.parse(response.body)).toEqual({ scores: [null, -2, 0, 1, -2, 0, -2] });
  expect(response.headers["Netlify-Vary"]).toBe("query=position");
  expect(String(fetch.mock.calls[0]?.[0])).toBe("https://connect4.gamesolver.org/solve?pos=111111");
});

it("rejects a won position before contacting the solver", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect((await solve("1212121")).statusCode).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
});

it("never caches scores returned for another position", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ pos: "4", score: [-4, -2, -2, -1, -2, -2, -4] })),
  );
  const response = await solve("");
  expect(response.statusCode).toBe(503);
  expect(response.headers["Cache-Control"]).toBe("no-store");
});
