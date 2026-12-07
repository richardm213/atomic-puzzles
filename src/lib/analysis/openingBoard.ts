import { INITIAL_FEN, makeFen } from "chessops/fen";

import {
  createAtomicPosition,
  moveFromUci,
  sameSolutionMove,
  serializeSanLinesToPgn,
} from "../chess/pgn";
import type { AtomicOpeningRow } from "../supabase/types";
import { pgnLineIndexForPrefix } from "./boardLoading";
import { analysisHandoffUrl, saveAnalysisHandoff } from "./handoff";

const positionKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

export const openingBoardDocument = (fen: string, lines: string[][], opening: AtomicOpeningRow) => {
  const playedLines = lines.filter((line) => line.length > 0);
  let prefix = 0;
  if (playedLines.length && positionKey(fen) !== positionKey(INITIAL_FEN)) {
    const root = positionKey(makeFen(createAtomicPosition(fen).toSetup()));
    const position = createAtomicPosition(INITIAL_FEN);
    for (const uci of opening.moves) {
      const move = moveFromUci(position, uci);
      if (!move) return null;
      position.play(move);
      prefix++;
      if (positionKey(makeFen(position.toSetup())) === root) break;
    }
    if (positionKey(makeFen(position.toSetup())) !== root) return null;
  }
  const rebased = prefix
    ? playedLines.map((line) => [...opening.san.slice(0, prefix), ...line])
    : playedLines;
  const alreadyPresent = rebased.some(
    (line) =>
      line.length >= opening.san.length &&
      opening.san.every((move, index) => sameSolutionMove(move, line[index])),
  );
  const pgn = serializeSanLinesToPgn(
    INITIAL_FEN,
    alreadyPresent ? rebased : [...rebased, opening.san],
  );
  return {
    fen: INITIAL_FEN,
    pgn,
    line: pgnLineIndexForPrefix(INITIAL_FEN, pgn, opening.san),
    ply: opening.moves.length,
  };
};

// A PGN game can only have one starting position. Keep unrelated custom setups in their own tab.
export const openOpeningInNewTab = (
  opening: AtomicOpeningRow,
  orientation: "white" | "black",
  practicePath?: string,
) => {
  const document = openingBoardDocument(INITIAL_FEN, [], opening);
  if (!document) return;
  const id = crypto.randomUUID();
  saveAnalysisHandoff(id, { ...document, orientation });
  window.open(
    practicePath ? `${practicePath}?handoff=${id}` : analysisHandoffUrl(document.fen, id),
    "_blank",
    "noopener",
  );
};
