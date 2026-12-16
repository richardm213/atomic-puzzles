import { describe, expect, it } from "vitest";

import { formatGameClock } from "./gameClock";

describe("the game clock display", () => {
  it("starts showing tenths only when the clock falls below ten seconds", () => {
    expect(formatGameClock(45_600, true)).toBe("00:45");
    expect(formatGameClock(10_000, true)).toBe("00:10");
    expect(formatGameClock(9_999, true)).toBe("00:09.9");
  });

  it("shows hundredths for stopped clocks below one second", () => {
    expect(formatGameClock(950, true)).toBe("00:00.9");
    expect(formatGameClock(950)).toBe("00:00.95");
    expect(formatGameClock(-10)).toBe("00:00.00");
  });

  it("adds an hours field when needed", () => {
    expect(formatGameClock(3_601_950)).toBe("01:00:01");
  });
});
