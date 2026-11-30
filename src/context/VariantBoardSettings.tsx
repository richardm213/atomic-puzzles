import { createContext, type ReactNode, useContext } from "react";
import { z } from "zod";

import { type ConnectFourStyle, connectFourStyles } from "../../shared/domain/connectFourOpponent";
import { usePersistedState } from "../hooks/usePersistedState";

const connectFourSchema = z.object({
  board: z.enum(["classic", "slate", "forest"]),
  discs: z.enum(["classic", "cyan", "monochrome"]),
  coordinates: z.boolean(),
  landingPreview: z.boolean(),
  lastMove: z.boolean(),
});

const connectFourEngineSchema = z.object({
  enabled: z.boolean(),
  lineCount: z.number().int().min(1).max(7),
  showMoveArrows: z.boolean().default(false),
  level: z.number().int().min(1).max(10).default(5),
  style: z.enum(Object.keys(connectFourStyles) as ConnectFourStyle[]).default("balanced"),
  human: z.enum(["Red", "Yellow"]).default("Red"),
});

export const xiangqiBoardOptions = {
  simple: "Simple",
  wood: "Wooden",
  vietnam: "Vietnam",
  dragon: "Dragon",
  neon: "Neon",
  wwii: "WWII",
  roman: "Roman Empire",
  moon: "Moon Festival",
  cherry: "Cherry Blossom",
  "chu-han": "Chu-Han Rivalry",
  paper: "Parchment",
  jade: "Jade",
} as const;

export const xiangqiPieceOptions = {
  simplified: "Simplified Chinese",
  traditional: "Traditional Chinese",
  international: "International pictograms",
  western: "Latin letters",
} as const;

const xiangqiSchema = z.object({
  board: z.enum(Object.keys(xiangqiBoardOptions) as (keyof typeof xiangqiBoardOptions)[]),
  pieces: z.preprocess(
    (value) => (value === "neon" ? "traditional" : value),
    z.enum(Object.keys(xiangqiPieceOptions) as (keyof typeof xiangqiPieceOptions)[]),
  ),
  coordinates: z.boolean(),
  legalMoves: z.boolean(),
  lastMove: z.boolean(),
});

export const defaultConnectFourSettings: z.infer<typeof connectFourSchema> = {
  board: "classic",
  discs: "classic",
  coordinates: true,
  landingPreview: true,
  lastMove: true,
};

export const defaultXiangqiSettings: z.infer<typeof xiangqiSchema> = {
  board: "neon",
  pieces: "traditional",
  coordinates: true,
  legalMoves: true,
  lastMove: true,
};

const useVariantSettingsState = () => {
  const [connectFour, setConnectFour] = usePersistedState(
    "connect-four-board-settings",
    connectFourSchema,
    defaultConnectFourSettings,
  );
  const [connectFourEngine, setConnectFourEngine] = usePersistedState<
    z.infer<typeof connectFourEngineSchema>
  >("connect-four-engine-settings", connectFourEngineSchema, {
    enabled: true,
    lineCount: 5,
    showMoveArrows: false,
    level: 5,
    style: "balanced",
    human: "Red",
  });
  const [xiangqi, setXiangqi] = usePersistedState(
    "xiangqi-board-settings",
    xiangqiSchema,
    defaultXiangqiSettings,
  );
  return {
    connectFour,
    setConnectFour,
    connectFourEngine,
    setConnectFourEngine,
    xiangqi,
    setXiangqi,
  };
};

const SettingsContext = createContext<ReturnType<typeof useVariantSettingsState> | null>(null);

export const VariantBoardSettingsProvider = ({ children }: { children: ReactNode }) => (
  <SettingsContext.Provider value={useVariantSettingsState()}>{children}</SettingsContext.Provider>
);

export const useVariantBoardSettings = () => {
  const settings = useContext(SettingsContext);
  if (!settings) throw new Error("Missing variant board settings provider");
  return settings;
};
