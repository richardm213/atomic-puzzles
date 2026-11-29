// @vitest-environment node

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, expect, it } from "vitest";

import { createConnectFourEngine } from "./connectFourEngine";
import { formatConnectFourEvaluation } from "./connectFourEvaluation";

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

it("shows mate distance from Red's perspective regardless of whose turn it is", () => {
  const redToWin = "121212";
  const yellowToLose = "12121";
  const yellowToWin = "1212323";
  expect(formatConnectFourEvaluation(solve(redToWin)[0]!, redToWin.length)).toBe("#1");
  expect(formatConnectFourEvaluation(solve(yellowToLose)[1]!, yellowToLose.length)).toBe("#1");
  expect(formatConnectFourEvaluation(solve(yellowToWin)[1]!, yellowToWin.length)).toBe("-#1");
});
