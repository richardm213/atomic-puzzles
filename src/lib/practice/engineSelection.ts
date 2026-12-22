import { attacks } from "chessops/attacks";
import type { Position } from "chessops/chess";

import {
  canonicalAtomicMoveUci,
  createBoardPosition,
  moveFromUci,
} from "../../../shared/domain/chess/pgn";
import { classifyPracticeMove, type ReviewScore } from "../../../shared/domain/gameAnalysis";
import { type AtomicDbPosition, getAtomicDbMoveEvaluation } from "../../utils/atomicDb";
import { PRACTICE_PRESETS, type PracticeEngineSettings } from "./engineSettings";
import type { EngineCandidate } from "./fairyStockfish";

const values = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const material = (p: Position, color: "white" | "black") => {
  let total = 0;
  for (const square of p.board[color]) total += values[p.board.get(square)!.role];
  return total;
};
const pressure = (p: Position, color: "white" | "black"): number => {
  const king = p.board.kingOf(color === "white" ? "black" : "white");
  if (king === undefined) return 0;
  let total = 0;
  for (const square of p.board[color]) {
    const piece = p.board.get(square)!;
    for (const target of attacks(piece, square, p.board.occupied)) {
      // Attacks around the opposing king measure pressure in both variants.
      if (Math.max(Math.abs((target & 7) - (king & 7)), Math.abs((target >> 3) - (king >> 3))) <= 1)
        total++;
    }
  }
  return Math.min(1, total / 6);
};
const categories = ["best", "inaccuracy", "mistake", "blunder"] as const;
type EvaluatedMove = { score: ReviewScore; value: number; mate: number | null };
const scoreFor = (move: AtomicDbPosition["moves"][number], fen: string): EvaluatedMove | null => {
  const evaluation = getAtomicDbMoveEvaluation(move, fen);
  if (evaluation.type === "unknown") return null;
  const rootValue = evaluation.value * (fen.split(/\s+/)[1] === "b" ? -1 : 1);
  return evaluation.type === "mate"
    ? {
        score: { type: "mate", value: rootValue > 0 ? 1 : -1 },
        value: Math.sign(rootValue) * 100000 - rootValue,
        mate: rootValue,
      }
    : { score: { type: "cp", value: rootValue }, value: rootValue, mate: null };
};

const sameMateOutcome = (best: EvaluatedMove, candidate: EvaluatedMove): boolean =>
  best.mate !== null &&
  candidate.mate !== null &&
  Math.sign(best.mate) === Math.sign(candidate.mate);

const mateWeight = (
  best: number,
  candidate: number,
  rank: number,
  candidateCount: number,
  settings: PracticeEngineSettings,
): number => {
  const strength = (settings.strength - 1) / 11;
  const variety =
    ((1 + settings.advanced.variety) * PRACTICE_PRESETS[settings.preset].spread) / 1.25;
  // In a broad pool, numerous inferior moves should not collectively drown
  // out the best few. Small pools retain their relative-distance probabilities.
  const breadth = Math.max(0, Math.log2(candidateCount / 3));
  const rankBias = (1 + rank / 3) ** (-((0.25 + 0.4 * strength) * breadth) / variety);
  if (best > 0) {
    return rankBias * ((best + 1) / (candidate + 1)) ** ((1 + 2.5 * strength) / variety);
  }
  const longest = Math.abs(best);
  const distance = Math.abs(candidate);
  const resistance = ((distance + 5) / (longest + 5)) ** ((0.25 + 0.5 * strength) / variety);
  // Immediate forced losses are easier to avoid than a long theoretical mate.
  const shortMate =
    Math.min(1, distance / Math.max(1, Math.min(8, longest))) ** ((1 + strength) / variety);
  return rankBias * resistance * shortMate;
};

type PracticeCandidate = { uci: string } & EvaluatedMove;

const chooseEvaluatedPracticeMove = (
  root: Position,
  evaluated: PracticeCandidate[],
  lines: Record<string, string[]>,
  settings: PracticeEngineSettings,
  excluded: ReadonlySet<string>,
  random: () => number,
): string | null => {
  const us = root.turn;
  const them = us === "white" ? "black" : "white";
  const legalCandidates = evaluated.flatMap(({ uci, ...evaluation }) => {
    if (excluded.has(canonicalAtomicMoveUci(root, uci) ?? uci)) return [];
    const move = moveFromUci(root, uci);
    return move && root.isLegal(move) ? [{ candidate: { uci }, move, ...evaluation }] : [];
  });
  const candidates = legalCandidates.sort((left, right) => right.value - left.value);
  const best = candidates[0];
  if (!best) return null;
  const a = settings.advanced;
  const weakness = (12 - settings.strength) / 11;
  // Small evaluation differences in decisive positions matter less in practice.
  // Keep the review quality gate as well as a bounded centipawn window.
  const decisive = best.mate === null ? Math.min(1, Math.abs(best.value) / 1000) : 0;
  const goodMoveGap = 35 + 85 * weakness + 40 * decisive;
  const roll = random() * 100;
  const requested =
    roll < a.blunder
      ? 3
      : roll < a.blunder + a.mistake
        ? 2
        : roll < a.blunder + a.mistake + a.inaccuracy
          ? 1
          : 0;
  // If the requested error is unavailable, choose a BETTER category, never a worse one.
  let pool: typeof candidates = [];
  for (let category = requested; category >= 0 && !pool.length; category--) {
    const suitable = candidates.filter(
      (c) =>
        classifyPracticeMove(best.score, c.score) === categories[category] &&
        (category !== 0 || sameMateOutcome(best, c) || best.value - c.value <= goodMoveGap),
    );
    pool = suitable;
  }
  const poolBest = pool[0]!;
  const goodPool = classifyPracticeMove(best.score, poolBest.score) === "best";
  const temperature =
    (20 + 80 * a.variety) *
    PRACTICE_PRESETS[settings.preset].spread *
    (goodPool ? 1 + decisive : 2);
  const weighted = pool.map((c) => {
    const after = root.clone();
    after.play(c.move);
    const givesCheck = after.isCheck();
    // Include the principal reply when evaluating material gains.
    const reply = lines[c.candidate.uci]?.[1];
    if (reply) {
      const move = moveFromUci(after, reply);
      if (move && after.isLegal(move)) after.play(move);
    }
    const gain =
      material(after, us) - material(after, them) - (material(root, us) - material(root, them));
    // Follow the available principal line through four move pairs so material
    // threats count, while later recaptures offset temporary gains.
    const materialPosition = after.clone();
    for (const uci of lines[c.candidate.uci]?.slice(2, 8) ?? []) {
      const move = moveFromUci(materialPosition, uci);
      if (!move || !materialPosition.isLegal(move)) break;
      materialPosition.play(move);
    }
    const materialGain =
      material(materialPosition, us) -
      material(materialPosition, them) -
      (material(root, us) - material(root, them));
    const ownPressure = pressure(after, us);
    const safety = pressure(root, them) - pressure(after, them);
    const simplification = (root.board.occupied.size() - after.board.occupied.size()) / 4;
    const isCapture =
      root.board.occupied.has(c.move.to) || ("from" in c.move && root.epSquare === c.move.to);
    const counterplay =
      (ownPressure + Math.max(0, gain) / 6) * (pressure(root, them) + (best.value < 0 ? 0.5 : 0));
    const style =
      a.kingPressure * (ownPressure - pressure(root, us)) +
      0.5 * safety +
      a.material * Math.tanh(materialGain / 3) +
      a.simplification * Math.tanh(simplification) +
      a.counterplay * counterplay;
    // Quiet and Patient differ in activity: Quiet avoids immediate forcing moves; Patient keeps tension.
    const quiet = settings.preset === "quiet" && !isCapture && !givesCheck ? 0.4 : 0;
    const gap = Math.max(0, poolBest.value - c.value);
    const rank = pool.findIndex((other) => other.value === c.value);
    const styleWeight = Math.min(1, style * 2 + quiet);
    const weight = sameMateOutcome(best, c)
      ? mateWeight(best.mate!, c.mate!, rank, pool.length, settings) *
        Math.exp(Math.max(-20, styleWeight))
      : Math.exp(Math.max(-20, styleWeight - gap / temperature)) / (1 + rank * 0.4);
    return {
      uci: c.candidate.uci,
      value: c.value,
      weight,
    };
  });
  // Share each evaluation's total weight equally across its moves, including mates
  // of the same length. Style preferences still affect distinct evaluations.
  const groups = new Map<number, { total: number; count: number }>();
  for (const candidate of weighted) {
    const group = groups.get(candidate.value) ?? { total: 0, count: 0 };
    group.total += candidate.weight;
    group.count++;
    groups.set(candidate.value, group);
  }
  let choice = random() * weighted.reduce((sum, c) => sum + c.weight, 0);
  for (const c of weighted) {
    const group = groups.get(c.value)!;
    choice -= group.total / group.count;
    if (choice < 0) return c.uci;
  }
  return weighted.at(-1)?.uci ?? null;
};

export const choosePracticeEngineMove = (
  fen: string,
  position: AtomicDbPosition,
  lines: Record<string, string[]>,
  settings: PracticeEngineSettings,
  excluded: ReadonlySet<string> = new Set(),
  random = Math.random,
): string | null =>
  chooseEvaluatedPracticeMove(
    createBoardPosition(fen),
    position.moves.flatMap((move) => {
      const evaluation = scoreFor(move, fen);
      return evaluation ? [{ uci: move.uci, ...evaluation }] : [];
    }),
    lines,
    settings,
    excluded,
    random,
  );

export const chooseStandardPracticeMove = (
  fen: string,
  candidates: EngineCandidate[],
  settings: PracticeEngineSettings,
  excluded: ReadonlySet<string> = new Set(),
  random = Math.random,
): string | null =>
  chooseEvaluatedPracticeMove(
    createBoardPosition(fen, "chess"),
    candidates.map(({ move, scoreType, score }) => ({
      uci: move,
      score:
        scoreType === "mate"
          ? { type: "mate", value: score > 0 ? 1 : -1 }
          : { type: "cp", value: score },
      value: scoreType === "mate" ? Math.sign(score) * 100000 - score : score,
      mate: scoreType === "mate" ? score : null,
    })),
    Object.fromEntries(
      candidates.map(({ move, principalVariation }) => [move, principalVariation ?? [move]]),
    ),
    settings,
    excluded,
    random,
  );
