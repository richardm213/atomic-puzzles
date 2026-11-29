import { createContext, type ReactNode, useContext } from "react";
import { z } from "zod";

import { usePersistedState } from "../hooks/usePersistedState";

const connectFourSchema = z.object({
  board: z.enum(["classic", "slate", "forest"]),
  discs: z.enum(["classic", "cyan", "monochrome"]),
  coordinates: z.boolean(),
  landingPreview: z.boolean(),
  lastMove: z.boolean(),
});

const xiangqiSchema = z.object({
  board: z.enum(["wood", "paper", "jade"]),
  pieces: z.enum(["traditional", "simplified", "western"]),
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
  board: "wood",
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
  const [xiangqi, setXiangqi] = usePersistedState(
    "xiangqi-board-settings",
    xiangqiSchema,
    defaultXiangqiSettings,
  );
  return { connectFour, setConnectFour, xiangqi, setXiangqi };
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
