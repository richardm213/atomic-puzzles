import {
  faChartColumn,
  faCircleInfo,
  faClockRotateLeft,
  faFlag,
  faHourglassHalf,
  faMagnifyingGlassChart,
  faUsers,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Link } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";

import { CommentEditor } from "../../components/CommentEditor/CommentEditor";
import { CommentMarkdown } from "../../components/CommentMarkdown/CommentMarkdown";
import { CommunityCommentsButton } from "../../components/CommunityCommentsLink/CommunityCommentsLink";
import { PuzzleAttemptResult } from "../../components/PuzzleAttemptResult/PuzzleAttemptResult";
import { useCommonSolution } from "../../components/PuzzleAttemptResult/useCommonSolution";
import type { PuzzleProgressWithUsernameRow } from "../../lib/supabase/puzzleProgress";
import type { AsyncActionStatus } from "../../types/async";
import { formatElapsedDuration, formatLocalDateTime } from "../../utils/formatters";

export type PuzzleInfoTab = "solution" | "explanation" | "attempts" | "comments" | "stats";
type SaveStatus = AsyncActionStatus;

type PuzzleInfoSectionProps = {
  mobile?: boolean;
  lockedDetailsHint?: string;
  activeTab: PuzzleInfoTab | null;
  solution: {
    canReveal: boolean;
    canGiveUp: boolean;
    resigning?: boolean;
    resignArmed?: boolean;
    buttonTitle: string;
    mobileAnalysis?: ReactNode;
    onToggle: () => void;
  };
  explanation: {
    available: boolean;
    canView: boolean;
    canManage: boolean;
    hasContent: boolean;
    content: string;
    editorOpen: boolean;
    draft: string;
    puzzleId: number | undefined;
    saveStatus: SaveStatus;
    onToggle: () => void;
    onOpenEditor: () => void;
    onCancelEditor: () => void;
    onDraftChange: (value: string) => void;
    onSave: (event: FormEvent<HTMLFormElement>) => void;
  };
  attempts: {
    canView: boolean;
    shortcut?: string | undefined;
    puzzleKey: string;
    status: "idle" | "loading" | "loaded" | "error";
    rows: PuzzleProgressWithUsernameRow[];
    correctOnly: boolean;
    onCorrectOnlyChange: (checked: boolean) => void;
    singleLineMove: string | null;
    limit: number;
    onToggle: () => void;
  };
  comments: { canView: boolean; puzzleId: number | undefined; onSelect: () => void } | null;
  stats: {
    rows: { move: string; count: number }[];
    loading: boolean;
    error: boolean;
    onRetry: () => void;
    onToggle: () => void;
  } | null;
};

const MoveStats = ({
  rows,
  loading,
  error,
  onRetry,
}: NonNullable<PuzzleInfoSectionProps["stats"]>) => {
  if (loading) return <div className="puzzleOtherAttemptsState">Loading move stats…</div>;
  if (error)
    return (
      <div className="puzzleOtherAttemptsState">
        <span>Could not load move stats.</span>
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  if (!rows.length) return <div className="puzzleOtherAttemptsState">No moves recorded here.</div>;
  return (
    <ul className="puzzleOtherAttemptsList" aria-label="Moves played in this position">
      {rows.map(({ move, count }) => (
        <li key={move} className="puzzleOtherAttemptRow">
          <span className="puzzleOtherAttemptUser">{move}</span>
          <span className="puzzleOtherAttemptDuration">
            {count} {count === 1 ? "player" : "players"}
          </span>
        </li>
      ))}
    </ul>
  );
};

const AttemptsPanel = ({
  status,
  rows,
  onRetry,
  correctOnly,
  onCorrectOnlyChange,
  singleLineMove,
  limit,
}: {
  status: PuzzleInfoSectionProps["attempts"]["status"];
  rows: PuzzleProgressWithUsernameRow[];
  onRetry: () => void;
  correctOnly: boolean;
  onCorrectOnlyChange: (checked: boolean) => void;
  singleLineMove: string | null;
  limit: number;
}) => {
  const [hideAnswers, setHideAnswers] = useState(false);
  const commonSolution = useCommonSolution(rows, limit);

  return (
    <div className="puzzleOtherAttemptsPanel" aria-live="polite">
      <div className="puzzleOtherAttemptsControls">
        <label>
          <input
            type="checkbox"
            checked={correctOnly}
            onChange={(event) => onCorrectOnlyChange(event.target.checked)}
          />
          Correct attempts
        </label>
        <label>
          <input
            type="checkbox"
            checked={hideAnswers}
            onChange={(event) => setHideAnswers(event.target.checked)}
          />
          Hide answers
        </label>
      </div>
      {status === "loading" ? (
        <div className="puzzleOtherAttemptsState">Loading attempts...</div>
      ) : status === "error" ? (
        <div className="puzzleOtherAttemptsState">
          <span>Could not load attempts.</span>
          <button type="button" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : rows.length > 0 ? (
        <ul className="puzzleOtherAttemptsList" aria-label="Other puzzle attempts">
          {rows.map((attempt) => (
            <li
              key={`${attempt.username}-${attempt.first_attempt_at}`}
              className={`puzzleOtherAttemptRow ${correctOnly || attempt.puzzle_correct ? "correct" : "incorrect"}`}
            >
              <Link
                className="puzzleOtherAttemptUser"
                to="/@/$username/puzzles"
                params={{ username: attempt.username }}
              >
                {attempt.username}
              </Link>
              <PuzzleAttemptResult
                color={attempt.attempt_color ?? (attempt.puzzle_correct ? "green" : "red")}
                solved={attempt.has_solved ?? attempt.puzzle_correct}
                correct={correctOnly || attempt.puzzle_correct}
                commonSolution={commonSolution}
                move={
                  correctOnly
                    ? (attempt.solved_move ??
                      (attempt.puzzle_correct ? attempt.correct_move : null) ??
                      (commonSolution ? null : singleLineMove))
                    : attempt.puzzle_correct
                      ? (attempt.correct_move ?? attempt.solved_move ?? null)
                      : (attempt.incorrect_move ?? null)
                }
                hideAnswers={hideAnswers}
              />
              <time className="puzzleOtherAttemptTime" dateTime={attempt.first_attempt_at}>
                {formatLocalDateTime(attempt.first_attempt_at)}
              </time>
              {typeof attempt.first_attempt_duration_ms === "number" ? (
                <span
                  className="puzzleOtherAttemptDuration"
                  aria-label={`Attempt time ${formatElapsedDuration(attempt.first_attempt_duration_ms)}`}
                >
                  <FontAwesomeIcon icon={faClockRotateLeft} aria-hidden="true" />
                  {formatElapsedDuration(attempt.first_attempt_duration_ms)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="puzzleOtherAttemptsState">
          {correctOnly ? "No correct attempts yet." : "No other attempts yet."}
        </div>
      )}
    </div>
  );
};

export const PuzzleInfoSection = ({
  mobile = false,
  lockedDetailsHint,
  activeTab,
  solution,
  explanation,
  attempts,
  comments,
  stats,
}: PuzzleInfoSectionProps) => {
  const showSolution = mobile && activeTab === "solution";
  const showExplanation = activeTab === "explanation" && explanation.canView;
  const showAttempts = activeTab === "attempts";
  const showComments = activeTab === "comments";
  const showStats = activeTab === "stats";
  let panel = null;

  if (showSolution && solution.canReveal) {
    panel = <div className="puzzleInfoPanel">{solution.mobileAnalysis}</div>;
  } else if (showAttempts && attempts.canView) {
    panel = (
      <div className="puzzleInfoPanel">
        <AttemptsPanel
          status={attempts.status}
          rows={attempts.rows}
          onRetry={attempts.onToggle}
          correctOnly={attempts.correctOnly}
          onCorrectOnlyChange={attempts.onCorrectOnlyChange}
          singleLineMove={attempts.singleLineMove}
          limit={attempts.limit}
        />
      </div>
    );
  } else if (showStats && stats) {
    panel = (
      <div className="puzzleInfoPanel">
        <MoveStats {...stats} />
      </div>
    );
  } else if (showExplanation) {
    panel = (
      <div className="puzzleInfoPanel">
        <section className="puzzleExplanation" aria-live="polite">
          {explanation.editorOpen ? (
            <form className="puzzleExplanationForm" onSubmit={explanation.onSave}>
              <label
                className="visuallyHidden"
                htmlFor={`puzzle-explanation-${explanation.puzzleId}`}
              >
                Puzzle explanation
              </label>
              <CommentEditor
                id={`puzzle-explanation-${explanation.puzzleId}`}
                aria-label="Puzzle explanation"
                value={explanation.draft}
                maxLength={5000}
                onValueChange={explanation.onDraftChange}
                readOnly={explanation.saveStatus.state === "saving"}
              />
              <div className="puzzleExplanationFormActions">
                <button
                  type="button"
                  onClick={explanation.onCancelEditor}
                  disabled={explanation.saveStatus.state === "saving"}
                >
                  Cancel
                </button>
                <button type="submit" disabled={explanation.saveStatus.state === "saving"}>
                  {explanation.saveStatus.state === "saving" ? "Saving…" : "Save explanation"}
                </button>
              </div>
            </form>
          ) : explanation.hasContent ? (
            <CommentMarkdown
              className="puzzleExplanationContent"
              body={explanation.content}
              numberedStatements
            />
          ) : (
            <p className="puzzleExplanationEmpty">No explanation has been added yet.</p>
          )}
          {explanation.canManage && !explanation.editorOpen ? (
            <button
              type="button"
              className="puzzleExplanationEditButton"
              onClick={explanation.onOpenEditor}
            >
              {explanation.hasContent ? "Edit" : "Add explanation"}
            </button>
          ) : null}
          {explanation.saveStatus.state === "saved" ? (
            <span className="puzzleExplanationMessage success">Explanation saved.</span>
          ) : null}
          {explanation.saveStatus.state === "error" ? (
            <span className="puzzleExplanationMessage error" role="alert">
              {explanation.saveStatus.message}
            </span>
          ) : null}
        </section>
      </div>
    );
  }

  return (
    <div className={`puzzleInfoStack ${panel ? "hasContent" : ""}`}>
      <div className="puzzleInfoTabs" role="tablist" aria-label="Puzzle details">
        {mobile ? (
          <button
            type="button"
            role="tab"
            className={`puzzleInfoTab ${showSolution ? "active" : ""} ${solution.resignArmed ? "isArmed" : ""}`}
            onClick={solution.onToggle}
            disabled={!solution.canReveal}
            aria-busy={solution.resigning || undefined}
            aria-selected={showSolution}
            aria-expanded={showSolution}
            title={showSolution ? "Hide the solution panel" : solution.buttonTitle}
          >
            <FontAwesomeIcon
              icon={
                solution.resigning
                  ? faHourglassHalf
                  : solution.canGiveUp
                    ? faFlag
                    : faMagnifyingGlassChart
              }
              aria-hidden="true"
            />
            <span>
              {solution.resigning
                ? "Resigning…"
                : solution.canGiveUp
                  ? solution.resignArmed
                    ? "Confirm resignation"
                    : "Resign"
                  : "Solution"}
            </span>
            {showSolution ? (
              <span className="puzzleInfoTabToggle" aria-hidden="true">
                ⌃
              </span>
            ) : null}
          </button>
        ) : null}
        {explanation.available ? (
          <button
            type="button"
            role="tab"
            className={`puzzleInfoTab ${showExplanation ? "active" : ""}`}
            onClick={explanation.onToggle}
            disabled={!explanation.canView}
            aria-label={mobile ? "Explain" : "Explanation"}
            aria-expanded={showExplanation}
            aria-selected={showExplanation}
            title={
              showExplanation
                ? "Hide the puzzle explanation"
                : !explanation.canView
                  ? (lockedDetailsHint ??
                    "Solve the puzzle or confirm resignation before viewing the explanation.")
                  : explanation.canManage
                    ? explanation.hasContent
                      ? "View or edit the puzzle explanation"
                      : "Add a puzzle explanation"
                    : "View the puzzle explanation"
            }
          >
            <FontAwesomeIcon icon={faCircleInfo} aria-hidden="true" />
            <span className="puzzleInfoTabLabel">{mobile ? "Explain" : "Explanation"}</span>
          </button>
        ) : null}
        <button
          type="button"
          role="tab"
          className={`puzzleInfoTab ${showAttempts ? "active" : ""}`}
          onClick={attempts.onToggle}
          disabled={!attempts.canView || !attempts.puzzleKey || attempts.status === "loading"}
          aria-label={mobile ? "Attempts" : "Other attempts"}
          aria-keyshortcuts={attempts.shortcut}
          aria-expanded={showAttempts}
          aria-selected={showAttempts}
          title={
            showAttempts
              ? attempts.status === "error"
                ? "Retry loading other attempts"
                : "Hide other attempts"
              : attempts.canView
                ? "View other attempts for this puzzle"
                : (lockedDetailsHint ??
                  "Solve the puzzle or confirm resignation before viewing other attempts.")
          }
        >
          <FontAwesomeIcon icon={faUsers} aria-hidden="true" />
          <span className="puzzleInfoTabLabel">{mobile ? "Attempts" : "Other attempts"}</span>
        </button>
        {comments ? (
          <CommunityCommentsButton
            target={{ type: "puzzle", id: String(comments.puzzleId ?? "") }}
            hideWhenEmpty
            role="tab"
            aria-label="Comments"
            className={`puzzleInfoTab ${showComments ? "active" : ""}`}
            onClick={comments.onSelect}
            disabled={!comments.canView}
            aria-selected={showComments}
            title={
              comments.canView
                ? "Jump to the puzzle discussion"
                : "Solve the puzzle or confirm resignation before viewing comments."
            }
          />
        ) : null}
        {stats ? (
          <button
            type="button"
            role="tab"
            aria-label="Stats"
            title="Moves played in this position"
            aria-selected={showStats}
            className={`puzzleInfoTab ${showStats ? "active" : ""}`}
            onClick={stats.onToggle}
          >
            <FontAwesomeIcon icon={faChartColumn} aria-hidden="true" />
            <span className="puzzleInfoTabLabel">Stats</span>
          </button>
        ) : null}
      </div>
      {panel}
    </div>
  );
};
