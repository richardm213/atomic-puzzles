import "../PuzzleSubmission/PuzzleSubmission.css";

import {
  faCheck,
  faClockRotateLeft,
  faRotateLeft,
  faRotateRight,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { PUZZLE_CREATION_REWARDS } from "../../../shared/domain/puzzles/puzzleCreationRewards";
import { CommentEditor } from "../../components/CommentEditor/CommentEditor";
import { PuzzleMotifsPanel } from "../../components/PuzzleMotifsPanel/PuzzleMotifsPanel";
import { PuzzleStartingFenWarning } from "../../components/PuzzleStartingFenWarning/PuzzleStartingFenWarning";
import { RouteLoadingFallback } from "../../components/RouteLoadingFallback/RouteLoadingFallback";
import { Seo } from "../../components/Seo/Seo";
import { useAuth } from "../../context/AuthContext";
import { normalizePuzzleMotifTags } from "../../lib/puzzles/puzzleMotifs";
import {
  createEmptyPuzzleSubmission,
  type PuzzleSubmissionValue,
  validatePuzzleSubmission,
} from "../../lib/puzzles/puzzleSubmission";
import {
  approveQueuedPuzzle,
  fetchPendingPuzzleQueue,
  fetchPuzzleReviewAccess,
  rejectQueuedPuzzle,
  updateQueuedPuzzle,
} from "../../lib/supabase/puzzleQueue";
import type { PuzzleQueueRow, PuzzleReviewQueueRow } from "../../lib/supabase/types";
import { getErrorMessage } from "../../utils/errors";
import { normalizeUsername } from "../../utils/playerNames";
import { PuzzleEditor } from "../PuzzleSubmission/PuzzleEditor";
import { PuzzleQueueHistory } from "./PuzzleQueueHistory";
import { PuzzleQueuePreviewPage } from "./PuzzleQueuePreview";

const REVIEWER = "seaside_tiramisu";
const HISTORY_LIMIT = 5;
const HISTORY_GROUP_DELAY_MS = 700;

const queueRowValue = (row: PuzzleQueueRow): PuzzleSubmissionValue => ({
  fen: row.fen,
  solution: row.solution,
  event: row.event ?? "",
  whitePlayer: row.white_player ?? "",
  blackPlayer: row.black_player ?? "",
  explanation: row.explanation ?? "",
  opaStyle: row.opa_style === true,
});

export const PuzzleReviewPage = () => {
  const { isLoading, user } = useAuth();
  if (isLoading) return <RouteLoadingFallback />;
  const username = normalizeUsername(user?.username);
  if (username === REVIEWER) return <PuzzleReviewEditor key={username} owner />;
  return username ? <DelegatedReview key={username} /> : <PuzzleQueuePreviewPage />;
};

const DelegatedReview = () => {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchPuzzleReviewAccess()
      .then(({ canReview }) => {
        if (!cancelled) setAllowed(canReview);
      })
      .catch(() => {
        if (!cancelled) setAllowed(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  if (allowed === null) return <RouteLoadingFallback />;
  return allowed ? <PuzzleReviewEditor owner={false} /> : <PuzzleQueuePreviewPage />;
};

const PuzzleReviewEditor = ({ owner }: { owner: boolean }) => {
  const [showHistory, setShowHistory] = useState(false);
  const [rejection, setRejection] = useState<string | null>(null);
  const [queue, setQueue] = useState<PuzzleReviewQueueRow[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [value, setValue] = useState<PuzzleSubmissionValue>(createEmptyPuzzleSubmission);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [puzzleIdInput, setPuzzleIdInput] = useState("");
  const [authorInput, setAuthorInput] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [complexityBonus, setComplexityBonus] = useState(true);
  const [explanationBonus, setExplanationBonus] = useState(false);
  const [greatExplanationBonus, setGreatExplanationBonus] = useState(false);
  const hasExplanation = value.explanation.trim().length > 0;
  const awardGreatExplanation = hasExplanation && greatExplanationBonus;
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [editorRevision, setEditorRevision] = useState(0);
  const [valueHistory, setValueHistory] = useState<{
    past: PuzzleSubmissionValue[];
    future: PuzzleSubmissionValue[];
  }>({ past: [], future: [] });
  const valueRef = useRef(value);
  const originalValueRef = useRef(value);
  const originalAuthorRef = useRef("");
  const originalTagsRef = useRef<string[]>([]);
  const historyGroupTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingQueue(true);
    setError("");
    void fetchPendingPuzzleQueue()
      .then((rows) => {
        if (cancelled) return;
        const first = rows[0] ?? null;
        setQueue(rows);
        setSelectedId(first?.id ?? null);
        if (first) {
          const firstValue = queueRowValue(first);
          valueRef.current = firstValue;
          originalValueRef.current = firstValue;
          setValue(firstValue);
          setValueHistory({ past: [], future: [] });
          setPuzzleIdInput(String(first.next_puzzle_id));
          const firstAuthor = first.author || first.submitted_by;
          originalAuthorRef.current = firstAuthor;
          setAuthorInput(firstAuthor);
          const firstTags = normalizePuzzleMotifTags(first.tags);
          originalTagsRef.current = firstTags;
          setTags(firstTags);
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(getErrorMessage(loadError, "Unable to load puzzle queue."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingQueue(false);
      });

    return () => {
      cancelled = true;
      if (historyGroupTimerRef.current !== null) {
        window.clearTimeout(historyGroupTimerRef.current);
      }
    };
  }, []);

  const clearHistoryGroup = (): void => {
    if (historyGroupTimerRef.current !== null) {
      window.clearTimeout(historyGroupTimerRef.current);
      historyGroupTimerRef.current = null;
    }
  };

  const replaceValue = (nextValue: PuzzleSubmissionValue): void => {
    clearHistoryGroup();
    valueRef.current = nextValue;
    setValue(nextValue);
  };

  const resetValueHistory = (nextValue: PuzzleSubmissionValue): void => {
    replaceValue(nextValue);
    originalValueRef.current = nextValue;
    setValueHistory({ past: [], future: [] });
  };

  const changeValue = (nextValue: PuzzleSubmissionValue): void => {
    const currentValue = valueRef.current;
    if (JSON.stringify(currentValue) === JSON.stringify(nextValue)) return;

    if (historyGroupTimerRef.current === null) {
      setValueHistory((current) => ({
        past: [...current.past, currentValue].slice(-HISTORY_LIMIT),
        future: [],
      }));
    }
    valueRef.current = nextValue;
    setValue(nextValue);
    if (historyGroupTimerRef.current !== null) {
      window.clearTimeout(historyGroupTimerRef.current);
    }
    historyGroupTimerRef.current = window.setTimeout(() => {
      historyGroupTimerRef.current = null;
    }, HISTORY_GROUP_DELAY_MS);
  };

  const undoValue = (): void => {
    const previous = valueHistory.past.at(-1);
    if (!previous) return;
    const currentValue = valueRef.current;
    replaceValue(previous);
    setEditorRevision((current) => current + 1);
    setValueHistory({
      past: valueHistory.past.slice(0, -1),
      future: [currentValue, ...valueHistory.future].slice(0, HISTORY_LIMIT),
    });
  };

  const redoValue = (): void => {
    const next = valueHistory.future[0];
    if (!next) return;
    const currentValue = valueRef.current;
    replaceValue(next);
    setEditorRevision((current) => current + 1);
    setValueHistory({
      past: [...valueHistory.past, currentValue].slice(-HISTORY_LIMIT),
      future: valueHistory.future.slice(1),
    });
  };

  const resetValue = (): void => {
    const originalValue = originalValueRef.current;
    const currentValue = valueRef.current;
    const valueChanged = JSON.stringify(currentValue) !== JSON.stringify(originalValue);
    const authorChanged = authorInput !== originalAuthorRef.current;
    const tagsChanged = JSON.stringify(tags) !== JSON.stringify(originalTagsRef.current);
    if (!valueChanged && !authorChanged && !tagsChanged) return;
    if (valueChanged) replaceValue(originalValue);
    setAuthorInput(originalAuthorRef.current);
    setTags(originalTagsRef.current);
    setEditorRevision((current) => current + 1);
    if (valueChanged) {
      setValueHistory({
        past: [...valueHistory.past, currentValue].slice(-HISTORY_LIMIT),
        future: [],
      });
    }
  };

  const selectQueuedPuzzle = (row: PuzzleReviewQueueRow): void => {
    resetValueHistory(queueRowValue(row));
    const nextAuthor = row.author || row.submitted_by;
    originalAuthorRef.current = nextAuthor;
    setAuthorInput(nextAuthor);
    const nextTags = normalizePuzzleMotifTags(row.tags);
    originalTagsRef.current = nextTags;
    setTags(nextTags);
    setComplexityBonus(true);
    setExplanationBonus(false);
    setGreatExplanationBonus(false);
    setSelectedId(row.id);
    setRejection(null);
    setMessage("");
    setError("");
  };

  const reviewChanges = () => {
    const author = authorInput.trim();
    if (!author) throw new Error("Enter an author.");
    return { ...validatePuzzleSubmission(value), author, tags };
  };

  const saveEdits = async () => {
    if (!selected) return;
    setSaving(true);
    setError("");
    try {
      const saved = await updateQueuedPuzzle(
        selected.id,
        reviewChanges(),
        selected.review_revision ?? 0,
      );
      const row = { ...saved, next_puzzle_id: selected.next_puzzle_id };
      setQueue((rows) => rows.map((item) => (item.id === row.id ? row : item)));
      resetValueHistory(queueRowValue(row));
      originalAuthorRef.current = row.author || row.submitted_by;
      setAuthorInput(originalAuthorRef.current);
      originalTagsRef.current = normalizePuzzleMotifTags(row.tags);
      setTags(originalTagsRef.current);
      setMessage("Review edits saved.");
    } catch (saveError) {
      setError(getErrorMessage(saveError, "Unable to save edits."));
    } finally {
      setSaving(false);
    }
  };

  const approve = async (): Promise<void> => {
    if (!selected) return;
    const requestedPuzzleId = Number(puzzleIdInput);
    if (!Number.isSafeInteger(requestedPuzzleId) || requestedPuzzleId < 1) {
      setError("Puzzle ID must be a positive integer.");
      return;
    }
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const puzzleId = await approveQueuedPuzzle(
        selected.id,
        requestedPuzzleId,
        {
          complexity: complexityBonus,
          explanation: explanationBonus,
          greatExplanation: awardGreatExplanation,
        },
        { revision: selected.review_revision ?? 0, changes: reviewChanges() },
      );
      const nextPuzzleId = puzzleId + 1;
      const nextQueue = queue
        .filter((row) => row.id !== selectedId)
        .map((row) => ({ ...row, next_puzzle_id: nextPuzzleId }));
      setQueue(nextQueue);
      setPuzzleIdInput(String(nextPuzzleId));
      const next = nextQueue[0];
      if (next) {
        selectQueuedPuzzle(next);
      } else {
        setSelectedId(null);
        setPuzzleIdInput("");
        setAuthorInput("");
        setTags([]);
      }
      setMessage(`Approved and added as puzzle #${puzzleId}.`);
    } catch (approveError) {
      setError(getErrorMessage(approveError, "Unable to approve puzzle."));
    } finally {
      setSaving(false);
    }
  };

  const reject = async (): Promise<void> => {
    if (!selected || rejection === null || (!adminSubmission && !rejection.trim())) return;

    setSaving(true);
    setMessage("");
    setError("");
    try {
      await rejectQueuedPuzzle(selected.id, rejection, selected.review_revision ?? 0);
      setRejection(null);
      const nextQueue = queue.filter((row) => row.id !== selectedId);
      setQueue(nextQueue);
      const next = nextQueue[0];
      if (next) {
        selectQueuedPuzzle(next);
      } else {
        setSelectedId(null);
        setPuzzleIdInput("");
        setAuthorInput("");
        setTags([]);
      }
      setMessage(
        rejection.trim() ? "Puzzle rejected. The submitter has been notified." : "Puzzle rejected.",
      );
    } catch (rejectError) {
      setError(getErrorMessage(rejectError, "Unable to reject puzzle."));
    } finally {
      setSaving(false);
    }
  };

  if (loadingQueue && queue.length === 0) {
    return <RouteLoadingFallback />;
  }

  const selected = queue.find((row) => row.id === selectedId) ?? null;
  const adminSubmission = selected?.submitted_by === "admin";
  return (
    <section className="puzzleQueuePage">
      <Seo title="Puzzle review queue" description="Review submitted atomic chess puzzles." />
      <header className="puzzleQueueHeader puzzleAdminHeader">
        <h1>Puzzle review queue</h1>
        {owner && (
          <div className="puzzleReviewHeaderActions">
            <button
              type="button"
              className="queueSecondaryButton"
              disabled={saving}
              onClick={() => setShowHistory(!showHistory)}
            >
              {showHistory ? "Review queue" : "Review history"}
            </button>
            <Link className="queueSecondaryButton" to="/puzzles/recent">
              Recent puzzles
            </Link>
          </div>
        )}
      </header>
      {showHistory ? (
        <PuzzleQueueHistory />
      ) : (
        <div className="puzzleReviewLayout">
          <aside className="puzzleQueueList" aria-label="Pending submissions">
            {queue.map((row) => (
              <button
                key={row.id}
                type="button"
                className={row.id === selectedId ? "active" : ""}
                onClick={() => selectQueuedPuzzle(row)}
                disabled={saving}
              >
                <strong>
                  {`Puzzle ${row.id === selectedId && puzzleIdInput ? puzzleIdInput : row.next_puzzle_id}`}
                </strong>
                <small>{new Date(row.created_at).toLocaleDateString()}</small>
              </button>
            ))}
          </aside>

          <div className="puzzleReviewEditor">
            {selected ? (
              <>
                <div className="puzzleReviewMeta">
                  <span>{new Date(selected.created_at).toLocaleString()}</span>
                  {selected.game_id && selected.match_id ? (
                    <Link to="/game/$gameId" params={{ gameId: selected.game_id }} target="_blank">
                      View source game
                    </Link>
                  ) : selected.game_id && /^[A-Za-z0-9]{8}$/.test(selected.game_id) ? (
                    <a
                      href={`https://lichess.org/${selected.game_id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View source game
                    </a>
                  ) : null}
                </div>
                <PuzzleEditor
                  busy={saving}
                  beforeActions={<PuzzleStartingFenWarning fen={value.fen} />}
                  value={value}
                  onChange={changeValue}
                  resetKey={`${selected.id}-${editorRevision}`}
                  allowSolutionEditing
                  showAnalysisEngine
                  showExplanation={false}
                  showSolutionPgnField={false}
                  boardFooter={
                    <>
                      <div className="puzzleReviewBoardExplanation">
                        <span>Explanation</span>
                        <CommentEditor
                          aria-label="Explanation"
                          maxLength={5000}
                          value={value.explanation}
                          onValueChange={(explanation) => changeValue({ ...value, explanation })}
                        />
                      </div>
                      <div className="puzzleReviewHistory" aria-label="Edit history">
                        <button
                          type="button"
                          aria-label="Undo"
                          title="Undo"
                          disabled={valueHistory.past.length === 0}
                          onClick={undoValue}
                        >
                          <FontAwesomeIcon icon={faRotateLeft} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Redo"
                          title="Redo"
                          disabled={valueHistory.future.length === 0}
                          onClick={redoValue}
                        >
                          <FontAwesomeIcon icon={faRotateRight} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="reset"
                          disabled={
                            JSON.stringify(value) === JSON.stringify(originalValueRef.current) &&
                            authorInput === originalAuthorRef.current &&
                            JSON.stringify(tags) === JSON.stringify(originalTagsRef.current)
                          }
                          onClick={resetValue}
                        >
                          <FontAwesomeIcon icon={faClockRotateLeft} aria-hidden="true" />
                          Reset
                        </button>
                      </div>
                    </>
                  }
                  additionalMetadata={
                    <>
                      <div className="puzzleReviewFields">
                        <label className="puzzleReviewField">
                          <span>Author</span>
                          <input
                            type="text"
                            value={authorInput}
                            onChange={(event) => setAuthorInput(event.target.value)}
                          />
                        </label>
                        <label className="puzzleReviewField">
                          <span>Puzzle ID</span>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={puzzleIdInput}
                            readOnly={!owner}
                            onChange={(event) => setPuzzleIdInput(event.target.value)}
                          />
                        </label>
                      </div>
                      <PuzzleMotifsPanel
                        key={`${selected.id}-${editorRevision}-tags`}
                        visible
                        tags={tags}
                        canManage={!saving}
                        onUpdate={setTags}
                      />
                    </>
                  }
                />
                {error ? <p className="queueMessage error">{error}</p> : null}
                <div className="puzzleReviewDecisionRow">
                  <fieldset className="puzzleReviewBonuses">
                    <legend>Bonuses beyond the +{PUZZLE_CREATION_REWARDS.base} base reward</legend>
                    <div className="puzzleReviewBonusOptions">
                      <label>
                        <input
                          type="checkbox"
                          checked={complexityBonus}
                          onChange={(event) => setComplexityBonus(event.target.checked)}
                        />
                        <span>+{PUZZLE_CREATION_REWARDS.complexity} Not overly simplistic</span>
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={explanationBonus}
                          onChange={(event) => setExplanationBonus(event.target.checked)}
                        />
                        <span>+{PUZZLE_CREATION_REWARDS.explanation} Explanation</span>
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={awardGreatExplanation}
                          disabled={!hasExplanation}
                          onChange={(event) => setGreatExplanationBonus(event.target.checked)}
                        />
                        <span>+{PUZZLE_CREATION_REWARDS.greatExplanation} Great explanation</span>
                      </label>
                    </div>
                    <output>
                      Total +
                      {PUZZLE_CREATION_REWARDS.base +
                        (complexityBonus ? PUZZLE_CREATION_REWARDS.complexity : 0) +
                        (explanationBonus ? PUZZLE_CREATION_REWARDS.explanation : 0) +
                        (awardGreatExplanation ? PUZZLE_CREATION_REWARDS.greatExplanation : 0)}
                    </output>
                  </fieldset>
                  <div className="puzzleReviewActions">
                    <button
                      type="button"
                      className="queueDangerButton puzzleReviewRejectButton"
                      disabled={saving}
                      onClick={() => setRejection("")}
                    >
                      <FontAwesomeIcon icon={faXmark} aria-hidden="true" />
                      Reject
                    </button>
                    <button
                      type="button"
                      className="queueSecondaryButton"
                      disabled={saving || rejection !== null}
                      onClick={() => void saveEdits()}
                    >
                      Save edits
                    </button>
                    <button
                      type="button"
                      disabled={saving || rejection !== null}
                      className="queuePrimaryButton puzzleReviewApproveButton"
                      onClick={() => void approve()}
                    >
                      <FontAwesomeIcon icon={faCheck} aria-hidden="true" />
                      {saving ? "Working…" : "Approve"}
                    </button>
                  </div>
                  {rejection !== null && (
                    <div className="puzzleReviewRejection">
                      <label htmlFor="review-rejection">
                        {adminSubmission
                          ? "Rejection comment (optional)"
                          : "Rejection comment (sent to submitter)"}
                      </label>
                      <textarea
                        id="review-rejection"
                        rows={4}
                        maxLength={2000}
                        value={rejection}
                        onChange={(event) => setRejection(event.target.value)}
                        disabled={saving}
                      />
                      <div className="puzzleReviewActions">
                        <button
                          type="button"
                          className="queueSecondaryButton"
                          disabled={saving}
                          onClick={() => setRejection(null)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="queueDangerButton"
                          disabled={saving || (!adminSubmission && !rejection.trim())}
                          onClick={() => void reject()}
                        >
                          Confirm rejection
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : null}
            {!selected && error ? <p className="queueMessage error">{error}</p> : null}
            {message || (!loadingQueue && queue.length === 0) ? (
              <p className="queueMessage success">
                {message}
                {!loadingQueue && queue.length === 0 ? (
                  <>{message ? " " : ""}The queue is clear.</>
                ) : null}
              </p>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
};
