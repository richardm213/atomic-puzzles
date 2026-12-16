import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { z } from "zod";

import {
  COMPLIMENTARY_SHOP_THEMES_USERNAME,
  isShopTextureKey,
  SHOP_TEXTURE_LABELS,
  type ShopTextureKey,
} from "../../shared/domain/coins";
import { MAX_BLIND_PUZZLE_PLIES } from "../../shared/domain/puzzles/gameHistory";
import { modeOptions } from "../constants/matches";
import {
  automaticProfileRatingSlot,
  defaultProfileRatingSlotPreferences,
  type ProfileRatingSlotPreferences,
} from "../features/profile/profileRatingModes";
import { readPersistedState, usePersistedState } from "../hooks/usePersistedState";
import {
  BOARD_SOUND_SETS,
  type BoardSoundSet,
  isBoardSoundSet,
} from "../lib/boardSounds/boardSounds";
import {
  DEFAULT_KEYBOARD_SHORTCUTS,
  type KeyboardShortcutSettings,
  keyboardShortcutSettingsSchema,
} from "../lib/keyboardShortcuts";
import {
  DEFAULT_LOCAL_ANALYSIS_ENGINE,
  LOCAL_ANALYSIS_ENGINE_STORAGE_KEY,
  type LocalAnalysisEngine,
} from "../lib/practice/localAnalysisEngine";
import { PracticeSettingsProvider } from "../pages/Practice/usePracticeSettings";
import { mixHexColors } from "../utils/hexColors";
import { normalizeUsername } from "../utils/playerNames";

const STORAGE_KEYS = {
  siteAppearance: "atomic-puzzles.site-appearance",
  siteTexture: "atomic-puzzles.site-texture",
  siteTextureColors: "atomic-puzzles.site-texture-colors",
  boardAppearanceByTheme: "atomic-puzzles.board.appearance-by-theme",
  showBoardCoordinates: "atomic-puzzles.board.show-coordinates",
  enableBoardPremoves: "atomic-puzzles.board.enable-premoves",
  boardSoundsEnabled: "atomic-puzzles.board.sounds-enabled",
  boardSoundSet: "atomic-puzzles.board.sound-set",
  hideRankingsOpenings: "atomic-puzzles.rankings.hide-openings",
  showChessComRankings: "atomic-puzzles.rankings.show-chesscom-users",
  profileRatingSlots: "atomic-puzzles.profile.rating-slots",
  showProfileActionButtons: "atomic-puzzles.profile.show-action-buttons",
  showCoinBalance: "atomic-puzzles.coins.show-balance",
  showCoinChangePopups: "atomic-puzzles.puzzles.show-coin-change-popups",
  // v3 makes the timer visible by default for everyone while preserving later changes.
  showPuzzleTimer: "atomic-puzzles.puzzles.show-timer-v3",
  puzzleReplySpeed: "atomic-puzzles.puzzles.reply-speed",
  gameReplay: "atomic-puzzles.games.replay",
  excludeOwnPuzzles: "atomic-puzzles.puzzles.exclude-own",
  newPuzzlesOnly: "atomic-puzzles.puzzles.new-only",
  blindPuzzles: "atomic-puzzles.puzzles.blind",
  puzzleAnalysisTarget: "atomic-puzzles.puzzles.analysis-link-target",
  lichessLinkTarget: "atomic-puzzles.games.lichess-link-target",
  localAnalysisEngine: LOCAL_ANALYSIS_ENGINE_STORAGE_KEY,
  showBestMoveArrow: "atomic-puzzles.analysis.show-best-move-arrow",
  showRatingGraphLines: "profile.ratingGraph.showLines",
  hiddenRatingGraphModes: "profile.ratingGraph.hiddenModes",
};

const GEMSTONE_THEMES = ["amethyst", "ruby", "emerald"] as const;
const COLOR_MODES = ["dark", "light"] as const;
const DARK_ONLY_THEMES = ["black", "inception"] as const;
type DarkOnlyTheme = (typeof DARK_ONLY_THEMES)[number];
const CUSTOM_THEME_PALETTES = [...GEMSTONE_THEMES, ...DARK_ONLY_THEMES] as const;
export const CUSTOM_THEMES = CUSTOM_THEME_PALETTES.filter((theme) => theme !== "inception");
const THEMES = ["default", ...CUSTOM_THEME_PALETTES] as const;
export type Theme = (typeof THEMES)[number];
export type ColorMode = (typeof COLOR_MODES)[number];

export const hasComplimentarySiteThemes = (username: string | undefined): boolean =>
  normalizeUsername(username) === COMPLIMENTARY_SHOP_THEMES_USERNAME;

export const SITE_THEME_LABELS: Record<Theme, string> = {
  default: "Default",
  amethyst: "Amethyst",
  ruby: "Red Charcoal",
  emerald: "Forest Green",
  black: "Black",
  inception: "Inception",
};

export const SITE_TEXTURE_LABELS = {
  auto: "Match theme",
  plain: "Plain",
  industrial: "Industrial",
  crystal: "Crystal facets",
  canopy: "Forest canopy",
  folded_city: "Folded City",
  ...SHOP_TEXTURE_LABELS,
} as const;
export type SiteTexture = keyof typeof SITE_TEXTURE_LABELS;
const siteTextureSchema = z.enum(Object.keys(SITE_TEXTURE_LABELS) as SiteTexture[]);
export const DEFAULT_SITE_TEXTURE_COLORS = { primary: null, secondary: null };
const SITE_TEXTURE_COLOR_PREVIEWS = {
  default: { primary: "#315be8", secondary: "#9cbcff" },
  amethyst: { primary: "#7054ad", secondary: "#ada5ec" },
  ruby: { primary: "#624d4a", secondary: "#bd3f38" },
  emerald: { primary: "#397b54", secondary: "#b0ba54" },
  black: { primary: "#545454", secondary: "#cccccc" },
  inception: { primary: "#426f98", secondary: "#a4d1f0" },
} satisfies Record<Theme, { primary: string; secondary: string }>;

const SHOP_TEXTURE_COLORS = {
  texture_stormlight: { primary: "#4654ae", secondary: "#a2ddf3" },
  texture_dream_haze: { primary: "#9b68d7", secondary: "#ffc3e5" },
  texture_brushed_steel: { primary: "#4f5d6b", secondary: "#d4dce1" },
  texture_dune: { primary: "#a95725", secondary: "#edbb5f" },
} satisfies Record<ShopTextureKey, { primary: string; secondary: string }>;

export const getTextureColorPreviews = (theme: Theme, texture: SiteTexture) => {
  const palette = SITE_TEXTURE_COLOR_PREVIEWS[theme];
  if (!isShopTextureKey(texture) || theme === "black") return palette;

  const colors = SHOP_TEXTURE_COLORS[texture];
  return {
    primary: mixHexColors(colors.primary, palette.primary, 0.72),
    secondary: mixHexColors(colors.secondary, palette.secondary, 0.72),
  };
};

export const canUseSiteTexture = (
  texture: SiteTexture,
  hasAllSiteThemes: boolean,
  ownedThemes: { ruby: boolean; amethyst: boolean },
  purchases: readonly { itemKey: string; status: string }[] | undefined,
): boolean => {
  if (isShopTextureKey(texture)) {
    return (
      hasAllSiteThemes ||
      (purchases?.some(({ itemKey, status }) => itemKey === texture && status === "fulfilled") ??
        false)
    );
  }
  return (
    texture === "auto" ||
    texture === "plain" ||
    hasAllSiteThemes ||
    (texture === "industrial" && ownedThemes.ruby) ||
    (texture === "crystal" && ownedThemes.amethyst)
  );
};

export const getThemeTexture = (theme: Theme): SiteTexture => {
  switch (theme) {
    case "ruby":
      return "industrial";
    case "amethyst":
      return "crystal";
    case "emerald":
      return "canopy";
    case "inception":
      return "folded_city";
    default:
      return "auto";
  }
};

export const isDarkOnlyTheme = (theme: Theme): theme is DarkOnlyTheme =>
  theme === "black" || theme === "inception";

export type LabeledOption = { value: string; label: string };

const blindPuzzlesSchema = z.object({
  enabled: z.boolean(),
  plies: z.union([z.number().int().min(1).max(MAX_BLIND_PUZZLE_PLIES), z.literal("start")]),
});
type BlindPuzzleSettings = z.infer<typeof blindPuzzlesSchema>;

export const PUZZLE_REPLY_DELAYS_MS = {
  Rapid: 750,
  Blitz: 450,
  Bullet: 250,
  Hyper: 120,
} as const;
type PuzzleReplySpeed = keyof typeof PUZZLE_REPLY_DELAYS_MS;
export const isPuzzleReplySpeed = (value: unknown): value is PuzzleReplySpeed =>
  typeof value === "string" && Object.hasOwn(PUZZLE_REPLY_DELAYS_MS, value);

const LICHESS_PIECE_SETS: LabeledOption[] = [
  { value: "cburnett", label: "Cburnett" },
  { value: "merida", label: "Merida" },
  { value: "alpha", label: "Alpha" },
  { value: "pirouetti", label: "Pirouetti" },
  { value: "chessnut", label: "Chessnut" },
  { value: "chess7", label: "Chess7" },
  { value: "reillycraig", label: "ReillyCraig" },
  { value: "companion", label: "Companion" },
  { value: "riohacha", label: "Riohacha" },
  { value: "kosal", label: "Kosal" },
  { value: "leipzig", label: "Leipzig" },
  { value: "fantasy", label: "Fantasy" },
  { value: "spatial", label: "Spatial" },
  { value: "celtic", label: "Celtic" },
  { value: "california", label: "California" },
  { value: "caliente", label: "Caliente" },
  { value: "pixel", label: "Pixel" },
  { value: "firi", label: "Firi" },
  { value: "rhosgfx", label: "Rhosgfx" },
  { value: "maestro", label: "Maestro" },
  { value: "fresca", label: "Fresca" },
  { value: "cardinal", label: "Cardinal" },
  { value: "gioco", label: "Gioco" },
  { value: "tatiana", label: "Tatiana" },
  { value: "staunty", label: "Staunty" },
  { value: "cooke", label: "Cooke" },
  { value: "monarchy", label: "Monarchy" },
  { value: "governor", label: "Governor" },
  { value: "dubrovny", label: "Dubrovny" },
  { value: "shahi-ivory-brown", label: "Shahi Ivory Brown" },
  { value: "icpieces", label: "Icpieces" },
  { value: "mpchess", label: "MPChess" },
  { value: "kiwen-suwi", label: "Kiwen Suwi" },
  { value: "horsey", label: "Horsey" },
  { value: "anarcandy", label: "Anarcandy" },
  { value: "xkcd", label: "XKCD" },
  { value: "shapes", label: "Shapes" },
  { value: "letter", label: "Letter" },
  { value: "disguised", label: "Disguised" },
];

const LICHESS_BOARD_THEMES: LabeledOption[] = [
  { value: "blue", label: "Blue" },
  { value: "blue2", label: "Blue 2" },
  { value: "blue3", label: "Blue 3" },
  { value: "blue-marble", label: "Blue Marble" },
  { value: "canvas", label: "Canvas" },
  { value: "wood", label: "Wood" },
  { value: "wood2", label: "Wood 2" },
  { value: "wood3", label: "Wood 3" },
  { value: "wood4", label: "Wood 4" },
  { value: "maple", label: "Maple" },
  { value: "maple2", label: "Maple 2" },
  { value: "brown", label: "Brown" },
  { value: "leather", label: "Leather" },
  { value: "green", label: "Green" },
  { value: "marble", label: "Marble" },
  { value: "green-plastic", label: "Green Plastic" },
  { value: "grey", label: "Grey" },
  { value: "metal", label: "Metal" },
  { value: "olive", label: "Olive" },
  { value: "newspaper", label: "Newspaper" },
  { value: "purple", label: "Purple" },
  { value: "amethyst", label: "Amethyst" },
  { value: "ruby", label: "Red Charcoal" },
  { value: "emerald", label: "Forest Green" },
  { value: "inception", label: "Inception" },
  { value: "pink", label: "Pink" },
  { value: "ic", label: "IC" },
  { value: "custom", label: "Custom" },
];

export type BoardSquareColors = { light: string; dark: string };

const BOARD_THEME_PALETTE: Record<string, BoardSquareColors> = {
  blue: { light: "#d4e4ff", dark: "#6291d8" },
  blue2: { light: "#cbdfff", dark: "#4d7fca" },
  blue3: { light: "#e0e7ef", dark: "#6c88a6" },
  "blue-marble": { light: "#d9e7f2", dark: "#5b7da1" },
  canvas: { light: "#e7ddc6", dark: "#c3ad7d" },
  wood: { light: "#e3bf80", dark: "#b57a3f" },
  wood2: { light: "#e9c88f", dark: "#a66a34" },
  wood3: { light: "#f0d5a4", dark: "#8e5f34" },
  wood4: { light: "#ebd0a7", dark: "#93653d" },
  maple: { light: "#f4ddad", dark: "#c38d53" },
  maple2: { light: "#f1d8a5", dark: "#ae7740" },
  brown: { light: "#f0d9b5", dark: "#b58863" },
  leather: { light: "#d8bd9c", dark: "#8a5a44" },
  green: { light: "#e7f0c7", dark: "#7ea650" },
  marble: { light: "#efefef", dark: "#8d8d8d" },
  "green-plastic": { light: "#edf7d9", dark: "#719f59" },
  grey: { light: "#d9d9d9", dark: "#8a8a8a" },
  metal: { light: "#d8dde2", dark: "#808a93" },
  olive: { light: "#e7e6c8", dark: "#8b8d56" },
  newspaper: { light: "#f4eed9", dark: "#b4a789" },
  purple: { light: "#eadcf7", dark: "#8460b5" },
  amethyst: { light: "#eee5f7", dark: "#8664b2" },
  ruby: { light: "#d6ccbd", dark: "#9e4444" },
  emerald: { light: "#d7eee4", dark: "#4b8c77" },
  inception: { light: "#cbdfea", dark: "#567b9c" },
  "purple-diag": { light: "#efe1fb", dark: "#76549d" },
  pink: { light: "#f8dbe4", dark: "#c86a8d" },
  ic: { light: "#dff6ff", dark: "#66b9d6" },
};

const IMAGE_BOARD_THEMES = ["wood", "wood2", "wood3", "wood4", "maple", "maple2"];

const DEFAULT_THEME: Theme = "default";
const getAvailableSiteTheme = (theme: Theme): Theme =>
  CUSTOM_THEMES.some((palette) => palette === theme) ? theme : DEFAULT_THEME;
const DEFAULT_COLOR_MODE: ColorMode = "dark";
const DEFAULT_PIECE_SET = "cburnett";
const DEFAULT_BOARD_THEME = "blue";
const DEFAULT_CUSTOM_LIGHT_SQUARE = "#d4e4ff";
const DEFAULT_CUSTOM_DARK_SQUARE = "#6291d8";
const DEFAULT_BOARD_SOUND_SET: BoardSoundSet = "standard";

const DEFAULT_BOARD_THEME_BY_PALETTE: Record<Theme, string> = {
  default: DEFAULT_BOARD_THEME,
  amethyst: "amethyst",
  ruby: "ruby",
  emerald: "emerald",
  black: "grey",
  inception: "inception",
};

export const getDefaultBoardTheme = (theme: Theme): string => DEFAULT_BOARD_THEME_BY_PALETTE[theme];

const gameReplaySchema = z.object({
  timing: z.enum(["recorded", "blitz"]),
  nextGame: z.boolean(),
  showAllMoves: z.boolean().default(false),
  hideAnnotations: z.boolean().default(false),
});
type GameReplaySettings = z.infer<typeof gameReplaySchema>;
const defaultGameReplay = gameReplaySchema.parse({ timing: "recorded", nextGame: true });

export type AppSettingsContextValue = {
  keyboardShortcuts: KeyboardShortcutSettings;
  setKeyboardShortcuts: Dispatch<SetStateAction<KeyboardShortcutSettings>>;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  colorMode: ColorMode;
  setColorMode: (mode: ColorMode) => void;
  siteTexture: SiteTexture;
  setSiteTexture: (texture: SiteTexture) => void;
  siteTextureColors: SiteTextureColors;
  setSiteTextureColors: Dispatch<SetStateAction<SiteTextureColors>>;
  pieceSet: string;
  setPieceSet: Dispatch<SetStateAction<string>>;
  pieceSets: LabeledOption[];
  boardTheme: string;
  setBoardTheme: Dispatch<SetStateAction<string>>;
  boardThemes: LabeledOption[];
  customLightSquare: string;
  setCustomLightSquare: Dispatch<SetStateAction<string>>;
  customDarkSquare: string;
  setCustomDarkSquare: Dispatch<SetStateAction<string>>;
  boardColorOverrideTheme: string;
  setBoardColorOverrideTheme: Dispatch<SetStateAction<string>>;
  boardOverrideLightSquare: string;
  setBoardOverrideLightSquare: Dispatch<SetStateAction<string>>;
  boardOverrideDarkSquare: string;
  setBoardOverrideDarkSquare: Dispatch<SetStateAction<string>>;
  showBoardCoordinates: boolean;
  setShowBoardCoordinates: Dispatch<SetStateAction<boolean>>;
  enableBoardPremoves: boolean;
  setEnableBoardPremoves: Dispatch<SetStateAction<boolean>>;
  boardSoundsEnabled: boolean;
  setBoardSoundsEnabled: Dispatch<SetStateAction<boolean>>;
  boardSoundSet: BoardSoundSet;
  setBoardSoundSet: Dispatch<SetStateAction<BoardSoundSet>>;
  boardSoundSets: ReadonlyArray<{ value: BoardSoundSet; label: string }>;
  resetDisplaySettings: () => void;
  hideRankingsOpenings: boolean;
  setHideRankingsOpenings: Dispatch<SetStateAction<boolean>>;
  showChessComRankings: boolean;
  setShowChessComRankings: Dispatch<SetStateAction<boolean>>;
  profileRatingSlots: ProfileRatingSlotPreferences;
  setProfileRatingSlots: Dispatch<SetStateAction<ProfileRatingSlotPreferences>>;
  showProfileActionButtons: boolean;
  setShowProfileActionButtons: Dispatch<SetStateAction<boolean>>;
  hiddenRatingGraphModes: string[];
  setHiddenRatingGraphModes: Dispatch<SetStateAction<string[]>>;
  ratingGraphDots: "auto" | "show" | "hide";
  setRatingGraphDots: Dispatch<SetStateAction<"auto" | "show" | "hide">>;
  ratingGraphFrequency: "weekly" | "monthly";
  setRatingGraphFrequency: Dispatch<SetStateAction<"weekly" | "monthly">>;
  showRatingGraphLines: boolean;
  setShowRatingGraphLines: Dispatch<SetStateAction<boolean>>;
  excludeOwnPuzzles: boolean;
  setExcludeOwnPuzzles: Dispatch<SetStateAction<boolean>>;
  newPuzzlesOnly: boolean;
  setNewPuzzlesOnly: Dispatch<SetStateAction<boolean>>;
  showPuzzleTimer: boolean;
  setShowPuzzleTimer: Dispatch<SetStateAction<boolean>>;
  puzzleReplySpeed: PuzzleReplySpeed;
  setPuzzleReplySpeed: Dispatch<SetStateAction<PuzzleReplySpeed>>;
  gameReplay: GameReplaySettings;
  setGameReplay: Dispatch<SetStateAction<GameReplaySettings>>;
  blindPuzzles: BlindPuzzleSettings;
  setBlindPuzzles: Dispatch<SetStateAction<BlindPuzzleSettings>>;
  puzzleAnalysisTarget: "atomic-puzzles" | "lichess";
  setPuzzleAnalysisTarget: Dispatch<SetStateAction<"atomic-puzzles" | "lichess">>;
  lichessLinkTarget: "atomic-puzzles" | "lichess";
  setLichessLinkTarget: Dispatch<SetStateAction<"atomic-puzzles" | "lichess">>;
  localAnalysisEngine: LocalAnalysisEngine;
  setLocalAnalysisEngine: Dispatch<SetStateAction<LocalAnalysisEngine>>;
  showBestMoveArrow: boolean;
  setShowBestMoveArrow: Dispatch<SetStateAction<boolean>>;
  showCoinBalance: boolean;
  setShowCoinBalance: Dispatch<SetStateAction<boolean>>;
  showCoinChangePopups: boolean;
  setShowCoinChangePopups: Dispatch<SetStateAction<boolean>>;
};

const AppSettingsContext = createContext<AppSettingsContextValue | null>(null);

const isValidPieceSet = (value: unknown): value is string =>
  typeof value === "string" && LICHESS_PIECE_SETS.some((entry) => entry.value === value);
const isValidBoardTheme = (value: unknown): value is string =>
  typeof value === "string" && LICHESS_BOARD_THEMES.some((entry) => entry.value === value);
const isValidHexColor = (value: unknown): value is string =>
  typeof value === "string" && /^#([0-9a-f]{6})$/i.test(value);
const isImageBoardTheme = (value: string): boolean => IMAGE_BOARD_THEMES.includes(value);
const siteAppearanceSchema = z.object({
  theme: z.enum(THEMES),
  colorMode: z.enum(COLOR_MODES),
});
type SiteAppearance = z.infer<typeof siteAppearanceSchema>;

const loadLegacySiteAppearance = (): SiteAppearance => {
  const legacy = readPersistedState(
    "atomic-puzzles.theme",
    z.enum([...COLOR_MODES, ...GEMSTONE_THEMES]),
  );
  return {
    theme: !legacy || legacy === "dark" || legacy === "light" ? DEFAULT_THEME : legacy,
    colorMode: legacy === "light" ? "light" : DEFAULT_COLOR_MODE,
  };
};

// Keep the old record keys for Default and for the original dark gemstone appearance.
const boardProfileSchema = z.enum([
  ...COLOR_MODES,
  ...CUSTOM_THEME_PALETTES,
  ...GEMSTONE_THEMES.map((theme) => `${theme}-light` as const),
]);
type BoardProfile = z.infer<typeof boardProfileSchema>;
const getBoardProfile = (theme: Theme, mode: ColorMode): BoardProfile =>
  theme === "default"
    ? mode
    : mode === "light" && !isDarkOnlyTheme(theme)
      ? `${theme}-light`
      : theme;
const hexColorSchema = z.string().refine(isValidHexColor);
const siteTextureColorsSchema = z.object({
  primary: hexColorSchema.nullable(),
  secondary: hexColorSchema.nullable(),
});
type SiteTextureColors = z.infer<typeof siteTextureColorsSchema>;
const boardAppearanceSchema = z.object({
  pieceSet: z.string().refine(isValidPieceSet),
  boardTheme: z.string().refine(isValidBoardTheme),
  customLightSquare: hexColorSchema,
  customDarkSquare: hexColorSchema,
  boardColorOverrideTheme: z.string(),
  boardOverrideLightSquare: hexColorSchema,
  boardOverrideDarkSquare: hexColorSchema,
});
// Older installs have a saved record that only contains the original three themes.
const boardAppearanceByThemeSchema = z.partialRecord(boardProfileSchema, boardAppearanceSchema);
type BoardAppearance = z.infer<typeof boardAppearanceSchema>;
type BoardAppearanceByTheme = z.infer<typeof boardAppearanceByThemeSchema>;

const getDefaultBoardAppearance = (profile: BoardProfile): BoardAppearance => {
  const theme =
    CUSTOM_THEME_PALETTES.find(
      (palette) => profile === palette || profile === `${palette}-light`,
    ) ?? DEFAULT_THEME;
  return {
    pieceSet: DEFAULT_PIECE_SET,
    boardTheme: getDefaultBoardTheme(theme),
    customLightSquare: DEFAULT_CUSTOM_LIGHT_SQUARE,
    customDarkSquare: DEFAULT_CUSTOM_DARK_SQUARE,
    boardColorOverrideTheme: "",
    boardOverrideLightSquare: DEFAULT_CUSTOM_LIGHT_SQUARE,
    boardOverrideDarkSquare: DEFAULT_CUSTOM_DARK_SQUARE,
  };
};

const loadLegacyBoardAppearances = (): BoardAppearanceByTheme => {
  const schemas = boardAppearanceSchema.shape;
  const legacy = {
    pieceSet: readPersistedState("atomic-puzzles.piece-set", schemas.pieceSet),
    boardTheme: readPersistedState("atomic-puzzles.board-theme", schemas.boardTheme),
    customLightSquare: readPersistedState("atomic-puzzles.custom-light-square", hexColorSchema),
    customDarkSquare: readPersistedState("atomic-puzzles.custom-dark-square", hexColorSchema),
    boardColorOverrideTheme: readPersistedState(
      "atomic-puzzles.board-color-override-theme",
      schemas.boardColorOverrideTheme,
    ),
    boardOverrideLightSquare: readPersistedState(
      "atomic-puzzles.board-override-light-square",
      hexColorSchema,
    ),
    boardOverrideDarkSquare: readPersistedState(
      "atomic-puzzles.board-override-dark-square",
      hexColorSchema,
    ),
  };
  // Use the previous shared appearance as each mode's starting point.
  const stored = Object.fromEntries(
    Object.entries(legacy).filter(([, value]) => value !== undefined),
  );
  return {
    dark: { ...getDefaultBoardAppearance("dark"), ...stored },
    light: { ...getDefaultBoardAppearance("light"), ...stored },
    amethyst: { ...getDefaultBoardAppearance("amethyst"), ...stored },
  };
};

const useBoardAppearance = (profile: BoardProfile) => {
  const [appearances, setAppearances] = usePersistedState(
    STORAGE_KEYS.boardAppearanceByTheme,
    boardAppearanceByThemeSchema,
    loadLegacyBoardAppearances,
  );
  const appearance = useMemo(
    () => appearances[profile] ?? getDefaultBoardAppearance(profile),
    [appearances, profile],
  );
  const actions = useMemo(() => {
    const setter =
      <K extends keyof BoardAppearance>(field: K): Dispatch<SetStateAction<BoardAppearance[K]>> =>
      (next) => {
        setAppearances((current) => {
          const active = current[profile] ?? getDefaultBoardAppearance(profile);
          return {
            ...current,
            [profile]: {
              ...active,
              [field]: typeof next === "function" ? next(active[field]) : next,
            },
          };
        });
      };
    return {
      setters: {
        setPieceSet: setter("pieceSet"),
        setBoardTheme: setter("boardTheme"),
        setCustomLightSquare: setter("customLightSquare"),
        setCustomDarkSquare: setter("customDarkSquare"),
        setBoardColorOverrideTheme: setter("boardColorOverrideTheme"),
        setBoardOverrideLightSquare: setter("boardOverrideLightSquare"),
        setBoardOverrideDarkSquare: setter("boardOverrideDarkSquare"),
      },
      resetBoardAppearance: () => {
        setAppearances((current) => ({
          ...current,
          [profile]: getDefaultBoardAppearance(profile),
        }));
      },
    };
  }, [setAppearances, profile]);
  return [appearance, actions] as const;
};

const boardSoundSetSchema = z.custom<BoardSoundSet>(isBoardSoundSet);
const profileRatingSlotSchema = z.enum([automaticProfileRatingSlot, ...modeOptions]);
const profileRatingSlotsSchema = z.tuple([
  profileRatingSlotSchema,
  profileRatingSlotSchema,
  profileRatingSlotSchema,
  profileRatingSlotSchema,
]);

export const getBoardThemeColors = (
  boardTheme: string,
  customLightSquare = DEFAULT_CUSTOM_LIGHT_SQUARE,
  customDarkSquare = DEFAULT_CUSTOM_DARK_SQUARE,
  boardColorOverrideTheme = "",
  boardOverrideLightSquare: string = DEFAULT_CUSTOM_LIGHT_SQUARE,
  boardOverrideDarkSquare: string = DEFAULT_CUSTOM_DARK_SQUARE,
  colorMode: ColorMode = "dark",
): BoardSquareColors => {
  if (boardTheme === "custom") {
    return { light: customLightSquare, dark: customDarkSquare };
  }

  if (boardColorOverrideTheme === boardTheme && !isImageBoardTheme(boardTheme)) {
    return { light: boardOverrideLightSquare, dark: boardOverrideDarkSquare };
  }

  if (boardTheme === "ruby" && colorMode === "light") {
    return { light: "#f3e9dc", dark: "#b7645b" };
  }

  return (
    BOARD_THEME_PALETTE[boardTheme] ??
    BOARD_THEME_PALETTE[DEFAULT_BOARD_THEME] ?? { light: "#ffffff", dark: "#000000" }
  );
};

export const useStoredSiteAppearance = () =>
  usePersistedState(STORAGE_KEYS.siteAppearance, siteAppearanceSchema, loadLegacySiteAppearance);

export const AppSettingsProvider = ({ children }: { children: ReactNode }) => {
  const appearance = useStoredSiteAppearance();
  return (
    <ResolvedAppSettingsProvider appearance={appearance}>{children}</ResolvedAppSettingsProvider>
  );
};

export const ResolvedAppSettingsProvider = ({
  appearance: [{ theme: savedTheme, colorMode: preferredColorMode }, setSiteAppearance],
  availableTheme = savedTheme,
  children,
}: {
  appearance: ReturnType<typeof useStoredSiteAppearance>;
  availableTheme?: Theme;
  children: ReactNode;
}) => {
  const [keyboardShortcuts, setKeyboardShortcuts] = usePersistedState(
    "atomic-puzzles.keyboard-shortcuts",
    keyboardShortcutSettingsSchema,
    DEFAULT_KEYBOARD_SHORTCUTS,
  );
  const [siteTexture, setSiteTexture] = usePersistedState(
    STORAGE_KEYS.siteTexture,
    siteTextureSchema,
    "auto",
  );
  const [siteTextureColors, setSiteTextureColors] = usePersistedState(
    STORAGE_KEYS.siteTextureColors,
    siteTextureColorsSchema,
    DEFAULT_SITE_TEXTURE_COLORS,
  );
  const theme = getAvailableSiteTheme(availableTheme);
  // A dark-only palette changes the rendered mode, not the user's Light/Dark preference.
  const colorMode = isDarkOnlyTheme(theme) ? "dark" : preferredColorMode;
  const setTheme = useCallback(
    (theme: Theme) =>
      setSiteAppearance((current) => ({ ...current, theme: getAvailableSiteTheme(theme) })),
    [setSiteAppearance],
  );
  const setColorMode = useCallback(
    (colorMode: ColorMode) =>
      setSiteAppearance((current) =>
        isDarkOnlyTheme(theme) ? current : { ...current, colorMode },
      ),
    [setSiteAppearance, theme],
  );
  const [boardAppearance, { resetBoardAppearance, setters: boardAppearanceSetters }] =
    useBoardAppearance(getBoardProfile(theme, colorMode));
  const [showBoardCoordinates, setShowBoardCoordinates] = usePersistedState(
    STORAGE_KEYS.showBoardCoordinates,
    z.boolean(),
    false,
  );
  const [enableBoardPremoves, setEnableBoardPremoves] = usePersistedState(
    STORAGE_KEYS.enableBoardPremoves,
    z.boolean(),
    true,
  );
  const [boardSoundsEnabled, setBoardSoundsEnabled] = usePersistedState(
    STORAGE_KEYS.boardSoundsEnabled,
    z.boolean(),
    false,
  );
  const [boardSoundSet, setBoardSoundSet] = usePersistedState<BoardSoundSet>(
    STORAGE_KEYS.boardSoundSet,
    boardSoundSetSchema,
    DEFAULT_BOARD_SOUND_SET,
  );
  const [hideRankingsOpenings, setHideRankingsOpenings] = usePersistedState(
    STORAGE_KEYS.hideRankingsOpenings,
    z.boolean(),
    false,
  );
  const [showChessComRankings, setShowChessComRankings] = usePersistedState(
    STORAGE_KEYS.showChessComRankings,
    z.boolean(),
    false,
  );
  const [profileRatingSlots, setProfileRatingSlots] =
    usePersistedState<ProfileRatingSlotPreferences>(
      STORAGE_KEYS.profileRatingSlots,
      profileRatingSlotsSchema,
      defaultProfileRatingSlotPreferences,
    );
  const [showProfileActionButtons, setShowProfileActionButtons] = usePersistedState(
    STORAGE_KEYS.showProfileActionButtons,
    z.boolean(),
    true,
  );
  const [showPuzzleTimer, setShowPuzzleTimer] = usePersistedState(
    STORAGE_KEYS.showPuzzleTimer,
    z.boolean(),
    true,
  );
  const [puzzleReplySpeed, setPuzzleReplySpeed] = usePersistedState<PuzzleReplySpeed>(
    STORAGE_KEYS.puzzleReplySpeed,
    z.custom<PuzzleReplySpeed>(isPuzzleReplySpeed),
    "Blitz",
  );
  const [gameReplay, setGameReplay] = usePersistedState(
    STORAGE_KEYS.gameReplay,
    gameReplaySchema,
    defaultGameReplay,
  );
  const [excludeOwnPuzzles, setExcludeOwnPuzzles] = usePersistedState(
    STORAGE_KEYS.excludeOwnPuzzles,
    z.boolean(),
    false,
  );
  const [newPuzzlesOnly, setNewPuzzlesOnly] = usePersistedState(
    STORAGE_KEYS.newPuzzlesOnly,
    z.boolean(),
    false,
  );
  const [blindPuzzles, setBlindPuzzles] = usePersistedState(
    STORAGE_KEYS.blindPuzzles,
    blindPuzzlesSchema,
    { enabled: false, plies: 5 },
  );
  const [puzzleAnalysisTarget, setPuzzleAnalysisTarget] = usePersistedState<
    "atomic-puzzles" | "lichess"
  >(STORAGE_KEYS.puzzleAnalysisTarget, z.enum(["atomic-puzzles", "lichess"]), "atomic-puzzles");
  const [lichessLinkTarget, setLichessLinkTarget] = usePersistedState<"atomic-puzzles" | "lichess">(
    STORAGE_KEYS.lichessLinkTarget,
    z.enum(["atomic-puzzles", "lichess"]),
    "lichess",
  );
  const [localAnalysisEngine, setLocalAnalysisEngine] = usePersistedState<LocalAnalysisEngine>(
    STORAGE_KEYS.localAnalysisEngine,
    z.enum(["atomic-stockfish", "fairy-stockfish-14"]),
    DEFAULT_LOCAL_ANALYSIS_ENGINE,
  );
  const previousLocalAnalysisEngineRef = useRef(localAnalysisEngine);
  const [showBestMoveArrow, setShowBestMoveArrow] = usePersistedState(
    STORAGE_KEYS.showBestMoveArrow,
    z.boolean(),
    false,
  );
  const [showCoinBalance, setShowCoinBalance] = usePersistedState(
    STORAGE_KEYS.showCoinBalance,
    z.boolean(),
    true,
  );
  const [showCoinChangePopups, setShowCoinChangePopups] = usePersistedState(
    STORAGE_KEYS.showCoinChangePopups,
    z.boolean(),
    true,
  );

  const [ratingGraphDots, setRatingGraphDots] = usePersistedState<"auto" | "show" | "hide">(
    "profile.ratingGraph.dots",
    z.enum(["auto", "show", "hide"]),
    "auto",
  );

  const [ratingGraphFrequency, setRatingGraphFrequency] = usePersistedState<"weekly" | "monthly">(
    "profile.ratingGraph.frequency",
    z.enum(["weekly", "monthly"]),
    "weekly",
  );

  const [showRatingGraphLines, setShowRatingGraphLines] = usePersistedState(
    STORAGE_KEYS.showRatingGraphLines,
    z.boolean(),
    true,
  );

  const [hiddenRatingGraphModes, setHiddenRatingGraphModes] = usePersistedState<string[]>(
    STORAGE_KEYS.hiddenRatingGraphModes,
    z.array(z.enum(modeOptions)),
    [],
  );

  const resetDisplaySettings = useCallback(() => {
    resetBoardAppearance();
    setShowBoardCoordinates(false);
    setEnableBoardPremoves(true);
    setBoardSoundsEnabled(false);
    setBoardSoundSet(DEFAULT_BOARD_SOUND_SET);
  }, [
    resetBoardAppearance,
    setShowBoardCoordinates,
    setEnableBoardPremoves,
    setBoardSoundsEnabled,
    setBoardSoundSet,
  ]);

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    const { dataset } = document.documentElement;
    dataset["theme"] = colorMode;
    dataset["palette"] = theme;
    document.documentElement.toggleAttribute(
      "data-gemstone-theme",
      theme !== "default" && !isDarkOnlyTheme(theme),
    );
  }, [theme, colorMode]);

  useEffect(() => {
    if (previousLocalAnalysisEngineRef.current === localAnalysisEngine) return;
    previousLocalAnalysisEngineRef.current = localAnalysisEngine;
    void import("../lib/practice/fairyStockfish").then(({ disposeInactiveLocalAnalysisEngine }) =>
      disposeInactiveLocalAnalysisEngine(localAnalysisEngine),
    );
  }, [localAnalysisEngine]);

  const value = useMemo<AppSettingsContextValue>(
    () => ({
      keyboardShortcuts,
      setKeyboardShortcuts,
      theme,
      setTheme,
      colorMode,
      setColorMode,
      siteTexture,
      setSiteTexture,
      siteTextureColors,
      setSiteTextureColors,
      ...boardAppearance,
      ...boardAppearanceSetters,
      pieceSets: LICHESS_PIECE_SETS,
      boardThemes: LICHESS_BOARD_THEMES,
      showBoardCoordinates,
      setShowBoardCoordinates,
      enableBoardPremoves,
      setEnableBoardPremoves,
      boardSoundsEnabled,
      setBoardSoundsEnabled,
      boardSoundSet,
      setBoardSoundSet,
      boardSoundSets: BOARD_SOUND_SETS,
      resetDisplaySettings,
      hideRankingsOpenings,
      setHideRankingsOpenings,
      showChessComRankings,
      setShowChessComRankings,
      profileRatingSlots,
      setProfileRatingSlots,
      showProfileActionButtons,
      setShowProfileActionButtons,
      hiddenRatingGraphModes,
      setHiddenRatingGraphModes,
      ratingGraphDots,
      setRatingGraphDots,
      ratingGraphFrequency,
      setRatingGraphFrequency,
      showRatingGraphLines,
      setShowRatingGraphLines,
      excludeOwnPuzzles,
      setExcludeOwnPuzzles,
      newPuzzlesOnly,
      setNewPuzzlesOnly,
      showPuzzleTimer,
      setShowPuzzleTimer,
      puzzleReplySpeed,
      setPuzzleReplySpeed,
      gameReplay,
      setGameReplay,
      blindPuzzles,
      setBlindPuzzles,
      puzzleAnalysisTarget,
      setPuzzleAnalysisTarget,
      lichessLinkTarget,
      setLichessLinkTarget,
      localAnalysisEngine,
      setLocalAnalysisEngine,
      showBestMoveArrow,
      setShowBestMoveArrow,
      showCoinBalance,
      setShowCoinBalance,
      showCoinChangePopups,
      setShowCoinChangePopups,
    }),
    [
      keyboardShortcuts,
      setKeyboardShortcuts,
      theme,
      setTheme,
      colorMode,
      setColorMode,
      siteTexture,
      setSiteTexture,
      siteTextureColors,
      setSiteTextureColors,
      boardAppearance,
      boardAppearanceSetters,
      showBoardCoordinates,
      setShowBoardCoordinates,
      enableBoardPremoves,
      setEnableBoardPremoves,
      boardSoundsEnabled,
      setBoardSoundsEnabled,
      boardSoundSet,
      setBoardSoundSet,
      resetDisplaySettings,
      hideRankingsOpenings,
      setHideRankingsOpenings,
      showChessComRankings,
      setShowChessComRankings,
      profileRatingSlots,
      setProfileRatingSlots,
      showProfileActionButtons,
      setShowProfileActionButtons,
      hiddenRatingGraphModes,
      setHiddenRatingGraphModes,
      ratingGraphDots,
      setRatingGraphDots,
      ratingGraphFrequency,
      setRatingGraphFrequency,
      showRatingGraphLines,
      setShowRatingGraphLines,
      excludeOwnPuzzles,
      setExcludeOwnPuzzles,
      newPuzzlesOnly,
      setNewPuzzlesOnly,
      showPuzzleTimer,
      setShowPuzzleTimer,
      puzzleReplySpeed,
      setPuzzleReplySpeed,
      gameReplay,
      setGameReplay,
      blindPuzzles,
      setBlindPuzzles,
      puzzleAnalysisTarget,
      setPuzzleAnalysisTarget,
      lichessLinkTarget,
      setLichessLinkTarget,
      localAnalysisEngine,
      setLocalAnalysisEngine,
      showBestMoveArrow,
      setShowBestMoveArrow,
      showCoinBalance,
      setShowCoinBalance,
      showCoinChangePopups,
      setShowCoinChangePopups,
    ],
  );

  return (
    <AppSettingsContext.Provider value={value}>
      <PracticeSettingsProvider>{children}</PracticeSettingsProvider>
    </AppSettingsContext.Provider>
  );
};

export const useAppSettings = (): AppSettingsContextValue => {
  const context = useContext(AppSettingsContext);
  if (!context) {
    throw new Error("useAppSettings must be used inside AppSettingsProvider");
  }
  return context;
};

export const useColorMode = (): ColorMode =>
  useContext(AppSettingsContext)?.colorMode ?? DEFAULT_COLOR_MODE;

export const useGameReplaySettings = (): GameReplaySettings =>
  useContext(AppSettingsContext)?.gameReplay ?? defaultGameReplay;

// Standalone board embeds keep the default bindings without requiring the site shell.
export const useKeyboardShortcutSettings = (): KeyboardShortcutSettings =>
  useContext(AppSettingsContext)?.keyboardShortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
