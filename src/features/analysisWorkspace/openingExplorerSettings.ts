import { z } from "zod";

export type ExplorerScope = "general" | "player";
export type ExplorerSpeed = "bullet" | "blitz" | "hyperbullet";
export type ExplorerNameTarget = "player" | "opponent";
export const SPEED_FILTERS = [
  { key: "hyperbullet", label: "Hyper", value: 2 },
  { key: "bullet", label: "Bullet", value: 0 },
  { key: "blitz", label: "Blitz", value: 1 },
] as const;
export const DEFAULT_PLAYER_START_DATE = "2025-01";
export const PLAYER_MIN_RATING = 1700;
export const MAX_EXPLORER_RATING = 2200;

export const DEFAULT_EXPLORER_FILTERS = {
  explorerScope: "general" as ExplorerScope,
  playerColor: "white" as "white" | "black",
  selectedSpeeds: ["bullet", "blitz", "hyperbullet"] as ExplorerSpeed[],
  minRating: PLAYER_MIN_RATING,
  generalStartDate: "",
  playerStartDate: DEFAULT_PLAYER_START_DATE,
  endDate: "",
  username: "",
  opponent: "",
  showPerformance: false,
};

export type ExplorerFilters = typeof DEFAULT_EXPLORER_FILTERS;

const MONTH_FILTER_PATTERN = /^\d{4}-\d{2}$/;
const EXPLORER_SPEED_KEYS = SPEED_FILTERS.map((speed) => speed.key);
const EXPLORER_SPEED_FILTER_VERSION = 2;

export const DEFAULT_EXPLORER_SETTINGS = {
  ...DEFAULT_EXPLORER_FILTERS,
  speedFilterVersion: EXPLORER_SPEED_FILTER_VERSION,
};

export type StoredExplorerSettings = typeof DEFAULT_EXPLORER_SETTINGS;

export const clampRating = (rating: number): number =>
  Math.max(
    PLAYER_MIN_RATING,
    Math.min(MAX_EXPLORER_RATING, Number.isFinite(rating) ? rating : PLAYER_MIN_RATING),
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
      (explorerScope === "player" ? legacyStartDate : "") ||
      DEFAULT_PLAYER_START_DATE;

    return {
      speedFilterVersion: EXPLORER_SPEED_FILTER_VERSION,
      explorerScope,
      playerColor,
      selectedSpeeds: normalizeStoredSpeeds(
        rawSettings.selectedSpeeds,
        rawSettings.speedFilterVersion,
      ),
      minRating: clampRating(Number(rawSettings.minRating)),
      generalStartDate,
      playerStartDate,
      endDate: validMonthFilter(rawSettings.endDate),
      username: String(rawSettings.username ?? "").trim(),
      opponent: String(rawSettings.opponent ?? "").trim(),
      showPerformance: rawSettings.showPerformance === true,
    };
  });
