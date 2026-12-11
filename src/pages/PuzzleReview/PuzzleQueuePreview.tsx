import "@lichess-org/chessground/assets/chessground.base.css";
import "../../theme/chessground.blue.css";
import "../../theme/chessground.pieces.css";
import "../../components/Chessboard/Chessboard.css";

import { Chessground } from "@lichess-org/chessground";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Seo } from "../../components/Seo/Seo";
import { fetchPuzzleQueuePreviews, type PuzzleQueuePreview } from "../../lib/supabase/puzzleQueue";
import { getErrorMessage } from "../../utils/errors";

const PreviewBoard = ({ fen }: { fen: string }) => {
  const boardRef = useRef<HTMLDivElement>(null);
  const blackToMove = fen.split(" ")[1] === "b";

  useLayoutEffect(() => {
    if (!boardRef.current) return;
    const board = Chessground(boardRef.current, {
      fen,
      orientation: blackToMove ? "black" : "white",
      viewOnly: true,
      drawable: { enabled: false, visible: false },
    });
    return () => board.destroy();
  }, [fen, blackToMove]);

  return (
    <div
      className="cg-boardShell cg-pieceTheme"
      role="img"
      aria-label={`Starting position, ${blackToMove ? "Black" : "White"} to move`}
    >
      <div ref={boardRef} className="cg-board" />
    </div>
  );
};

export const PuzzleQueuePreviewPage = () => {
  const [puzzles, setPuzzles] = useState<PuzzleQueuePreview[] | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetchPuzzleQueuePreviews()
      .then((rows) => {
        if (!cancelled) setPuzzles(rows);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(getErrorMessage(loadError, "Unable to load puzzle queue."));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = puzzles?.[selectedIndex];
  return (
    <section className="puzzleQueuePage puzzleQueuePreview">
      <Seo
        title="Puzzle queue"
        description="Browse starting positions for pending atomic chess puzzles."
      />
      <header className="puzzleQueueHeader">
        <h1>Puzzle queue</h1>
      </header>
      {selected ? (
        <div className="puzzleReviewLayout">
          <nav className="puzzleQueueList" aria-label="Pending puzzles">
            {puzzles?.map(({ id }, index) => (
              <button
                key={id}
                type="button"
                aria-current={index === selectedIndex ? "true" : undefined}
                className={index === selectedIndex ? "active" : ""}
                onClick={() => setSelectedIndex(index)}
              >
                <strong>Puzzle {index + 1}</strong>
              </button>
            ))}
          </nav>
          <PreviewBoard key={selected.id} fen={selected.fen} />
        </div>
      ) : error ? (
        <p className="queueMessage error" role="alert">
          {error}
        </p>
      ) : (
        <p role="status">{puzzles ? "The queue is clear." : "Loading puzzle queue…"}</p>
      )}
    </section>
  );
};
