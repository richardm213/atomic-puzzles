import "./PuzzleStartingFenWarning.css";

import { faCircleInfo, faTriangleExclamation, faXmark } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";

import { startingFenKey } from "../../../shared/domain/puzzles/submissionDuplicates";
import { createPostApi } from "../../lib/api/postApi";
import { appAssetPath } from "../../utils/appAssetPath";

const checkPosition = createPostApi("/api/puzzles/submit", {
  errorMessage: "Unable to check the starting FEN.",
});
const matchSchema = z.object({ puzzleId: z.number().int().positive().nullable() });

const DRAFT_POSITION_CHECK_DELAY_MS = 180;

export const PuzzleStartingFenWarning = ({
  fen,
  draft = false,
}: {
  fen: string;
  draft?: boolean;
}) => {
  const position = useMemo(() => startingFenKey(fen), [fen]);
  const [match, setMatch] = useState<{ position: string; puzzleId: number | null }>();
  const [dismissedPositions, setDismissedPositions] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const dismissed = draft && position !== null && dismissedPositions.has(position);

  useEffect(() => {
    if (!position || dismissed) return;
    const controller = new AbortController();
    const check = () => {
      void checkPosition(
        { action: "starting-fen-match", fen: position },
        { schema: matchSchema, signal: controller.signal },
      )
        .then(({ puzzleId }) => {
          if (!controller.signal.aborted) setMatch({ position, puzzleId });
        })
        .catch(() => {
          // A failed preview must not prevent submission or replace its validation.
        });
    };
    const timer = draft ? window.setTimeout(check, DRAFT_POSITION_CHECK_DELAY_MS) : undefined;
    if (!draft) check();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [dismissed, draft, position]);

  const puzzleId = match?.position === position ? match.puzzleId : null;
  if (!position || !puzzleId || dismissed) return null;

  return (
    <div className={`puzzleStartingFenWarning${draft ? " isDraftNotice" : ""}`}>
      <FontAwesomeIcon icon={draft ? faCircleInfo : faTriangleExclamation} aria-hidden="true" />
      <div className="puzzleStartingFenWarningCopy" role="status">
        <strong>
          {draft ? "This position is also the start of " : "Starting FEN matches "}
          <a href={appAssetPath(`/solve/${puzzleId}`)} target="_blank" rel="noopener noreferrer">
            puzzle {puzzleId}
          </a>
          .
        </strong>
        <span>
          {draft
            ? "You can keep working on your puzzle."
            : "Compare the solutions to check whether they are meaningfully different."}
        </span>
      </div>
      {draft ? (
        <button
          className="puzzleStartingFenDismiss"
          type="button"
          aria-label="Dismiss existing puzzle notice"
          onClick={() => setDismissedPositions((previous) => new Set(previous).add(position))}
        >
          <FontAwesomeIcon icon={faXmark} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
};
