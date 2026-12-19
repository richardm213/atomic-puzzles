import type { Key } from "@lichess-org/chessground/types";
import type { Position } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import { makeUci } from "chessops/util";

import {
  type BoardRules,
  formatSolutionMove,
  moveFromUci,
  parsePgnUciLines,
  toComparableUci,
  type UciSolutionLine,
} from "../../lib/chess/pgn";
import { getErrorMessage } from "../../utils/errors";
import { appendBoardMove, type BoardHistory, createBoardHistory } from "./boardHistory";
import { tryCreateBoardPosition } from "./puzzlePlayback";

export type PgnHistoryResult =
  | { ok: true; history: BoardHistory; histories: BoardHistory[]; position: Position }
  | { ok: false; error: string; kind: "fen" | "pgn" };

const historyFromUciLine = (
  initialFen: string,
  line: UciSolutionLine,
  rules: BoardRules,
): BoardHistory => {
  const position = tryCreateBoardPosition(initialFen, rules).position;
  if (!position) throw new Error("Invalid position");
  const history = createBoardHistory(initialFen);

  for (const entry of line) {
    const move = moveFromUci(position, entry.uci);
    if (!move) throw new Error(`Invalid PGN move: ${entry.uci}`);
    const uci = makeUci(move).toLowerCase();
    const san = formatSolutionMove(makeSan(position, move), entry.annotation);
    const key = toComparableUci(position, uci, move);
    position.play(move);
    appendBoardMove(history, {
      fen: makeFen(position.toSetup()),
      lastMove: [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key],
      uci,
      key,
      san,
    });
  }

  return history;
};

export const buildPgnHistory = (
  initialFen: string,
  pgn: string,
  rules: BoardRules = "atomic",
): PgnHistoryResult => {
  const { position, error } = tryCreateBoardPosition(initialFen, rules);
  if (!position) return { ok: false, error, kind: "fen" };
  const history = createBoardHistory(initialFen);

  try {
    const lines = parsePgnUciLines(initialFen, pgn, rules);
    if (lines === null) throw new Error("Invalid PGN");
    if (lines.length) {
      const histories = lines.map((line) => historyFromUciLine(initialFen, line, rules));
      const mainHistory = histories[0]!;
      const mainPosition = tryCreateBoardPosition(
        mainHistory.plies[mainHistory.index]!.fen,
        rules,
      ).position;
      if (!mainPosition) throw new Error("Invalid PGN position");
      return { ok: true, history: mainHistory, histories, position: mainPosition };
    }
  } catch (loadError) {
    return {
      ok: false,
      error: getErrorMessage(loadError, "Invalid PGN"),
      kind: "pgn",
    };
  }

  return { ok: true, history, histories: [history], position };
};
