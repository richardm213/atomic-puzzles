import { render, within } from "@testing-library/react";

import { MonthlyAttemptsCalendar } from "./MonthlyAttemptsCalendar";

describe("MonthlyAttemptsCalendar", () => {
  const originalTimezone = process.env.TZ;

  afterEach(() => {
    process.env.TZ = originalTimezone;
    vi.useRealTimers();
  });

  it("groups attempts by their UTC date instead of the viewer's local date", () => {
    process.env.TZ = "America/Los_Angeles";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-15T12:00:00Z"));

    const { container } = render(
      <MonthlyAttemptsCalendar
        attempts={[
          {
            firstAttemptAt: "2026-10-02T06:30:00Z",
            firstAttemptDurationMs: null,
            puzzleCorrect: true,
          },
        ]}
      />,
    );

    const utcDay = container.querySelector('time[datetime="2026-10-02"]');
    expect(utcDay).not.toBeNull();
    expect(within(utcDay!.closest("td")!).getByText("1/1")).toBeVisible();
    expect(utcDay!.closest("td")).toHaveAttribute("data-accuracy-band", "high");
    expect(
      container.querySelector('time[datetime="2026-10-01"]')?.closest("td"),
    ).not.toHaveAttribute("data-accuracy-band");
  });

  it("shows median time and estimated performance in the day hover text", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-15T12:00:00Z"));

    const { container } = render(
      <MonthlyAttemptsCalendar
        attempts={[
          {
            firstAttemptAt: "2026-10-02T06:30:00Z",
            firstAttemptDurationMs: 10_000,
            puzzleCorrect: true,
            performancePuzzleRating: 1800,
          },
          {
            firstAttemptAt: "2026-10-02T18:30:00Z",
            firstAttemptDurationMs: 20_000,
            puzzleCorrect: false,
            performancePuzzleRating: 2000,
          },
        ]}
      />,
    );

    const day = container.querySelector('time[datetime="2026-10-02"]')?.closest("td");
    expect(day).toHaveAttribute("data-accuracy-band", "mid");
    expect(day).toHaveAttribute("title", "50% correct\nMedian 15s\nPerf 1900");
  });

  it("does not count unrated attempts", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-15T12:00:00Z"));

    const { container } = render(
      <MonthlyAttemptsCalendar
        attempts={[
          {
            firstAttemptAt: "2026-10-02T06:30:00Z",
            firstAttemptDurationMs: 10_000,
            puzzleCorrect: true,
            rated: true,
          },
          {
            firstAttemptAt: "2026-10-02T18:30:00Z",
            firstAttemptDurationMs: 20_000,
            puzzleCorrect: false,
            rated: false,
          },
        ]}
      />,
    );

    const day = container.querySelector('time[datetime="2026-10-02"]')?.closest("td");
    expect(within(day!).getByText("1/1")).toBeVisible();
    expect(day).toHaveAttribute("title", "100% correct\nMedian 10s");
  });
});
