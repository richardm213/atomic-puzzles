import "./PuzzleQueueHistory.css";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  fetchPuzzleReviewHistory,
  fetchPuzzleReviewers,
  setPuzzleReviewer,
  type PuzzleReviewEvent,
  type PuzzleReviewer,
} from "../../lib/supabase/puzzleQueue";
import { getErrorMessage } from "../../utils/errors";

const fields = [
  ["fen", "Starting position"],
  ["solution", "Solution"],
  ["explanation", "Explanation"],
  ["author", "Author"],
  ["tags", "Tags"],
  ["white_player", "White"],
  ["black_player", "Black"],
  ["event", "Event"],
  ["event_name", "Event name"],
  ["event_date", "Event date"],
  ["opa_style", "OPA style"],
  ["game_id", "Game"],
  ["match_id", "Match"],
  ["game_initial_fen", "Game starting position"],
  ["position_moves", "Lead-up moves"],
  ["game_moves", "Game moves"],
] as const;

const display = (value: unknown): string => {
  if (value == null || value === "") return "—";
  if (Array.isArray(value)) return value.join(" ") || "—";
  return typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
};

const ReviewDiff = ({
  before,
  after,
}: {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}) => {
  const changed = fields.filter(([key]) => display(before[key]) !== display(after[key]));
  return changed.length ? (
    <div className="reviewDiff">
      {changed.map(([key, label]) => (
        <div key={key}>
          <strong>{label}</strong>
          <div className="reviewDiffValues">
            <div>
              <small>Before</small>
              <pre>{display(before[key])}</pre>
            </div>
            <div>
              <small>After</small>
              <pre>{display(after[key])}</pre>
            </div>
          </div>
        </div>
      ))}
    </div>
  ) : (
    <p>No changes to puzzle content.</p>
  );
};

const actionLabels = { edit: "Edited", approve: "Approved", reject: "Rejected" };

export const PuzzleQueueHistory = () => {
  const [events, setEvents] = useState<PuzzleReviewEvent[]>([]);
  const [reviewers, setReviewers] = useState<PuzzleReviewer[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetchPuzzleReviewHistory(), fetchPuzzleReviewers()])
      .then(([history, access]) => {
        if (cancelled) return;
        setEvents(history.events);
        setCursor(history.nextCursor);
        setReviewers(access.reviewers);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, "Unable to load review history."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const changeAccess = async (name: string, enabled: boolean) => {
    setSaving(true);
    setError("");
    try {
      const result = await setPuzzleReviewer(name, enabled);
      setReviewers(result.reviewers);
      if (enabled) setUsername("");
    } catch (err) {
      setError(getErrorMessage(err, "Unable to update reviewer access."));
    } finally {
      setSaving(false);
    }
  };

  const loadMore = async () => {
    if (cursor === null) return;
    setLoading(true);
    setError("");
    try {
      const result = await fetchPuzzleReviewHistory(cursor);
      setEvents((previous) => [...previous, ...result.events]);
      setCursor(result.nextCursor);
    } catch (err) {
      setError(getErrorMessage(err, "Unable to load review history."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="puzzleQueueAudit">
      <section className="reviewHistoryPanel">
        <h2>Reviewers</h2>
        <p>Reviewers can edit, approve and reject queued submissions.</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void changeAccess(username, true);
          }}
          className="reviewerGrant"
        >
          <input
            aria-label="Reviewer username"
            placeholder="Username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            required
            maxLength={100}
          />
          <button
            type="submit"
            className="queuePrimaryButton"
            disabled={saving || !username.trim()}
          >
            Grant access
          </button>
        </form>
        {reviewers.length === 0 && <p>No delegated reviewers.</p>}
        {reviewers.map((reviewer) => (
          <div className="reviewerRow" key={reviewer.username}>
            <strong>{reviewer.username}</strong>
            <button
              type="button"
              className="queueSecondaryButton"
              disabled={saving}
              onClick={() => void changeAccess(reviewer.username, false)}
            >
              Revoke access
            </button>
          </div>
        ))}
      </section>
      <section className="reviewHistoryPanel">
        <h2>Review history</h2>
        {error && (
          <p className="queueMessage error" role="alert">
            {error}
          </p>
        )}
        {events.map((event) => {
          const original = event.original.original;
          const final = event.after_data ?? event.before_data;
          return (
            <article key={event.id} className="reviewHistoryEvent">
              <div className="reviewEventHeading">
                <strong>
                  {event.reviewer} · {actionLabels[event.action]}
                </strong>
                <time dateTime={event.created_at}>
                  {new Date(event.created_at).toLocaleString()}
                </time>
              </div>
              <p>
                Submission #{event.queue_id} · {display(original.submitted_by)}
                {event.puzzle_id != null && (
                  <>
                    {" "}
                    ·{" "}
                    <Link
                      to="/puzzles/recent/{-$puzzleId}"
                      params={{ puzzleId: String(event.puzzle_id) }}
                    >
                      Puzzle #{event.puzzle_id}
                    </Link>
                  </>
                )}
              </p>
              {event.comment && <p className="reviewComment">{event.comment}</p>}
              {event.bonuses && (
                <p>
                  Bonuses:{" "}
                  {Object.entries(event.bonuses)
                    .filter(([, enabled]) => enabled)
                    .map(([key]) => (key === "greatExplanation" ? "Great explanation" : key))
                    .join(", ") || "None"}
                </p>
              )}
              <details>
                <summary>
                  {event.action === "edit" ? "Changes in this edit" : "Changes from submission"}
                </summary>
                {event.original.existing_submission && (
                  <p>Original captured when history was enabled.</p>
                )}
                <ReviewDiff
                  before={event.action === "edit" ? event.before_data : original}
                  after={final}
                />
              </details>
              <details>
                <summary>Original submission</summary>
                <div className="reviewOriginalFields">
                  {fields
                    .filter(([key]) => display(original[key]) !== "—")
                    .map(([key, label]) => (
                      <div key={key}>
                        <strong>{label}</strong>
                        <pre>{display(original[key])}</pre>
                      </div>
                    ))}
                </div>
              </details>
            </article>
          );
        })}
        {loading && <p>Loading review history…</p>}
        {!loading && events.length === 0 && <p>No review decisions recorded yet.</p>}
        {cursor !== null && (
          <button
            type="button"
            className="queueSecondaryButton"
            disabled={loading}
            onClick={() => void loadMore()}
          >
            Load more
          </button>
        )}
      </section>
    </div>
  );
};
