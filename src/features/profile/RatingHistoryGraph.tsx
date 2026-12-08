import "./RatingHistoryGraph.css";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { isMode, type Mode, modeLabels, publicModeOptions } from "../../constants/matches";
import { useAppSettings } from "../../context/AppSettings";
import { usePersistedState } from "../../hooks/usePersistedState";
import {
  type MonthRank,
  useMonthRanksQuery,
  useWeeklyRatingsQuery,
} from "../../hooks/usePlayerProfileData";
import { toggleArrayValue } from "../../utils/arrays";
import { RatingRangeSlider } from "./RatingRangeSlider";

type GraphMode = Mode | "puzzle";
export type RatingGraphRow = Pick<MonthRank, "monthDate" | "monthKey" | "rating"> & {
  mode: GraphMode;
};
type GraphFrequency = "monthly" | "weekly" | "time" | "attempts";
const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * 24 * 60 * 60 * 1000;
const SUNDAY = Date.UTC(1970, 0, 4);
export const weekIndex = (date: Date) =>
  Math.ceil(
    (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - SUNDAY) / WEEK,
  );
const weekDate = (index: number) => new Date(SUNDAY + index * WEEK);
const weekValue = (index: number) => weekDate(index).toISOString().slice(0, 10);
const weekLabel = (index: number) =>
  weekDate(index).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
const puzzleDateValue = (time: number) => new Date(time).toISOString().slice(0, 10);
const puzzleDateLabel = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
}).format;
const puzzleTimeLabel = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
}).format;
const puzzleClockLabel = new Intl.DateTimeFormat("en-US", {
  timeStyle: "short",
  timeZone: "UTC",
}).format;
const seriesLabel = (mode: GraphMode) => (mode === "puzzle" ? "Puzzle rating" : modeLabels[mode]);
export const weeklyPeriodStart = (period: RatingPeriod, first: number, last: number) => {
  if (period === "All") return first;
  const end = weekDate(last);
  const start = new Date(
    Date.UTC(
      end.getUTCFullYear(),
      end.getUTCMonth() - { "1Y": 12, "2Y": 24, "5Y": 60 }[period],
      end.getUTCDate(),
    ),
  );
  return Math.max(first, weekIndex(start));
};
const modes = publicModeOptions.filter((mode) => mode !== "wolfrandom");
const puzzleModes = ["puzzle"] as const;
const periods = ["1Y", "2Y", "5Y", "All"] as const;
const attemptPeriods = ["All"] as const;
export type RatingPeriod = (typeof periods)[number];
const monthIndex = (date: Date) => date.getUTCFullYear() * 12 + date.getUTCMonth();
const monthDate = (index: number) => new Date(Date.UTC(Math.floor(index / 12), index % 12, 1));
const monthValue = (index: number) => monthDate(index).toISOString().slice(0, 7);
const monthLabel = (index: number) =>
  monthDate(index).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

// Lines connect recorded observations; missing periods do not get invented ratings.
export const ratingPeriodStart = (period: RatingPeriod, first: number, last: number) =>
  Math.max(first, period === "All" ? first : last - { "1Y": 12, "2Y": 24, "5Y": 60 }[period]);

export const ratingGraphRows = (rows: RatingGraphRow[], series: readonly GraphMode[] = modes) =>
  rows
    .filter(
      (row) =>
        series.includes(row.mode) &&
        row.rating !== null &&
        Number.isFinite(row.rating) &&
        Number.isFinite(row.monthDate.getTime()),
    )
    .sort((a, b) => a.monthDate.getTime() - b.monthDate.getTime());

// Fit the visible observations, rather than padding out a fixed number of intervals.
export const ratingGraphScale = (ratings: number[]) => {
  if (!ratings.length) return { low: 0, high: 100, ticks: [0, 20, 40, 60, 80, 100] };
  const min = Math.min(...ratings);
  const max = Math.max(...ratings);
  const padding = Math.max(20, (max - min) * 0.05);
  const step = Math.max(50, Math.ceil((max - min + padding * 2) / 5 / 50) * 50);
  const low = Math.floor((min - padding) / step) * step;
  // Grid intervals must not inflate the ceiling; each selected range gets only
  // its own small margin above the highest visible observation.
  const high = max + padding;
  const ticks = Array.from(
    { length: Math.floor((high - low) / step) + 1 },
    (_, i) => low + i * step,
  );
  return { low, high, ticks };
};

export const RatingHistoryGraph = ({ username }: { username: string }) => {
  const { ratingGraphFrequency: frequency } = useAppSettings();
  const monthly = useMonthRanksQuery(username, frequency === "monthly");
  const weekly = useWeeklyRatingsQuery(username, frequency === "weekly");
  const query = frequency === "weekly" ? weekly : monthly;
  const rows: RatingGraphRow[] =
    frequency === "weekly"
      ? (weekly.data ?? []).flatMap((row) =>
          row.games > 0 && isMode(row.tc)
            ? [
                {
                  monthDate: new Date(row.week + "T00:00:00Z"),
                  monthKey: row.week,
                  mode: row.tc,
                  rating: row.rating,
                },
              ]
            : [],
        )
      : (monthly.data ?? []);
  return (
    <section
      id="profile-rating-graph"
      className="ratingHistory"
      aria-label={frequency === "weekly" ? "Weekly rating graph" : "Monthly rating graph"}
    >
      {query.isPending ? (
        <p role="status">Loading {frequency} ratings…</p>
      ) : query.isError ? (
        <div role="alert">
          <p>Could not load rating history.</p>
          <button type="button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      ) : (
        <RatingChart key={frequency} rows={rows} frequency={frequency} />
      )}
    </section>
  );
};

export const RatingChart = ({
  rows,
  frequency = "monthly",
  axisControls,
}: {
  rows: RatingGraphRow[];
  frequency?: GraphFrequency;
  axisControls?: ReactNode;
}) => {
  const weekly = frequency === "weekly";
  const attempts = frequency === "attempts";
  const puzzleTime = frequency === "time";
  const puzzle = puzzleTime || attempts;
  const series: readonly GraphMode[] = puzzle ? puzzleModes : modes;
  const data = useMemo(
    () =>
      ratingGraphRows(rows, series).map((row, ordinal) => ({
        ...row,
        index: attempts
          ? ordinal + 1
          : puzzleTime
            ? row.monthDate.getTime()
            : (weekly ? weekIndex : monthIndex)(row.monthDate),
      })),
    [rows, series, attempts, puzzleTime, weekly],
  );
  const first = data[0]?.index ?? 0;
  const last = data.length
    ? Math.max(data[data.length - 1]!.index, weekly ? weekIndex(new Date()) : 0)
    : 0;
  const formatAttempt = (index: number) => `Attempt ${index}`;
  const sameDay = puzzleTime && puzzleDateValue(first) === puzzleDateValue(last);
  const dateLabel = attempts
    ? formatAttempt
    : puzzleTime
      ? sameDay
        ? puzzleTimeLabel
        : puzzleDateLabel
      : weekly
        ? weekLabel
        : monthLabel;
  const detailLabel = puzzleTime ? puzzleTimeLabel : dateLabel;
  const dateValue = puzzleTime ? puzzleDateValue : weekly ? weekValue : monthValue;
  const chartLabel = puzzle
    ? attempts
      ? "Puzzle ratings by attempt"
      : "Puzzle ratings over time"
    : weekly
      ? "Weekly ratings"
      : "Monthly leaderboard ratings";
  const storagePrefix = puzzle ? `puzzles.ratingGraph.${frequency}` : "profile.ratingGraph";
  const [period, setPeriod] = usePersistedState<RatingPeriod | "Custom">(
    `${storagePrefix}.period`,
    z.enum([...periods, "Custom"]),
    "All",
  );
  const [custom, setCustom] = usePersistedState<[number, number]>(
    `${storagePrefix}.${weekly ? "weeklyRange" : "range"}`,
    z.tuple([z.number().int(), z.number().int()]),
    [first, last],
  );
  const {
    ratingGraphDots,
    showRatingGraphLines: showLines,
    hiddenRatingGraphModes: hidden,
    setHiddenRatingGraphModes: setHidden,
  } = useAppSettings();
  const [inspected, setInspected] = useState<number | null>(null);
  const [tooltipVisible, setTooltipVisible] = useState(false);
  useEffect(() => {
    if (!tooltipVisible) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTooltipVisible(false);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [tooltipVisible]);
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(280, entry?.contentRect.width ?? 800)),
    );
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [data.length]);
  if (!data.length)
    return (
      <p>
        {puzzle ? "No rated puzzle attempts yet." : `No ${chartLabel.toLowerCase()} available.`}
      </p>
    );
  const from =
    period === "Custom"
      ? Math.max(first, Math.min(custom[0], last))
      : puzzleTime && period !== "All"
        ? Math.max(first, last - { "1Y": 365, "2Y": 730, "5Y": 1825 }[period] * DAY)
        : (weekly ? weeklyPeriodStart : ratingPeriodStart)(period, first, last);
  const to = period === "Custom" ? Math.max(from, Math.min(custom[1], last)) : last;
  const position = Math.max(from, Math.min(inspected ?? to, to));
  const pointsByMode = new Map<GraphMode, typeof data>();
  for (const row of data) {
    if (row.index < from || row.index > to) continue;
    const points = pointsByMode.get(row.mode);
    if (points) points.push(row);
    else pointsByMode.set(row.mode, [row]);
  }
  const availableModes = series.filter((mode) => (pointsByMode.get(mode)?.length ?? 0) >= 2);
  const visibleModes = availableModes.filter((mode) => puzzle || !hidden.includes(mode));
  const visible = visibleModes.flatMap((mode) => pointsByMode.get(mode) ?? []);
  const nearest = puzzleTime
    ? visible.reduce<number | undefined>(
        (closest, row) =>
          closest === undefined || Math.abs(row.index - position) < Math.abs(closest - position)
            ? row.index
            : closest,
        undefined,
      )
    : undefined;
  const selected = nearest ?? position;
  const inspectedRatings = visibleModes.flatMap((mode) => {
    const row = visible.find((entry) => entry.mode === mode && entry.index === selected);
    return row ? [row] : [];
  });
  const ratings = visible.map((row) => row.rating as number);
  const { low, high, ticks: ratingTicks } = ratingGraphScale(ratings);
  const left = 48,
    right = width - 16,
    top = puzzle ? 14 : 20,
    bottom = puzzle ? (width < 500 ? 188 : 212) : width < 500 ? 220 : 240;
  // Keep 8px markers separated by at least 16px; zoom and viewport width
  // both affect density, so a short mobile range can differ from desktop.
  const showDots =
    ratingGraphDots === "show" ||
    (ratingGraphDots === "auto" &&
      ((!weekly && !puzzle) ||
        (right - left) / Math.max(1, puzzle ? visible.length - 1 : to - from) >= 24));
  const x = (month: number) =>
    from === to ? (left + right) / 2 : left + ((month - from) / (to - from)) * (right - left);
  const y = (rating: number) => bottom - ((rating - low) / (high - low)) * (bottom - top);
  const tickCount = width < 500 ? 3 : width < 760 ? 4 : 6;
  const tickLabel =
    puzzleTime && puzzleDateValue(from) === puzzleDateValue(to) ? puzzleClockLabel : dateLabel;
  const ticks = new Map<string, number>();
  for (let tick = 0; tick < tickCount; tick += 1) {
    const index = Math.round(from + ((to - from) * tick) / (tickCount - 1));
    const label = tickLabel(index);
    if (!ticks.has(label)) ticks.set(label, index);
  }
  const changeRangeMonth = (month: number, edge: 0 | 1) => {
    const bounded = Math.max(first, Math.min(last, month));
    setCustom(edge === 0 ? [Math.min(bounded, to), to] : [from, Math.max(bounded, from)]);
    setPeriod("Custom");
    setTooltipVisible(false);
  };
  const changeRange = (value: string, edge: 0 | 1) => {
    if (!(weekly || puzzleTime ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}$/).test(value)) return;
    const date = new Date(`${value}${weekly || puzzleTime ? "" : "-01"}T00:00:00Z`);
    if (!Number.isFinite(date.getTime())) return;
    changeRangeMonth(
      puzzleTime
        ? date.getTime() + (edge === 1 ? DAY - 1 : 0)
        : (weekly ? weekIndex : monthIndex)(date),
      edge,
    );
  };
  return (
    <>
      <div className="ratingGraphToolbar">
        {axisControls}
        {!attempts || period === "Custom" ? (
          <div className="ratingGraphPeriods" aria-label="Rating history time frame">
            {(attempts ? attemptPeriods : periods).map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={period === value}
                onClick={() => setPeriod(value)}
              >
                {value}
              </button>
            ))}
            {!attempts ? (
              <button
                type="button"
                aria-pressed={period === "Custom"}
                onClick={() => setPeriod("Custom")}
              >
                Custom
              </button>
            ) : null}
          </div>
        ) : null}
        {!puzzle && availableModes.length ? (
          <div className="ratingGraphLegend" aria-label="Rating series">
            {availableModes.map((mode) => (
              <button
                type="button"
                key={mode}
                className={`ratingSeries ${mode}`}
                aria-pressed={!hidden.includes(mode)}
                onClick={() => setHidden((current) => toggleArrayValue(current, mode))}
              >
                <span aria-hidden="true" />
                {seriesLabel(mode)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {!attempts && period === "Custom" ? (
        <div className="ratingGraphDates">
          <label>
            From
            <input
              type={weekly || puzzleTime ? "date" : "month"}
              aria-label={puzzleTime ? "From date" : weekly ? "From week" : "From month"}
              min={dateValue(first)}
              max={dateValue(to)}
              value={dateValue(from)}
              onChange={(event) => changeRange(event.target.value, 0)}
            />
          </label>
          <label>
            To
            <input
              type={weekly || puzzleTime ? "date" : "month"}
              aria-label={puzzleTime ? "To date" : weekly ? "To week" : "To month"}
              min={dateValue(from)}
              max={dateValue(last)}
              value={dateValue(to)}
              onChange={(event) => changeRange(event.target.value, 1)}
            />
          </label>
        </div>
      ) : null}
      <div ref={frame} className="ratingGraphPlot" onPointerLeave={() => setTooltipVisible(false)}>
        <svg
          viewBox={`0 0 ${width} ${bottom + 40}`}
          role="img"
          tabIndex={0}
          onFocus={() => setTooltipVisible(true)}
          onBlur={() => setTooltipVisible(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setTooltipVisible(false);
              return;
            }
            const selectedPoint = puzzleTime
              ? visible.findIndex((row) => row.index === selected)
              : -1;
            const next = {
              ArrowLeft: puzzleTime ? (visible[selectedPoint - 1]?.index ?? from) : selected - 1,
              ArrowRight: puzzleTime
                ? (visible.find((row) => row.index > selected)?.index ?? to)
                : selected + 1,
              Home: from,
              End: to,
            }[event.key];
            if (next !== undefined) {
              event.preventDefault();
              setInspected(Math.max(from, Math.min(to, next)));
              setTooltipVisible(true);
            }
          }}
          aria-label={`${chartLabel}, ${dateLabel(from)} to ${dateLabel(to)}. Focus the graph and use Left and Right arrow keys to read exact values.`}
          onPointerMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const pointerX = ((event.clientX - bounds.left) * width) / bounds.width;
            const pointerY = ((event.clientY - bounds.top) * (bottom + 40)) / bounds.height;
            if (pointerX < left || pointerX > right || pointerY < top || pointerY > bottom) {
              setTooltipVisible(false);
              return;
            }
            setTooltipVisible(true);
            setInspected(Math.round(from + ((pointerX - left) / (right - left)) * (to - from)));
          }}
        >
          <rect
            className="ratingPlotSurface"
            x={left}
            y={top}
            width={right - left}
            height={bottom - top}
            rx={8}
          />
          {ratingTicks.map((rating) => (
            <g key={rating}>
              <line className="ratingGrid" x1={left} x2={right} y1={y(rating)} y2={y(rating)} />
              <text x={left - 8} y={y(rating) + 4} textAnchor="end">
                {Math.round(rating)}
              </text>
            </g>
          ))}
          {[...ticks].map(([label, month]) => (
            <text
              key={month}
              x={x(month)}
              y={bottom + 28}
              textAnchor={month === from ? "start" : month === to ? "end" : "middle"}
            >
              {label}
            </text>
          ))}
          {tooltipVisible ? (
            <line className="ratingCursor" x1={x(selected)} x2={x(selected)} y1={top} y2={bottom} />
          ) : null}
          {visibleModes.map((mode) => {
            const points = pointsByMode.get(mode) ?? [];
            return (
              <g key={mode} className={`ratingSeries ${mode}`}>
                {showLines ? (
                  <path
                    className="ratingLine"
                    d={points
                      .map((row, i) => `${i ? "L" : "M"}${x(row.index)},${y(row.rating as number)}`)
                      .join(" ")}
                  />
                ) : null}
                {points
                  .filter(
                    (row) =>
                      ratingGraphDots !== "hide" &&
                      (showDots || (tooltipVisible && row.index === selected)),
                  )
                  .map((row) => (
                    <circle
                      key={row.monthKey}
                      className={
                        tooltipVisible && row.index === selected ? "isSelected" : undefined
                      }
                      cx={x(row.index)}
                      cy={y(row.rating as number)}
                      r={tooltipVisible && row.index === selected ? 6 : 4}
                    >
                      <title>
                        {detailLabel(row.index)}: {seriesLabel(mode)} {row.rating}
                      </title>
                    </circle>
                  ))}
              </g>
            );
          })}
        </svg>
        {tooltipVisible && inspectedRatings.length > 0 ? (
          <div
            className="ratingGraphTooltip"
            role="tooltip"
            aria-live="polite"
            style={{
              left: Math.max(
                8,
                Math.min(width - 184, x(selected) + (x(selected) > width / 2 ? -184 : 16)),
              ),
            }}
          >
            <strong>{detailLabel(selected)}</strong>
            {inspectedRatings.map((row) => (
              <div key={row.mode} className={`ratingTooltipRow ratingSeries ${row.mode}`}>
                <span>
                  <i aria-hidden="true" />
                  {seriesLabel(row.mode)}
                </span>
                <b>{row.rating?.toLocaleString("en-US", { maximumFractionDigits: 1 })}</b>
              </div>
            ))}
          </div>
        ) : null}
        {!visible.length ? (
          <p className="ratingGraphEmpty">
            {puzzle
              ? "At least two rated attempts are needed in this range."
              : availableModes.length > 0
                ? "Select a time control to show its ratings."
                : `No time control has two ${frequency} ratings in this range.`}
          </p>
        ) : null}
      </div>
      <RatingRangeSlider
        min={first}
        max={last}
        from={from}
        to={to}
        formatMonth={dateLabel}
        onChange={changeRangeMonth}
        label={attempts ? "Rating history attempt range" : undefined}
        step={puzzleTime ? Math.max(1, Math.min(DAY, Math.round((last - first) / 20))) : undefined}
      />
    </>
  );
};
