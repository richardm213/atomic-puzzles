import { useEffect, useRef } from "react";

import type { PuzzleLeadIn } from "../../../shared/domain/puzzles/gameHistory";
import { movePrefix, startingPlyFromFen } from "../../lib/chess/pgn";

export const BlindPuzzleMoves = ({
  leadIn,
  played,
  error,
}: {
  leadIn: PuzzleLeadIn;
  played: string[];
  error: string;
}) => {
  const listRef = useRef<HTMLOListElement>(null);
  const firstPly = startingPlyFromFen(leadIn.beforeFen);
  const replyIndex = Math.floor(played.length / 2) * 2 - 1;
  const reply = played[replyIndex];
  const replyColor = (firstPly + leadIn.moves.length + replyIndex) % 2 === 0 ? "White" : "Black";

  useEffect(() => {
    const list = listRef.current;
    if (played.length && list) list.scrollTop = list.scrollHeight;
  }, [played.length]);

  return (
    <>
      <div className="puzzleBlindInstructions" aria-live="polite">
        <strong>
          {reply
            ? `${replyColor} plays ${reply}`
            : `Blind mode · ${leadIn.moves.length} ${leadIn.moves.length === 1 ? "ply" : "plies"}`}
        </strong>
      </div>
      <ol
        ref={listRef}
        className="analysisTree puzzleBlindMoves"
        aria-label="Moves from the displayed position"
      >
        {[...leadIn.moves, ...played].map((san, index) => {
          const ply = firstPly + index;
          const prefix = movePrefix(ply, index === 0);
          return (
            <li key={ply} className="analysisTreeMove">
              {prefix ? <span className="analysisTreeMoveNumber">{prefix}</span> : null}
              {san}
            </li>
          );
        })}
      </ol>
      <div className="puzzleBlindError" role="status">
        {error}
      </div>
    </>
  );
};
