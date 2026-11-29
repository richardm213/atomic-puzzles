type Rgb = { r: number; g: number; b: number };

const clampColorChannel = (value: number): number => Math.max(0, Math.min(255, Math.round(value)));

export const parseHexColor = (value: string | null | undefined): Rgb | null => {
  const normalized = /^#([0-9a-f]{6})$/i.exec(value ?? "");
  if (!normalized) return null;
  const hex = normalized[1]!;

  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
  };
};

const toHexColor = ({ r, g, b }: Rgb): string =>
  `#${[r, g, b].map((channel) => clampColorChannel(channel).toString(16).padStart(2, "0")).join("")}`;

export const mixHexColors = (base: string, target: string, amount: number): string => {
  const baseRgb = parseHexColor(base);
  const targetRgb = parseHexColor(target);
  if (!baseRgb || !targetRgb) return base;

  return toHexColor({
    r: baseRgb.r + (targetRgb.r - baseRgb.r) * amount,
    g: baseRgb.g + (targetRgb.g - baseRgb.g) * amount,
    b: baseRgb.b + (targetRgb.b - baseRgb.b) * amount,
  });
};
