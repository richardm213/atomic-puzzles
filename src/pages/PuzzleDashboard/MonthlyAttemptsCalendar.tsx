import { faChevronLeft, faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMemo, useState } from "react";

import { performanceFromScore } from "../../utils/performanceRating";

type CalendarAttempt = {
  firstAttemptAt: string;
  firstAttemptDurationMs: number | null;
  puzzleCorrect: boolean;
  performancePuzzleRating?: number | null;
  rated?: boolean;
};

type DayAttempts = {
  correct: number;
  durations: number[];
  total: number;
  puzzleRatingSum: number;
  knownRatings: number;
};

type CalendarDay = {
  date: Date;
  dateKey: string;
  isInMonth: boolean;
};

const startOfMonth = (date: Date): Date =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));

export const utcDateKey = (date: Date): string =>
  [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, "0"))
    .join("-");

const isSameMonth = (left: Date, right: Date): boolean =>
  left.getUTCFullYear() === right.getUTCFullYear() && left.getUTCMonth() === right.getUTCMonth();

const buildCalendarDays = (month: Date): CalendarDay[] => {
  const firstDay = startOfMonth(month);
  const daysInMonth = new Date(
    Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const visibleDayCount = firstDay.getUTCDay() + daysInMonth > 35 ? 42 : 35;
  const calendarStart = new Date(
    Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth(), 1 - firstDay.getUTCDay()),
  );

  return Array.from({ length: visibleDayCount }, (_, index) => {
    const date = new Date(
      Date.UTC(
        calendarStart.getUTCFullYear(),
        calendarStart.getUTCMonth(),
        calendarStart.getUTCDate() + index,
      ),
    );
    return { date, dateKey: utcDateKey(date), isInMonth: isSameMonth(date, month) };
  });
};

const monthFormatter = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const fullDateFormatter = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  year: "numeric",
});
const weekdayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
const accuracyBands = [
  { tone: "low", max: 49 },
  { tone: "mid", max: 74 },
  { tone: "high", max: 100 },
] as const;

const accuracyPercent = (correct: number, total: number): number =>
  total === 0 ? 0 : correct === total ? 100 : Math.min(99, Math.round((correct / total) * 100));

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;

  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 !== 0) return sorted[middle] ?? null;

  const lower = sorted[middle - 1];
  const upper = sorted[middle];
  return lower === undefined || upper === undefined ? null : (lower + upper) / 2;
};

const formatDuration = (milliseconds: number): string => {
  const totalSeconds = milliseconds / 1_000;
  if (totalSeconds < 60) {
    const roundedSeconds = Math.round(totalSeconds * 10) / 10;
    return `${roundedSeconds}s`;
  }

  const roundedSeconds = Math.round(totalSeconds);
  const minutes = Math.floor(roundedSeconds / 60);
  const seconds = roundedSeconds % 60;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
};

export const MonthlyAttemptsCalendar = ({ attempts }: { attempts: CalendarAttempt[] }) => {
  const today = useMemo(() => new Date(), []);
  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(today));
  const days = useMemo(() => buildCalendarDays(visibleMonth), [visibleMonth]);
  const weekdayLabels = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        weekdayFormatter.format(new Date(Date.UTC(2026, 7, 2 + index))),
      ),
    [],
  );
  const attemptsByDay = useMemo(() => {
    const counts = new Map<string, DayAttempts>();

    attempts.forEach((attempt) => {
      if (attempt.rated === false) return;

      const attemptedAt = new Date(attempt.firstAttemptAt);
      if (Number.isNaN(attemptedAt.getTime()) || !isSameMonth(attemptedAt, visibleMonth)) return;

      const key = utcDateKey(attemptedAt);
      const count = counts.get(key) ?? {
        correct: 0,
        durations: [],
        total: 0,
        puzzleRatingSum: 0,
        knownRatings: 0,
      };
      count.total += 1;
      if (attempt.puzzleCorrect) count.correct += 1;
      const rating = attempt.performancePuzzleRating;
      if (typeof rating === "number" && Number.isFinite(rating)) {
        count.puzzleRatingSum += rating;
        count.knownRatings += 1;
      }
      if (
        typeof attempt.firstAttemptDurationMs === "number" &&
        Number.isFinite(attempt.firstAttemptDurationMs) &&
        attempt.firstAttemptDurationMs >= 0
      ) {
        count.durations.push(attempt.firstAttemptDurationMs);
      }
      counts.set(key, count);
    });

    return counts;
  }, [attempts, visibleMonth]);
  const monthSummary = useMemo(
    () =>
      [...attemptsByDay.values()].reduce(
        (summary, day) => ({
          correct: summary.correct + day.correct,
          total: summary.total + day.total,
        }),
        { correct: 0, total: 0 },
      ),
    [attemptsByDay],
  );
  const monthAccuracy = accuracyPercent(monthSummary.correct, monthSummary.total);
  const isCurrentMonth = isSameMonth(visibleMonth, today);
  const moveMonth = (offset: number): void => {
    setVisibleMonth(
      (current) => new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + offset, 1)),
    );
  };

  return (
    <section className="dashboardCalendar" aria-labelledby="dashboard-calendar-heading">
      <div className="dashboardCalendarHeading">
        <div className="dashboardCalendarTitle">
          <h3 id="dashboard-calendar-heading">{monthFormatter.format(visibleMonth)}</h3>
          <span>
            {monthSummary.total === 0
              ? "No attempts"
              : `${monthSummary.total} attempt${monthSummary.total === 1 ? "" : "s"} · ${monthAccuracy}% correct`}
          </span>
        </div>
        <div className="dashboardCalendarNavigation" aria-label="Calendar month">
          <button type="button" onClick={() => moveMonth(-1)} aria-label="Previous month">
            <FontAwesomeIcon icon={faChevronLeft} aria-hidden="true" />
          </button>
          {!isCurrentMonth ? (
            <button
              type="button"
              className="dashboardCalendarToday"
              onClick={() => setVisibleMonth(startOfMonth(today))}
            >
              Today
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => moveMonth(1)}
            aria-label="Next month"
            disabled={isCurrentMonth}
          >
            <FontAwesomeIcon icon={faChevronRight} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="dashboardCalendarLegend" aria-label="Accuracy color scale">
        <span>Correct</span>
        <ol>
          {accuracyBands.map((band, index) => (
            <li key={band.tone}>
              <i data-accuracy-band={band.tone} aria-hidden="true" />
              <span>
                {(accuracyBands[index - 1]?.max ?? -1) + 1}–{band.max}%
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="dashboardCalendarTableWrap">
        <table className="dashboardCalendarTable">
          <caption>
            Daily puzzle attempts grouped by UTC day for {monthFormatter.format(visibleMonth)}
          </caption>
          <thead>
            <tr>
              {weekdayLabels.map((weekday) => (
                <th key={weekday} scope="col">
                  {weekday}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: days.length / 7 }, (_, weekIndex) => (
              <tr key={weekIndex}>
                {days.slice(weekIndex * 7, weekIndex * 7 + 7).map((day) => {
                  const count = attemptsByDay.get(day.dateKey);
                  const accuracy = count ? accuracyPercent(count.correct, count.total) : undefined;
                  const band =
                    accuracy === undefined
                      ? undefined
                      : accuracyBands.find(({ max }) => accuracy <= max)?.tone;
                  const medianDuration = count ? median(count.durations) : null;
                  const medianDurationLabel =
                    medianDuration === null ? null : formatDuration(medianDuration);
                  const performance =
                    count && count.knownRatings === count.total
                      ? performanceFromScore(
                          count.puzzleRatingSum / count.total,
                          count.correct,
                          count.total,
                        )
                      : null;
                  const performanceLabel = performance === null ? "" : `Perf ${performance}`;
                  const hoverDetails =
                    accuracy !== undefined
                      ? [
                          `${accuracy}% correct`,
                          medianDurationLabel ? `Median ${medianDurationLabel}` : "",
                          performanceLabel,
                        ]
                          .filter(Boolean)
                          .join("\n")
                      : undefined;
                  return (
                    <td
                      key={day.dateKey}
                      className={day.isInMonth ? undefined : "outsideMonth"}
                      data-accuracy-band={band}
                      title={hoverDetails}
                    >
                      {day.isInMonth ? (
                        <>
                          <time dateTime={day.dateKey}>{day.date.getUTCDate()}</time>
                          {count ? (
                            <span className="dashboardCalendarDayScore">
                              <strong>
                                {count.correct}/{count.total}
                              </strong>
                              <small>{accuracy}% correct</small>
                            </span>
                          ) : null}
                          <span className="dashboardCalendarDateLabel">
                            {fullDateFormatter.format(day.date)}
                            {medianDurationLabel ? `, median time ${medianDurationLabel}` : ""}
                            {performance === null ? "" : `, estimated performance ${performance}`}
                          </span>
                        </>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
