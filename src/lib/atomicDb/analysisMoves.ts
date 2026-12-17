import {
  atomicCastleFromKingDestination,
  canonicalAtomicCapturePromotionUci,
  canonicalAtomicMoveUci,
  createAtomicPosition,
  moveFromUci,
} from "../../../shared/domain/chess/pgn";
import {
  type AtomicDbEvaluation,
  type AtomicDbPosition,
  getAtomicDbMoveEvaluation,
  getAtomicDbPositionEvaluation,
  rankAtomicDbMoves,
} from "../../utils/atomicDb";
import { analyzeFairyStockfishPosition, type EngineCandidate } from "../practice/fairyStockfish";
import { DEFAULT_LOCAL_ANALYSIS_ENGINE } from "../practice/localAnalysisEngine";

export type AnalysisLines = Record<string, string[]>;
type PositionAnalysis = { position: AtomicDbPosition; lines: AnalysisLines };

const MATE_SEARCH_THRESHOLD_CP = 4_000;

const needsMateSearch = (evaluation: AtomicDbEvaluation): boolean =>
  evaluation.type === "mate"
    ? Math.abs(evaluation.value) > 1
    : evaluation.type === "centipawns" && Math.abs(evaluation.value) >= MATE_SEARCH_THRESHOLD_CP;

const engineMove = (candidate: EngineCandidate): AtomicDbPosition["moves"][number] => ({
  uci: candidate.move,
  origin: "engine",
  outcome: "UNKNOWN",
  closure: null,
  score: candidate.scoreType === "cp" ? candidate.score : null,
  point: null,
  mate: candidate.scoreType === "mate" ? candidate.score : null,
  nodeBackedPlies: null,
  searchDepth: candidate.depth ?? null,
});

const enginePosition = (fen: string, candidates: EngineCandidate[]): AtomicDbPosition => {
  const moves = rankAtomicDbMoves(fen, candidates.map(engineMove));
  const best = moves[0];
  return {
    key: null,
    outcome: "UNKNOWN",
    closure: null,
    score: best?.score ?? null,
    point: null,
    bestMove: best?.uci ?? null,
    moves,
  };
};

export const analyzedAtomicDbMoves = (fen: string, position: AtomicDbPosition) =>
  position.moves.filter((move) => getAtomicDbMoveEvaluation(move, fen).type !== "unknown");

const positionForAnalysis = (fen: string) => {
  try {
    return createAtomicPosition(fen);
  } catch {
    return null;
  }
};

export const verifyAtomicDbMates = async (
  fen: string,
  analysis: PositionAnalysis,
  signal: AbortSignal,
  lineCount: number,
): Promise<PositionAnalysis> => {
  const { position, lines } = analysis;
  const positionEvaluation = getAtomicDbPositionEvaluation(position, fen);
  const verifyPosition = needsMateSearch(positionEvaluation);
  const mateSearchMoves = analyzedAtomicDbMoves(fen, position)
    .slice(0, lineCount)
    .filter((move) => needsMateSearch(getAtomicDbMoveEvaluation(move, fen)));
  if (!verifyPosition && !mateSearchMoves.length) return analysis;

  const board = positionForAnalysis(fen);
  if (!board || board.isEnd() || signal.aborted) return analysis;
  const root = (uci: string) => canonicalAtomicMoveUci(board, uci);
  const perspective = board.turn === "white" ? 1 : -1;
  const improves = (current: AtomicDbEvaluation, local: EngineCandidate) => {
    if (current.type !== "mate") return true;
    const currentMate = current.value * perspective;
    return (
      Math.sign(local.score) === Math.sign(currentMate) &&
      Math.abs(local.score) < Math.abs(currentMate)
    );
  };
  const isMate = (candidate: EngineCandidate): boolean =>
    candidate.scoreType === "mate" &&
    Number.isSafeInteger(candidate.score) &&
    candidate.score !== 0;
  const search = (count: number, searchMoves?: string[]) =>
    analyzeFairyStockfishPosition(
      fen,
      count,
      signal,
      undefined,
      "atomic-stockfish",
      searchMoves ? { searchMoves, candidateLimit: count } : undefined,
    ).catch(() => []);

  // A position score needs an unrestricted search. A candidate score needs that exact root.
  const best = verifyPosition ? (await search(1)).find(isMate) : undefined;
  const bestKey = best ? root(best.move) : null;
  const promoted =
    best && bestKey && improves(positionEvaluation, best)
      ? { key: bestKey, candidate: best }
      : null;
  const movesToCheck = promoted && lineCount === 1 ? [] : mateSearchMoves;
  const roots = new Set(
    movesToCheck.flatMap(({ uci }) => {
      const key = root(uci);
      return key && key !== bestKey ? [key] : [];
    }),
  );
  if (signal.aborted) return analysis;
  const candidates = roots.size ? await search(roots.size, [...roots]) : [];
  const mates = new Map<string, EngineCandidate>();
  for (const candidate of candidates) {
    const key = root(candidate.move);
    if (key && roots.has(key) && isMate(candidate)) mates.set(key, candidate);
  }
  if (best && bestKey) mates.set(bestKey, best);
  if (signal.aborted || !mates.size) return analysis;

  let mateLines = lines;
  const withMate = (uci: string, candidate: EngineCandidate) => {
    if (mateLines === lines) mateLines = { ...lines };
    mateLines[uci] = [uci, ...(candidate.principalVariation?.slice(1) ?? [])];
    return { ...engineMove(candidate), uci };
  };
  const moves = position.moves.map((move) => {
    const key = root(move.uci);
    const mate = key ? mates.get(key) : undefined;
    return mate && (key === promoted?.key || improves(getAtomicDbMoveEvaluation(move, fen), mate))
      ? withMate(move.uci, mate)
      : move;
  });
  let bestMove = position.bestMove;
  if (promoted) {
    const existing = moves.find(({ uci }) => root(uci) === promoted.key);
    if (!existing) moves.push(withMate(promoted.key, promoted.candidate));
    bestMove = existing?.uci ?? promoted.key;
  }
  if (mateLines === lines) return analysis;
  return {
    position: {
      ...position,
      bestMove,
      moves: rankAtomicDbMoves(fen, moves),
      mate:
        promoted?.candidate.score ??
        (positionEvaluation.type === "mate" ? positionEvaluation.value * perspective : null),
    },
    lines: mateLines,
  };
};

export const createAnalysisMoveComposer = (
  fen: string,
  lineCount: number,
  plyCount: number,
  allDatabaseMoves = false,
) => {
  const board = positionForAnalysis(fen);
  const rootMoveKey = (uci: string) => (board && canonicalAtomicMoveUci(board, uci)) ?? uci;
  const withMoves = (
    position: AtomicDbPosition,
    moves: AtomicDbPosition["moves"],
  ): AtomicDbPosition => {
    const bestKey = position.bestMove ? rootMoveKey(position.bestMove) : null;
    const bestMove = bestKey && moves.find((move) => rootMoveKey(move.uci) === bestKey)?.uci;
    return { ...position, moves, bestMove: bestMove || position.bestMove };
  };
  const linesForMoves = (
    moves: AtomicDbPosition["moves"],
    ...sources: Record<string, string[]>[]
  ): Record<string, string[]> => {
    const byMove = new Map<string, string[]>();
    for (const source of sources) {
      for (const [uci, line] of Object.entries(source)) {
        const key = rootMoveKey(uci);
        const previous = byMove.get(key);
        if (!previous || Math.min(line.length, plyCount) > previous.length) {
          byMove.set(key, line.slice(0, plyCount));
        }
      }
    }
    return Object.fromEntries(
      (allDatabaseMoves ? moves : moves.slice(0, lineCount)).map(({ uci }) => [
        uci,
        [uci, ...(byMove.get(rootMoveKey(uci))?.slice(1) ?? [])],
      ]),
    );
  };
  const engineCandidatesByMove = (candidates: EngineCandidate[]): Map<string, EngineCandidate> => {
    const moves = new Map<string, EngineCandidate>();
    for (const candidate of candidates) {
      const uci =
        (board && canonicalAtomicCapturePromotionUci(board, candidate.move)) ?? candidate.move;
      const key = rootMoveKey(uci);
      if (!moves.has(key))
        moves.set(key, uci === candidate.move ? candidate : { ...candidate, move: uci });
    }
    return moves;
  };
  const engineLinesFor = (candidates: EngineCandidate[]): Record<string, string[]> =>
    Object.fromEntries(
      candidates.map((candidate) => [
        candidate.move,
        candidate.principalVariation ?? [candidate.move],
      ]),
    );

  const withEngineFollowUps = async (
    analysis: PositionAnalysis,
    signal: AbortSignal,
    onProgress: (next: PositionAnalysis) => void,
  ): Promise<PositionAnalysis> => {
    if (!board || plyCount < 2) return analysis;
    const visibleMoves = analyzedAtomicDbMoves(fen, analysis.position).slice(0, lineCount);
    const searchMoves = [
      ...new Set(
        visibleMoves.flatMap(({ uci }) => {
          const root = canonicalAtomicMoveUci(board, uci);
          return root && (analysis.lines[uci]?.length ?? 0) < plyCount ? [root] : [];
        }),
      ),
    ];
    if (!searchMoves.length || signal.aborted) return analysis;
    const applyCandidates = (candidates: EngineCandidate[]) => {
      if (signal.aborted) return analysis;
      const lines = linesForMoves(visibleMoves, analysis.lines, engineLinesFor(candidates));
      const moves = analysis.position.moves.map((move) =>
        (lines[move.uci]?.length ?? 0) > Math.max(1, analysis.lines[move.uci]?.length ?? 0)
          ? { ...move, variationSource: "engine" as const }
          : move,
      );
      return { position: { ...analysis.position, moves }, lines: { ...analysis.lines, ...lines } };
    };
    const candidates = await analyzeFairyStockfishPosition(
      fen,
      searchMoves.length,
      signal,
      (candidates) => onProgress(applyCandidates(candidates)),
      DEFAULT_LOCAL_ANALYSIS_ENGINE,
      { searchMoves, candidateLimit: searchMoves.length },
    );
    return applyCandidates(candidates);
  };

  const databaseResult = (position: AtomicDbPosition, lines: AnalysisLines): PositionAnalysis => {
    if (!board) return { position, lines };
    const replays = (root: string, tail: string[]): boolean => {
      const replay = board.clone();
      for (const uci of [root, ...tail]) {
        const move = moveFromUci(replay, uci);
        if (!move) return false;
        replay.play(move);
      }
      return true;
    };
    const aliases = new Map<string, string>();
    const moves = new Map<string, AtomicDbPosition["moves"][number]>();
    for (const move of position.moves) {
      const capturePromotion = canonicalAtomicCapturePromotionUci(board, move.uci);
      if (capturePromotion && capturePromotion !== move.uci)
        aliases.set(move.uci, capturePromotion);
      // A Chess960 landing square can also be a genuine king move. Only treat it as an
      // alternate castling encoding when the continuation supports that interpretation.
      const castle = atomicCastleFromKingDestination(board, move.uci);
      const tail = lines[move.uci]?.slice(1) ?? [];
      const explicitCastle = castle && position.moves.find((entry) => entry.uci === castle);
      const castleTail = castle ? lines[castle]?.slice(1) : undefined;
      const ambiguous = castle && castle !== rootMoveKey(move.uci);
      if (ambiguous && tail.length && replays(castle, tail)) {
        const sameLine =
          explicitCastle &&
          move.score === explicitCastle.score &&
          move.mate === explicitCastle.mate &&
          move.point === explicitCastle.point &&
          tail.length === castleTail?.length &&
          tail.every((uci, index) => uci === castleTail[index]);
        if (sameLine || !replays(move.uci, tail)) aliases.set(move.uci, castle);
      }
      const uci = aliases.get(move.uci) ?? move.uci;
      const key = rootMoveKey(uci);
      const previous = moves.get(key);
      if (
        !previous ||
        (getAtomicDbMoveEvaluation(previous, fen).type === "unknown" &&
          getAtomicDbMoveEvaluation(move, fen).type !== "unknown")
      ) {
        moves.set(key, uci === move.uci ? move : { ...move, uci });
      }
    }
    const normalizedLines: AnalysisLines = { ...lines };
    for (const [alias, uci] of aliases) {
      const line = lines[alias];
      if (line && line.length > (normalizedLines[uci]?.length ?? 0)) {
        normalizedLines[uci] = [uci, ...line.slice(1)];
      }
      delete normalizedLines[alias];
    }
    const bestMove =
      position.bestMove &&
      (aliases.get(position.bestMove) ??
        canonicalAtomicCapturePromotionUci(board, position.bestMove) ??
        position.bestMove);
    return {
      position: withMoves({ ...position, bestMove }, rankAtomicDbMoves(fen, [...moves.values()])),
      lines: normalizedLines,
    };
  };

  const engineResult = (candidates: EngineCandidate[], database?: PositionAnalysis) => {
    const unique = engineCandidatesByMove(candidates);
    let position: AtomicDbPosition;
    if (database) {
      const retained = analyzedAtomicDbMoves(fen, database.position);
      for (const move of retained) unique.delete(rootMoveKey(move.uci));
      const supplemental = Array.from(unique.values(), engineMove);
      position = withMoves(
        database.position,
        allDatabaseMoves
          ? rankAtomicDbMoves(fen, [
              ...retained,
              ...rankAtomicDbMoves(fen, supplemental).slice(
                0,
                Math.max(0, lineCount - retained.length),
              ),
            ])
          : rankAtomicDbMoves(fen, [...retained, ...supplemental]).slice(0, lineCount),
      );
    } else {
      position = enginePosition(fen, [...unique.values()].slice(0, lineCount));
    }
    const lines = linesForMoves(position.moves, database?.lines ?? {}, engineLinesFor(candidates));
    for (const move of position.moves.slice(0, lineCount)) {
      const verifiedLine = database?.lines[move.uci];
      if (verifiedLine && getAtomicDbMoveEvaluation(move, fen).type === "mate") {
        lines[move.uci] = verifiedLine.slice(0, plyCount);
      }
    }
    return { position, lines };
  };
  return { databaseResult, linesForMoves, engineResult, withEngineFollowUps };
};
