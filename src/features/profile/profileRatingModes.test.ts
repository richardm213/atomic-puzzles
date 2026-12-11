import { describe, expect, it } from "vitest";

import { createModeRecord, type Mode } from "../../constants/matches";
import type { RatingDisplayByMode } from "../../hooks/usePlayerProfileData";
import { getVisibleProfileRatingModes } from "./profileRatingModes";

const ratings = (games: Partial<Record<Mode, number>>): RatingDisplayByMode =>
  createModeRecord((mode) => ({
    currentRating: 2100,
    peakRating: 2200,
    peakDate: "2026-01-01",
    currentRd: 40,
    gamesPlayed: games[mode] ?? 0,
    rank: null,
    topWins: [],
  }));

describe("getVisibleProfileRatingModes", () => {
  it("uses the highest-volume remaining optional pool for the fourth row", () => {
    expect(
      getVisibleProfileRatingModes(
        ratings({ blitz: 100, bullet: 190, hyperbullet: 80, rapid: 30, atomic960: 50 }),
      ),
    ).toEqual(["blitz", "bullet", "rapid", "atomic960"]);
  });

  it("automatically shows Hyper when it has the most clock-weighted play", () => {
    expect(
      getVisibleProfileRatingModes(
        ratings({ blitz: 100, bullet: 200, hyperbullet: 1200, rapid: 25, atomic960: 2 }),
      ),
    ).toEqual(["blitz", "bullet", "hyperbullet", "rapid"]);
  });

  it.each([
    ["hyperbullet", 2],
    ["bullet", 4],
    ["blitz", 12],
    ["wolfrandom", 12],
    ["atomic960", 12],
    ["rapid", 24],
  ] as const)("requires %s activity times %i for Ultra to qualify automatically", (mode, ratio) => {
    const opponentGames = 400;
    const threshold = opponentGames * ratio;
    expect(
      getVisibleProfileRatingModes(ratings({ [mode]: opponentGames, ultrabullet: threshold - 1 })),
    ).toEqual([mode]);
    expect(
      getVisibleProfileRatingModes(ratings({ [mode]: opponentGames, ultrabullet: threshold })),
    ).toContain("ultrabullet");
  });

  it("uses the highest-volume replacement when only one pool can be displaced", () => {
    expect(
      getVisibleProfileRatingModes(
        ratings({
          blitz: 200,
          bullet: 195,
          hyperbullet: 20,
          rapid: 25,
          wolfrandom: 100,
          atomic960: 60,
        }),
      ),
    ).toEqual(["blitz", "bullet", "wolfrandom", "atomic960"]);
  });

  it("can fill the first three slots with optional pools", () => {
    expect(
      getVisibleProfileRatingModes(
        ratings({
          blitz: 60,
          bullet: 160,
          hyperbullet: 10,
          rapid: 60,
          wolfrandom: 75,
          atomic960: 65,
        }),
      ),
    ).toEqual(["rapid", "wolfrandom", "atomic960"]);
  });

  it("fills three slots by weighted activity when every played mode is below its minimum", () => {
    expect(
      getVisibleProfileRatingModes(
        ratings({ blitz: 40, bullet: 100, rapid: 14, wolfrandom: 2, hyperbullet: 250 }),
      ),
    ).toEqual(["hyperbullet", "blitz", "bullet"]);
  });

  it("fills the third slot with the strongest remaining mode, including Hyper", () => {
    expect(
      getVisibleProfileRatingModes(
        ratings({ blitz: 1908, bullet: 1301, hyperbullet: 299, rapid: 3, ultrabullet: 23 }),
      ),
    ).toEqual(["blitz", "bullet", "hyperbullet"]);
    expect(
      getVisibleProfileRatingModes(ratings({ blitz: 100, bullet: 200, rapid: 24, wolfrandom: 40 })),
    ).toEqual(["blitz", "bullet", "rapid"]);
    expect(getVisibleProfileRatingModes(ratings({ rapid: 1 }))).toEqual(["rapid"]);
  });

  it("requires the normal minimum for a fourth slot", () => {
    const coreGames = { blitz: 100, bullet: 200, wolfrandom: 60, hyperbullet: 299 };
    expect(getVisibleProfileRatingModes(ratings({ ...coreGames, rapid: 24 }))).toEqual([
      "blitz",
      "bullet",
      "wolfrandom",
    ]);
    expect(getVisibleProfileRatingModes(ratings({ ...coreGames, rapid: 25 }))).toEqual([
      "blitz",
      "bullet",
      "wolfrandom",
      "rapid",
    ]);
  });

  it("persists explicit slot choices while replacing unavailable choices", () => {
    expect(
      getVisibleProfileRatingModes(
        ratings({ blitz: 100, bullet: 160, ultrabullet: 600, rapid: 30, atomic960: 50 }),
        ["ultrabullet", "wolfrandom", "bullet", "atomic960"],
      ),
    ).toEqual(["ultrabullet", "blitz", "bullet", "atomic960"]);
  });

  it("pins played modes below the automatic minimum, including Ultra in the fourth slot", () => {
    const preferences = ["blitz", "hyperbullet", "wolfrandom", "ultrabullet"] as const;
    expect(
      getVisibleProfileRatingModes(
        ratings({ blitz: 100, hyperbullet: 1, wolfrandom: 1, ultrabullet: 1 }),
        [...preferences],
      ),
    ).toEqual(preferences);
    expect(
      getVisibleProfileRatingModes(ratings({ blitz: 100, hyperbullet: 1, wolfrandom: 1 }), [
        ...preferences,
      ]),
    ).toEqual(["blitz", "hyperbullet", "wolfrandom"]);
  });

  it("keeps slot choices unique", () => {
    expect(
      getVisibleProfileRatingModes(
        ratings({ blitz: 100, bullet: 160, hyperbullet: 100, rapid: 30 }),
        ["rapid", "rapid", "rapid", "rapid"],
      ),
    ).toEqual(["rapid", "blitz", "bullet"]);
  });
});
