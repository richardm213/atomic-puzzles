// @vitest-environment node

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, expect, it } from "vitest";

import { createConnectFourEngine } from "./connectFourEngine";

let solve: Awaited<ReturnType<typeof createConnectFourEngine>>;

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const wasm = await readFile(require.resolve("connect-four-ai-wasm/connect_four_ai_wasm_bg.wasm"));
  solve = await createConnectFourEngine(new Uint8Array(wasm));
});

it("returns the exact opening moves in board order for the current player", () => {
  expect(solve("")).toEqual([-2, -1, 0, 1, 0, -1, -2]);
  expect(solve("4")).toEqual([-4, -2, -2, -1, -2, -2, -4]);
});

it("distinguishes a full column from a drawn move", () => {
  expect(solve("111111")).toEqual([null, -2, 0, 1, -2, 0, -2]);
});
