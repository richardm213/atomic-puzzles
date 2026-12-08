import { useMemo, useState } from "react";

import { RatingChart, type RatingGraphRow } from "../../features/profile/RatingHistoryGraph";
import type { PuzzleRatingEvent } from "../../lib/supabase/puzzleUserRatings";

type RatingObservation = Pick<PuzzleRatingEvent, "attemptedAt" | "puzzleId" | "userRatingAfter">;

export const PuzzleRatingGraph = ({ events }: { events: readonly RatingObservation[] }) => {
  const [axis, setAxis] = useState<"time" | "attempts">("attempts");
  const rows = useMemo<RatingGraphRow[]>(
    () =>
      events.map((event) => ({
        monthDate: new Date(event.attemptedAt),
        monthKey: event.puzzleId,
        mode: "puzzle",
        rating: event.userRatingAfter,
      })),
    [events],
  );

  return (
    <section className="ratingHistory" aria-label="Puzzle rating history">
      <RatingChart
        key={axis}
        rows={rows}
        frequency={axis}
        axisControls={
          <div
            className="ratingGraphPeriods puzzleRatingAxes"
            role="group"
            aria-label="Puzzle rating graph axis"
          >
            <button type="button" aria-pressed={axis === "time"} onClick={() => setAxis("time")}>
              Time
            </button>
            <button
              type="button"
              aria-pressed={axis === "attempts"}
              onClick={() => setAxis("attempts")}
            >
              Attempts
            </button>
          </div>
        }
      />
    </section>
  );
};
