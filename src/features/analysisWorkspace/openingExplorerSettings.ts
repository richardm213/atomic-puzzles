import { z } from "zod";

export type ExplorerScope = "general" | "player";
export type ExplorerSpeed = "bullet" | "blitz" | "hyperbullet";
export type ExplorerNameTarget = "player" | "opponent";
export const SPEED_FILTERS = [
  { key: "hyperbullet", label: "Hyper", value: 2 },
  { key: "bullet", label: "Bullet", value: 0 },
  { key: "blitz", label: "Blitz", value: 1 },
] as const;
const LEGACY_PLAYER_START_DATE = "2025-01";
const PLAYER_MIN_RATING = 1700;
const PLAYER_FILTER_VERSION = 1;
export const PLAYER_RATING_STEP = 50;
export const ANY_OPPONENT_RATING = PLAYER_MIN_RATING - PLAYER_RATING_STEP;
export const MAX_EXPLORER_RATING = 2200;

export const DEFAULT_EXPLORER_FILTERS = {
  explorerScope: "general" as ExplorerScope,
  playerColor: "white" as "white" | "black",
  selectedSpeeds: ["bullet", "blitz", "hyperbullet"] as ExplorerSpeed[],
  minRating: ANY_OPPONENT_RATING,
  generalStartDate: "",
  playerStartDate: "",
  endDate: "",
  username: "",
  opponent: "",
  showPerformance: false,
  includeDrunkAccounts: false,
};

export type ExplorerFilters = typeof DEFAULT_EXPLORER_FILTERS;

const MONTH_FILTER_PATTERN = /^\d{4}-\d{2}$/;
const EXPLORER_SPEED_KEYS = SPEED_FILTERS.map((speed) => speed.key);
const EXPLORER_SPEED_FILTER_VERSION = 2;

export const DEFAULT_EXPLORER_SETTINGS = {
  ...DEFAULT_EXPLORER_FILTERS,
  speedFilterVersion: EXPLORER_SPEED_FILTER_VERSION,
  playerFilterVersion: PLAYER_FILTER_VERSION,
};

export type StoredExplorerSettings = typeof DEFAULT_EXPLORER_SETTINGS;

export const clampRating = (rating: number): number =>
  Math.max(
    ANY_OPPONENT_RATING,
    Math.min(MAX_EXPLORER_RATING, Number.isFinite(rating) ? rating : ANY_OPPONENT_RATING),
  );

export const validMonthFilter = (value: unknown): string => {
  const monthValue = String(value ?? "").trim();
  return MONTH_FILTER_PATTERN.test(monthValue) ? monthValue : "";
};

const normalizeStoredSpeeds = (value: unknown, speedFilterVersion: unknown): ExplorerSpeed[] => {
  if (!Array.isArray(value)) return DEFAULT_EXPLORER_SETTINGS.selectedSpeeds;

  const speeds = value.filter((speed): speed is ExplorerSpeed =>
    EXPLORER_SPEED_KEYS.includes(speed as ExplorerSpeed),
  );
  const uniqueSpeeds = [...new Set(speeds)];

  if (
    speedFilterVersion !== EXPLORER_SPEED_FILTER_VERSION &&
    uniqueSpeeds.length === 2 &&
    uniqueSpeeds.includes("bullet") &&
    uniqueSpeeds.includes("blitz")
  ) {
    return DEFAULT_EXPLORER_SETTINGS.selectedSpeeds;
  }

  return uniqueSpeeds.length ? uniqueSpeeds : DEFAULT_EXPLORER_SETTINGS.selectedSpeeds;
};

export const explorerSettingsSchema = z
  .record(z.string(), z.unknown())
  .transform((rawSettings): StoredExplorerSettings => {
    const explorerScope = rawSettings.explorerScope === "player" ? "player" : "general";
    const playerColor = rawSettings.playerColor === "black" ? "black" : "white";
    const legacyStartDate = validMonthFilter(rawSettings.startDate);
    const generalStartDate =
      validMonthFilter(rawSettings.generalStartDate) ||
      (explorerScope === "general" ? legacyStartDate : "");
    const playerStartDate =
      validMonthFilter(rawSettings.playerStartDate) ||
      (explorerScope === "player" ? legacyStartDate : "");
    const minRating = clampRating(Number(rawSettings.minRating));
    const legacyPlayerDefaults =
      rawSettings.playerFilterVersion !== PLAYER_FILTER_VERSION &&
      (!playerStartDate || playerStartDate === LEGACY_PLAYER_START_DATE) &&
      minRating <= PLAYER_MIN_RATING;

    return {
      speedFilterVersion: EXPLORER_SPEED_FILTER_VERSION,
      playerFilterVersion: PLAYER_FILTER_VERSION,
      explorerScope,
      playerColor,
      selectedSpeeds: normalizeStoredSpeeds(
        rawSettings.selectedSpeeds,
        rawSettings.speedFilterVersion,
      ),
      minRating: legacyPlayerDefaults ? ANY_OPPONENT_RATING : minRating,
      generalStartDate,
      playerStartDate: legacyPlayerDefaults ? "" : playerStartDate,
      endDate: validMonthFilter(rawSettings.endDate),
      username: String(rawSettings.username ?? "").trim(),
      opponent: String(rawSettings.opponent ?? "").trim(),
      showPerformance: rawSettings.showPerformance === true,
      includeDrunkAccounts: rawSettings.includeDrunkAccounts === true,
    };
  });
