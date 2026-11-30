// @vitest-environment node

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { beforeAll, expect, it } from "vitest";

import {
  connectFourMoveDistribution,
  pickConnectFourMove,
} from "../../../shared/domain/connectFourOpponent";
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

it("shares exact-score ties at full strength and chooses only best legal moves", () => {
  const scores = solve("4");
  expect(pickConnectFourMove(scores, 10, "varied", () => 0.99)).toBe(3);
  expect(connectFourMoveDistribution([null, 8, 2, 8], 10, "focused")).toEqual([
    { file: 1, probability: 0.5 },
    { file: 3, probability: 0.5 },
  ]);
});

it("uses strength for the quality budget and style for score ranks within it", () => {
  // Near alternative, two mistakes, two distinct blunders, best scores tie.
  const scores = [10, 9, 4, 2, -2, -6, 10];
  const chance = (file: number, level: number, style: "focused" | "varied") =>
    connectFourMoveDistribution(scores, level, style).find((move) => move.file === file)
      ?.probability ?? 0;
  expect(chance(0, 1, "focused")).toBeCloseTo(0.075);
  expect(chance(6, 9, "focused")).toBeCloseTo(0.465);
  expect(chance(4, 1, "focused") + chance(5, 1, "focused")).toBeCloseTo(0.3);
  expect(chance(4, 8, "varied") + chance(5, 8, "varied")).toBe(0);
  expect(chance(2, 1, "focused")).toBeGreaterThan(chance(2, 1, "varied"));
  expect(connectFourMoveDistribution([null, 5], 1, "varied")).toEqual([
    { file: 1, probability: 1 },
  ]);
});
