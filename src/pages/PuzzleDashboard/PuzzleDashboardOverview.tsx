import type { UseQueryResult } from "@tanstack/react-query";
import { lazy, Suspense, useMemo } from "react";

import type { PuzzleProgressRow } from "../../lib/supabase/puzzleProgress";
import type { PuzzleRatingEvent, PuzzleUserRating } from "../../lib/supabase/puzzleUserRatings";

const PuzzleRatingGraph = lazy(() =>
  import("./PuzzleRatingGraph").then(({ PuzzleRatingGraph }) => ({ default: PuzzleRatingGraph })),
);

type OverviewProps = {
  username: string;
  createdCount: number | null;
  progress: UseQueryResult<PuzzleProgressRow[]>;
  rating: UseQueryResult<PuzzleUserRating | null>;
  history: UseQueryResult<PuzzleRatingEvent[]>;
};

const countRatedAttempts = (rows: PuzzleProgressRow[] = []) => {
  let total = 0;
  let correct = 0;
  for (const row of rows) {
    if (row.rated === false) continue;
    total += 1;
    if (row.puzzle_correct) correct += 1;
  }
  return { total, correct };
};

const RatingHistory = ({ username, history }: Pick<OverviewProps, "username" | "history">) => {
  if (history.isPending) {
    return (
      <p className="dashboardChartStatus" role="status">
        Loading puzzle ratings…
      </p>
    );
  }
  if (history.isError) {
    return (
      <div className="dashboardChartStatus" role="alert">
        <p>Could not load puzzle rating history.</p>
        <button
          type="button"
          className="puzzleDashboardActionLink puzzleDashboardActionButton"
          onClick={() => void history.refetch()}
        >
          Retry
        </button>
      </div>
    );
  }
  return (
    <Suspense
      fallback={
        <p className="dashboardChartStatus" role="status">
          Loading rating graph…
        </p>
      }
    >
      <PuzzleRatingGraph key={username} events={history.data} />
    </Suspense>
  );
};

export const PuzzleDashboardOverview = ({
  username,
  createdCount,
  progress,
  rating,
  history,
}: OverviewProps) => {
  const { total, correct } = useMemo(() => countRatedAttempts(progress.data), [progress.data]);
  const accuracy = total > 0 ? Math.round((correct / total) * 100) : null;
  const ratingText = rating.isSuccess ? (rating.data?.rating ?? 2000) : "—";
  const accuracyText = accuracy === null ? "—" : `${accuracy}%`;

  return (
    <div className="dashboardOverview">
      <section className="dashboardStats" aria-label="Puzzle dashboard summary">
        <article className="dashboardRatingSummary">
          <span className="dashboardOverviewLabel">Rating</span>
          <div className="dashboardRatingReading">
            <strong>{rating.isPending ? "…" : ratingText}</strong>
            {rating.isSuccess ? (
              <span title="Rating deviation">RD {rating.data?.ratingDeviation ?? 350}</span>
            ) : null}
          </div>
        </article>
        <article className="dashboardPerformanceSummary">
          <div className="dashboardPerformanceHeading">
            <span className="dashboardOverviewLabel">Accuracy</span>
            <strong>{progress.isPending ? "…" : accuracyText}</strong>
          </div>
          <div
            className="dashboardAccuracyTrack"
            role="progressbar"
            aria-label="Puzzle accuracy"
            aria-valuenow={accuracy ?? undefined}
          >
            <span style={{ width: `${accuracy ?? 0}%` }} />
          </div>
          <dl className="dashboardPerformanceBreakdown">
            <div>
              <dt>Attempts</dt>
              <dd>{progress.isPending ? "…" : total}</dd>
            </div>
            <div className="correct">
              <dt>Correct</dt>
              <dd>{progress.isPending ? "…" : correct}</dd>
            </div>
            <div className="incorrect">
              <dt>Missed</dt>
              <dd>{progress.isPending ? "…" : total - correct}</dd>
            </div>
          </dl>
        </article>
        <article className="dashboardCreatedSummary">
          <span className="dashboardOverviewLabel">Created</span>
          <strong>{createdCount ?? "…"}</strong>
        </article>
      </section>
      <div className="dashboardGraph">
        <RatingHistory username={username} history={history} />
      </div>
    </div>
  );
};
