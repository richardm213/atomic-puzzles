import type { Move, NormalMove, Square } from "chessops";
import { castlingSide, Chess, normalizeMove, type Position } from "chessops/chess";
import { makeFen, parseFen } from "chessops/fen";
import { makeSan, parseSan } from "chessops/san";
import { kingCastlesTo, makeUci, parseUci } from "chessops/util";
import { Atomic } from "chessops/variant";

export type BoardRules = "atomic" | "chess";

const isNormalMove = (move: Move): move is NormalMove => "from" in move;

const isPawnPromotion = (position: Position, from: Square, to: Square): boolean =>
  (to < 8 || to >= 56) && position.board.pawn.has(from);

// A capturing pawn explodes, so its promotion role cannot affect the result.
export const isAtomicCapturePromotion = (position: Position, from: Square, to: Square): boolean =>
  position.rules === "atomic" &&
  isPawnPromotion(position, from, to) &&
  position.board.occupied.has(to);

export const promotionRoles = (position: Position, from: Square, to: Square) =>
  !isPawnPromotion(position, from, to)
    ? []
    : isAtomicCapturePromotion(position, from, to)
      ? (["queen"] as const)
      : (["queen", "knight", "rook", "bishop"] as const);

export const atomicPromotionRoles = promotionRoles;

export const canonicalAtomicCapturePromotionUci = (
  position: Position,
  uci: string,
): string | null => {
  const move = parseUci(uci);
  return move && isNormalMove(move) && isAtomicCapturePromotion(position, move.from, move.to)
    ? makeUci({ ...move, promotion: "queen" })
    : null;
};

export const legalMoveUcis = (position: Position): string[] => {
  const moves: string[] = [];
  for (const [from, destinations] of position.allDests()) {
    for (const to of destinations) {
      const roles = promotionRoles(position, from, to);
      if (!roles.length) moves.push(makeUci({ from, to }));
      else {
        for (const promotion of roles) moves.push(makeUci({ from, to, promotion }));
      }
    }
  }
  return moves;
};

export const atomicLegalMoveUcis = legalMoveUcis;

export type UciSolutionEntry = {
  uci: string;
  key: string;
  annotation: string;
  retry: boolean;
};

export type UciSolutionLine = UciSolutionEntry[];

export type AdditiveSolutionLineMerge = {
  lines: string[][];
  lineIndex: number;
  changed: boolean;
};

export type PrunedPgnLines = {
  lines: string[][];
  lineIndex: number;
  ply: number;
  changed: boolean;
};

type FirstOccurrence = { lineIndex: number; moveIndex: number } | null;
type ParsedSolutionLine = { line: UciSolutionLine; order: number[] };

export type SolutionMoveNode<TExtras = Record<string, unknown>> = TExtras & {
  move?: string;
  children: Map<string, SolutionMoveNode<TExtras>>;
  firstOccurrence: FirstOccurrence;
};

export const createAtomicPosition = (fen: string): Atomic => {
  const parsed = parseFen(fen);
  if (parsed.isErr) throw new Error(`Invalid FEN: ${parsed.error.message}`);

  const created = Atomic.fromSetup(parsed.value);
  if (created.isErr) throw new Error(`Invalid atomic position: ${created.error.message}`);

  return created.value;
};

export const createBoardPosition = (fen: string, rules: BoardRules = "atomic"): Position => {
  if (rules === "atomic") return createAtomicPosition(fen);
  const parsed = parseFen(fen);
  if (parsed.isErr) throw new Error(`Invalid FEN: ${parsed.error.message}`);
  const created = Chess.fromSetup(parsed.value);
  if (created.isErr) throw new Error(`Invalid chess position: ${created.error.message}`);
  return created.value;
};

const castleFromKingDestination = (position: Position, move: NormalMove): NormalMove | null => {
  if (move.promotion || position.board.kingOf(position.turn) !== move.from) return null;
  for (const side of ["a", "h"] as const) {
    const rook = position.castles.rook[position.turn][side];
    if (rook === undefined || kingCastlesTo(position.turn, side) !== move.to) continue;
    const castle = { from: move.from, to: rook };
    if (position.isLegal(castle)) return castle;
  }
  return null;
};

export const atomicCastleFromKingDestination = (position: Position, uci: string): string | null => {
  const move = parseUci(uci);
  if (!move || !isNormalMove(move)) return null;
  const castle = castleFromKingDestination(position, move);
  return castle ? makeUci(castle) : null;
};

export const moveFromUci = (position: Position, uci: string): Move | null => {
  const move = parseUci(uci);
  if (!move || !isNormalMove(move)) return null;
  const { from, to } = move;
  if (
    isAtomicCapturePromotion(position, from, to) ||
    (!move.promotion && isPawnPromotion(position, from, to))
  ) {
    move.promotion = "queen";
  }
  if (normalizeMove(position, move).to !== to) return castleFromKingDestination(position, move);
  return position.isLegal(move) ? move : castleFromKingDestination(position, move);
};

export const canonicalAtomicMoveUci = (position: Position, uci: string): string | null => {
  const move = moveFromUci(position, uci);
  return move ? makeUci(normalizeMove(position, move)) : null;
};

export const parseBoardMove = (position: Position, notation: string): Move | undefined => {
  const san = notation.endsWith("+#") ? notation.slice(0, -2) + "#" : notation;
  const move = parseSan(
    position,
    position.rules === "atomic" ? san.replace(/^([a-h]x[a-h][18])([+#]?)$/, "$1=Q$2") : san,
  );
  if (move && isNormalMove(move) && isAtomicCapturePromotion(position, move.from, move.to)) {
    return { ...move, promotion: "queen" };
  }
  return (
    move ??
    (/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(notation)
      ? (moveFromUci(position, notation.toLowerCase()) ?? undefined)
      : undefined)
  );
};

export const parseAtomicMove = parseBoardMove;

export const fenAfterAtomicMove = (fen: string, uci: string): string | null => {
  try {
    const position = createAtomicPosition(fen);
    const move = moveFromUci(position, uci);
    if (!move) return null;
    position.play(move);
    return makeFen(position.toSetup());
  } catch {
    return null;
  }
};

export const atomicLegalMoveCount = (fen: string): number => {
  try {
    const position = createAtomicPosition(fen);
    let count = 0;
    for (const destinations of position.allDests().values()) count += destinations.size();
    return count;
  } catch {
    return 0;
  }
};

export const toComparableUci = (position: Position, uci: string, move?: Move | null): string => {
  const normalized = uci.toLowerCase();
  const activeMove = move ?? moveFromUci(position, normalized);
  if (!activeMove || !isNormalMove(activeMove)) return normalized;
  if (isAtomicCapturePromotion(position, activeMove.from, activeMove.to)) {
    return makeUci({ ...activeMove, promotion: "queen" });
  }
  const side = castlingSide(position, activeMove);
  if (!side) return normalized;
  const castle = makeUci(normalizeMove(position, activeMove));
  const destination = makeUci({ from: activeMove.from, to: kingCastlesTo(position.turn, side) });
  // Keep established puzzle keys when the landing square unambiguously means castling.
  return canonicalAtomicMoveUci(position, destination) === castle ? destination : castle;
};

export type AnnotatedSolutionMove = {
  san: string;
  annotation: string;
  retry: boolean;
};

const MOVE_ANNOTATION_SUFFIX = /[!?]+$/;
const MOVE_NUMBER_PREFIX = /^\d+\.(\.\.)?/;
const NON_MOVE_TOKENS = new Set(["", "...", "*", "1-0", "0-1", "1/2-1/2"]);

export const splitSolutionMove = (move = ""): AnnotatedSolutionMove => {
  const suffix = move.match(MOVE_ANNOTATION_SUFFIX)?.[0] ?? "";
  const annotation = suffix === "!" ? "" : suffix;
  const san = suffix ? move.slice(0, -suffix.length) : move;
  return { san, annotation, retry: annotation.includes("?") };
};

export const stripSolutionMoveAnnotation = (move = ""): string => splitSolutionMove(move).san;

export const sameSolutionMove = (left = "", right = ""): boolean =>
  stripSolutionMoveAnnotation(left) === stripSolutionMoveAnnotation(right);

export const formatSolutionMove = (
  san: string,
  annotation = splitSolutionMove(san).annotation,
): string => `${splitSolutionMove(san).san}${annotation === "!" ? "" : annotation}`;

// Strip only the retired standalone glyph. Leave headers, comments and other annotations intact.
export const stripRetiredMoveAnnotations = (pgn: string): string =>
  pgn.replace(
    /\[[^\]]*\]|\{[^}]*\}|;[^\r\n]*|([^\s()[\]{}]+)/g,
    (text: string, move: string | undefined) => (move ? formatSolutionMove(move) : text),
  );

const parseSolutionToken = (token: string): AnnotatedSolutionMove | null => {
  const moveText = token.replace(MOVE_NUMBER_PREFIX, "");
  const parsedMove = splitSolutionMove(moveText);
  return NON_MOVE_TOKENS.has(parsedMove.san) ? null : parsedMove;
};

const tokenizeSolution = (solution: string): string[] =>
  solution
    .replace(/\[[^\]]*\]|\{[^}]*\}|;[^\r\n]*|\$\d+/g, " ")
    // Copied Chess.com moves can split the piece from its origin qualifier: N 1c3.
    .replace(/(^|[\s.(])([NBRQK])\s+(?=[a-h1-8])/g, "$1$2")
    .match(/\(|\)|[^\s()]+/g) ?? [];

const compareVariationOrder = (left: ParsedSolutionLine, right: ParsedSolutionLine): number => {
  const length = Math.max(left.order.length, right.order.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = left.order[index];
    const rightPart = right.order[index];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;
    if (leftPart !== rightPart) return leftPart - rightPart;
  }
  return 0;
};

const deduplicateSolutionLines = (parsedLines: ParsedSolutionLine[]): UciSolutionLine[] => {
  const unique: UciSolutionLine[] = [];
  const seen = new Set<string>();

  for (const { line } of parsedLines) {
    if (line.length === 0) continue;
    const identity = line.map((entry) => `${entry.uci}:${entry.annotation}`).join(" ");
    if (seen.has(identity)) continue;
    seen.add(identity);
    unique.push(line);
  }

  return unique;
};

export const movePrefix = (plyIndex: number, force = false): string => {
  if (plyIndex % 2 === 0) return `${Math.floor(plyIndex / 2) + 1}. `;
  if (force) return `${Math.floor(plyIndex / 2) + 1}... `;
  return "";
};

export const startingPlyFromFen = (fen: string): number => {
  const [, turn = "w", , , , fullmove = "1"] = String(fen ?? "")
    .trim()
    .split(/\s+/);
  const fullmoveNumber = Number.parseInt(fullmove, 10);
  const basePly =
    Number.isFinite(fullmoveNumber) && fullmoveNumber > 0 ? (fullmoveNumber - 1) * 2 : 0;
  return turn === "b" ? basePly + 1 : basePly;
};

// Keep comments, annotations and branch order while correcting the numbered moves.
export const renumberPgnMoves = (fen: string, pgn: string): string => {
  let ply = startingPlyFromFen(fen);
  const variationEnds: number[] = [];
  return pgn.replace(
    /\[[^\]]*\]|\{[^}]*\}|;[^\r\n]*|\$\d+|[()]|\d+\.{1,3}|\.{3}|\b[NBRQK][ \t]+(?=[a-h1-8])[^\s(){};[$]+|[^\s(){};[$]+/g,
    (token) => {
      if (token === "(") {
        variationEnds.push(ply);
        ply -= 1;
      } else if (token === ")") {
        ply = variationEnds.pop() ?? ply;
      } else if (/^(?:\d+\.{1,3}|\.{3})$/.test(token)) {
        return movePrefix(ply, true).trimEnd();
      } else if (!/^[\[{;$]/.test(token) && !NON_MOVE_TOKENS.has(token)) {
        ply += 1;
      }
      return token;
    },
  );
};

export const compareMoves = (moveA = "", moveB = "", fallbackA = 0, fallbackB = 0): number => {
  const retryDiff = Number(splitSolutionMove(moveA).retry) - Number(splitSolutionMove(moveB).retry);
  if (retryDiff !== 0) return retryDiff;
  return fallbackA - fallbackB;
};

export const mergeAdditiveSolutionLine = (
  lines: string[][],
  nextLine: string[],
  sourceLineIndex?: number,
  movesEqual: (existingMove: string, nextMove: string | undefined) => boolean = (
    existingMove,
    nextMove,
  ) => existingMove === nextMove,
): AdditiveSolutionLineMerge => {
  const fallbackLineIndex =
    sourceLineIndex !== undefined && lines[sourceLineIndex] ? sourceLineIndex : 0;
  if (nextLine.length === 0) {
    return { lines, lineIndex: fallbackLineIndex, changed: false };
  }

  const existingLineIndex = lines.findIndex(
    (line) =>
      line.length === nextLine.length &&
      line.every((move, moveIndex) => movesEqual(move, nextLine[moveIndex])),
  );
  if (existingLineIndex >= 0) {
    return { lines, lineIndex: existingLineIndex, changed: false };
  }

  const sourceLine = sourceLineIndex === undefined ? undefined : lines[sourceLineIndex];
  const extendsSourceLine = Boolean(
    sourceLine &&
    nextLine.length > sourceLine.length &&
    sourceLine.every((move, moveIndex) => movesEqual(move, nextLine[moveIndex])),
  );
  if (extendsSourceLine && sourceLineIndex !== undefined) {
    return {
      lines: lines.map((line, lineIndex) => (lineIndex === sourceLineIndex ? nextLine : line)),
      lineIndex: sourceLineIndex,
      changed: true,
    };
  }

  return {
    lines: [...lines, nextLine],
    lineIndex: lines.length,
    changed: true,
  };
};

export const prunePgnLinesFromMove = (
  lines: string[][],
  sourceLineIndex: number,
  moveIndex: number,
  movesEqual: (existingMove: string, selectedMove: string | undefined) => boolean = (
    existingMove,
    selectedMove,
  ) => existingMove === selectedMove,
): PrunedPgnLines => {
  const sourceLine = lines[sourceLineIndex];
  if (!sourceLine?.[moveIndex]) {
    return {
      lines,
      lineIndex: Math.max(0, Math.min(sourceLineIndex, lines.length - 1)),
      ply: Math.max(0, moveIndex),
      changed: false,
    };
  }

  const deletedBranch = sourceLine.slice(0, moveIndex + 1);
  const retainedPrefix = sourceLine.slice(0, moveIndex);
  const startsWith = (line: string[], prefix: string[]): boolean =>
    prefix.every((move, index) => movesEqual(move, line[index]));
  const nextLines = lines.filter((line) => !startsWith(line, deletedBranch));

  let lineIndex = nextLines.findIndex((line) => startsWith(line, retainedPrefix));
  if (retainedPrefix.length > 0 && lineIndex < 0) {
    lineIndex = nextLines.length;
    nextLines.push(retainedPrefix);
  }

  return {
    lines: nextLines,
    lineIndex: Math.max(0, lineIndex),
    ply: retainedPrefix.length,
    changed: true,
  };
};

export const buildSolutionMoveTree = <TExtras extends Record<string, unknown>>(
  lines: string[][],
  createNodeExtras: (lineIndex?: number) => TExtras = () => ({}) as TExtras,
): SolutionMoveNode<TExtras> => {
  const root: SolutionMoveNode<TExtras> = {
    children: new Map(),
    firstOccurrence: null,
    ...createNodeExtras(),
  };

  lines.forEach((line, lineIndex) => {
    let node: SolutionMoveNode<TExtras> = root;

    line.forEach((move, moveIndex) => {
      if (!node.children.has(move)) {
        node.children.set(move, {
          move,
          children: new Map(),
          firstOccurrence: { lineIndex, moveIndex },
          ...createNodeExtras(lineIndex),
        });
      }

      node = node.children.get(move)!;
    });
  });

  return root;
};

export type IndexedSolutionMoveNode = SolutionMoveNode<{ lineIndexes: Set<number> }>;

export const buildIndexedSolutionMoveTree = (lines: string[][]): IndexedSolutionMoveNode => {
  const tree = buildSolutionMoveTree(lines, () => ({ lineIndexes: new Set<number>() }));
  lines.forEach((line, lineIndex) => {
    let node = tree;
    node.lineIndexes.add(lineIndex);
    line.forEach((move) => {
      const next = node.children.get(move);
      if (next) {
        node = next;
        node.lineIndexes.add(lineIndex);
      }
    });
  });
  return tree;
};

export const orderedChildren = <TExtras extends Record<string, unknown>>(
  node: SolutionMoveNode<TExtras>,
): SolutionMoveNode<TExtras>[] =>
  [...node.children.values()].sort((a, b) => {
    const moveOrder = compareMoves(a.move, b.move);
    if (moveOrder !== 0) return moveOrder;

    const firstLineDiff = (a.firstOccurrence?.lineIndex ?? 0) - (b.firstOccurrence?.lineIndex ?? 0);
    if (firstLineDiff !== 0) return firstLineDiff;
    return (a.firstOccurrence?.moveIndex ?? 0) - (b.firstOccurrence?.moveIndex ?? 0);
  });

export const findMainChild = <TExtras extends Record<string, unknown>>(
  children: SolutionMoveNode<TExtras>[],
): SolutionMoveNode<TExtras> | undefined => children[0];

const serializeSolutionBranch = (
  node: SolutionMoveNode,
  plyIndex: number,
  forceMoveNumber = false,
): string[] => {
  const tokens = [`${movePrefix(plyIndex, forceMoveNumber)}${node.move ?? ""}`.trim()];
  const children = orderedChildren(node);
  if (children.length === 0) return tokens;

  const [main, ...variations] = children;
  if (!main) return tokens;
  const mainTokens = serializeSolutionBranch(main, plyIndex + 1);
  const [mainHead, ...mainTail] = mainTokens;

  if (mainHead) {
    tokens.push(mainHead);
  }

  variations.forEach((variation) => {
    tokens.push(`(${serializeSolutionBranch(variation, plyIndex + 1, true).join(" ")})`);
  });

  tokens.push(...mainTail);
  return tokens;
};

const serializeSolutionLines = (sanLines: string[][], initialPly = 0): string => {
  if (!sanLines.length) return "";

  const root = buildSolutionMoveTree(sanLines);
  const rootChildren = orderedChildren(root);
  if (rootChildren.length === 0) return "";

  const [main, ...variations] = rootChildren;
  if (!main) return "";
  const mainTokens = serializeSolutionBranch(main, initialPly, initialPly % 2 === 1);
  const [mainHead, ...mainTail] = mainTokens;
  const tokens = mainHead ? [mainHead] : [];
  variations.forEach((variation) => {
    tokens.push(`(${serializeSolutionBranch(variation, initialPly, true).join(" ")})`);
  });
  tokens.push(...mainTail);
  return stripRetiredMoveAnnotations(tokens.join(" "));
};

export const serializeSanLinesToPgn = (fen: string, sanLines: string[][] = []): string => {
  if (!fen || !Array.isArray(sanLines) || sanLines.length === 0) return "";
  return serializeSolutionLines(sanLines, startingPlyFromFen(fen));
};

export const parsePgnUciLines = (
  fen: string,
  solution: unknown,
  rules: BoardRules = "atomic",
): UciSolutionLine[] | null => {
  // 1. Validate the raw inputs and starting position.
  if (typeof solution !== "string") return null;
  if (solution.trim().length === 0) return [];

  let position: Position;
  try {
    position = createBoardPosition(fen, rules);
  } catch {
    return null;
  }

  // 2. Remove PGN metadata/comments and split moves from variation parentheses.
  const tokens = tokenizeSolution(solution);
  if (tokens.length === 0) return [];

  // 3. Walk every branch from the position where its parent move began.
  // Each accepted token is parsed as SAN, checked for legality, and stored with
  // its exact annotation plus the derived retry flag.
  const parsedLines: ParsedSolutionLine[] = [];
  let parseFailed = false;

  const parseBranch = (
    startIndex: number,
    startPosition: Position,
    line: UciSolutionLine,
    order: number[],
    insideVariation: boolean,
  ): number => {
    let index = startIndex;
    const currentPosition = startPosition.clone();
    const currentLine: UciSolutionLine = [...line];
    let sawMove = false;
    let variationIndex = 0;
    let lastBranchPosition = currentPosition.clone();
    let lastBranchLine: UciSolutionLine = [...currentLine];

    while (index < tokens.length) {
      const token = tokens[index];
      if (token === ")") {
        if (!insideVariation) {
          parseFailed = true;
          return tokens.length;
        }
        if (!sawMove) {
          parseFailed = true;
          return tokens.length;
        }
        parsedLines.push({ line: currentLine, order });
        return index + 1;
      }

      if (token === "(") {
        index = parseBranch(
          index + 1,
          lastBranchPosition,
          lastBranchLine,
          [...order, variationIndex],
          true,
        );
        variationIndex += 1;
        if (parseFailed) return tokens.length;
        continue;
      }

      const parsedToken = token !== undefined ? parseSolutionToken(token) : null;
      if (!parsedToken) {
        index += 1;
        continue;
      }

      lastBranchPosition = currentPosition.clone();
      lastBranchLine = [...currentLine];

      const move = parseBoardMove(currentPosition, parsedToken.san);
      if (!move) {
        parseFailed = true;
        return tokens.length;
      }

      const uci = makeUci(move).toLowerCase();
      currentLine.push({
        uci,
        key: toComparableUci(currentPosition, uci, move),
        annotation: parsedToken.annotation,
        retry: parsedToken.retry,
      });
      currentPosition.play(move);
      sawMove = true;
      index += 1;
    }

    if (insideVariation) {
      parseFailed = true;
      return tokens.length;
    }
    if (sawMove) parsedLines.push({ line: currentLine, order });
    return index;
  };

  parseBranch(0, position, [], [], false);
  if (parseFailed) return null;

  // 4. Restore PGN branch order, then remove exact duplicate lines.
  parsedLines.sort(compareVariationOrder);
  return deduplicateSolutionLines(parsedLines);
};

// Puzzle callers treat invalid or empty input as having no solution lines.
export const parseSolutionUciLines = (
  fen: string,
  solution: unknown,
  rules: BoardRules = "atomic",
): UciSolutionLine[] => parsePgnUciLines(fen, solution, rules) ?? [];

export const convertUciLineToSan = (
  initialFen: string,
  uciLine: UciSolutionLine,
  rules: BoardRules = "atomic",
): string[] => {
  let position: Position;
  try {
    position = createBoardPosition(initialFen, rules);
  } catch {
    return [];
  }
  const sanLine: string[] = [];

  for (const entry of uciLine) {
    const move = moveFromUci(position, entry.uci);
    if (!move) break;

    const san = makeSan(position, move);
    sanLine.push(formatSolutionMove(san, entry.annotation));
    position.play(move);
  }

  return sanLine;
};

export const serializeUciLinesToPgn = (fen: string, uciLines: UciSolutionLine[] = []): string => {
  if (!fen || !Array.isArray(uciLines) || uciLines.length === 0) return "";

  const sanLines = uciLines
    .map((line) => convertUciLineToSan(fen, line))
    .filter((line) => line.length > 0);

  if (sanLines.length === 0) return "";
  return serializeSolutionLines(sanLines, startingPlyFromFen(fen));
};

export const normalizeSolutionPgn = (fen: string, solution: unknown): string => {
  const normalized =
    typeof solution === "string" ? stripRetiredMoveAnnotations(solution.trim()) : "";
  if (!normalized || !fen) return normalized;
  if (/[()]/.test(normalized)) return normalized;

  const parsedLines = parseSolutionUciLines(fen, normalized);
  if (parsedLines.length === 0) return normalized;

  return serializeUciLinesToPgn(fen, parsedLines) || normalized;
};
