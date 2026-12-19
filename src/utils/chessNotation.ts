import { makeSan } from "chessops/san";

import { type BoardRules, createBoardPosition, moveFromUci } from "../lib/chess/pgn";

export { fenAfterAtomicMove as fenAfterUciMove } from "../../shared/domain/puzzles/solutionPgn";

export const displayAtomicSan = (san: string, rules: BoardRules = "atomic"): string =>
  rules === "atomic" ? san.replace(/^([a-h]x[a-h][18])=[QRBN](?=[+#?!]*$)/, "$1") : san;

export const orientationFromFen = (fen: string | null | undefined): "white" | "black" =>
  fen?.trim().split(/\s+/)[1] === "b" ? "black" : "white";

export const threatFenFromFen = (fen: string, rules: BoardRules = "atomic"): string | null => {
  try {
    if (createBoardPosition(fen, rules).isCheck()) return null;
  } catch {
    return null;
  }

  const fields = fen.trim().split(/\s+/);
  if (fields.length !== 6) return null;
  const [board, turn, castling, , halfmoveText, fullmoveText] = fields;
  if (!board || (turn !== "w" && turn !== "b") || !castling) return null;

  const halfmove = Number.parseInt(halfmoveText ?? "", 10);
  const fullmove = Number.parseInt(fullmoveText ?? "", 10);
  if (!Number.isInteger(halfmove) || !Number.isInteger(fullmove)) return null;

  return [
    board,
    turn === "w" ? "b" : "w",
    castling,
    "-",
    halfmove + 1,
    turn === "b" ? fullmove + 1 : fullmove,
  ].join(" ");
};

export const sanFromUci = (fen: string, uci: string, rules: BoardRules = "atomic"): string => {
  try {
    const position = createBoardPosition(fen, rules);
    const move = moveFromUci(position, uci);
    return move ? displayAtomicSan(makeSan(position, move), rules) : uci;
  } catch {
    return uci;
  }
};

export const sanLineFromUci = (
  fen: string,
  moves: string[],
  rules: BoardRules = "atomic",
): string[] => {
  try {
    const position = createBoardPosition(fen, rules);
    const sanMoves: string[] = [];
    for (const uci of moves) {
      const move = moveFromUci(position, uci);
      if (!move) break;
      sanMoves.push(displayAtomicSan(makeSan(position, move), rules));
      position.play(move);
    }
    return sanMoves;
  } catch {
    return [];
  }
};

export type SanLineToken =
  { type: "moveNumber"; value: string } | { type: "move"; value: string; ply: number };

export const numberedSanLineFromUci = (
  fen: string,
  moves: string[],
  rules: BoardRules = "atomic",
): SanLineToken[] => {
  const sanMoves = sanLineFromUci(fen, moves, rules);
  const fields = fen.trim().split(/\s+/);
  const startsWithBlack = fields[1] === "b";
  const parsedFullmove = Number(fields[5]);
  let fullmove = Number.isInteger(parsedFullmove) && parsedFullmove > 0 ? parsedFullmove : 1;
  const tokens: SanLineToken[] = [];

  sanMoves.forEach((san, index) => {
    const isBlackMove = startsWithBlack ? index % 2 === 0 : index % 2 === 1;
    if (!isBlackMove) {
      tokens.push({ type: "moveNumber", value: `${fullmove}.` });
    } else if (index === 0) {
      tokens.push({ type: "moveNumber", value: `${fullmove}...` });
    }
    tokens.push({ type: "move", value: san, ply: index });
    if (isBlackMove) fullmove += 1;
  });

  return tokens;
};
