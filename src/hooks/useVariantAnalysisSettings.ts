import { z } from "zod";

import { usePersistedState } from "./usePersistedState";

const variants = {
  connectFour: { key: "connect-four-engine-settings", maxLines: 7 },
  xiangqi: { key: "xiangqi-engine-settings", maxLines: 12 },
} as const;

export const useVariantAnalysisSettings = (variant: keyof typeof variants) => {
  const { key, maxLines } = variants[variant];
  const schema = z.object({
    enabled: z.boolean(),
    lineCount: z.number().int().min(1).max(maxLines),
    showFollowUps: z.boolean().default(true),
    showMoveArrows: z.boolean().default(false),
  });
  const [settings, setSettings] = usePersistedState(key, schema, {
    enabled: true,
    lineCount: 5,
    showFollowUps: true,
    showMoveArrows: false,
  });
  return {
    ...settings,
    maxLines,
    toggle: () => setSettings((current) => ({ ...current, enabled: !current.enabled })),
    setLineCount: (lineCount: number) => setSettings((current) => ({ ...current, lineCount })),
    setFollowUps: (showFollowUps: boolean) =>
      setSettings((current) => ({ ...current, showFollowUps })),
    setMoveArrows: (showMoveArrows: boolean) =>
      setSettings((current) => ({ ...current, showMoveArrows })),
  };
};
