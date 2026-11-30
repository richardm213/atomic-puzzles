const normalizedCoinValue = (value: number): number => (Number.isFinite(value) ? value : 0);

export const coinNetWorth = (
  summary: { balance: number; inBets?: number | undefined } | undefined,
): number | undefined => (summary ? summary.balance + (summary.inBets ?? 0) : undefined);

export const displayedCoinBalance = (value: number): number =>
  Math.max(0, Math.floor(normalizedCoinValue(value)));

export const displayedCoinDeduction = (value: number): number => {
  const rounded = Math.round(Math.abs(Math.min(0, normalizedCoinValue(value))) * 10) / 10;
  return rounded === 0 ? 0 : -rounded;
};

export const formatCoinBalance = (value: number): string =>
  displayedCoinBalance(value).toLocaleString();

export const formatCoinValue = (value: number): string =>
  normalizedCoinValue(value).toLocaleString(undefined, { maximumFractionDigits: 2 });

export const formatSignedCoinValue = (value: number): string => {
  const rounded = Math.round(normalizedCoinValue(value) * 100) / 100 || 0;
  return `${rounded > 0 ? "+" : ""}${formatCoinValue(rounded)}`;
};

export const formatCoinVolume = (value: number): string =>
  normalizedCoinValue(value).toLocaleString(undefined, {
    maximumFractionDigits: value > 1000 ? 0 : 2,
  });

export const formatCoinAmount = (value: number, precise = false): string => {
  const normalized = normalizedCoinValue(value);
  if (precise) {
    return `${normalized > 0 ? "+" : ""}${normalized.toLocaleString(undefined, { maximumFractionDigits: 6 })}`;
  }
  if (normalized < 0) {
    return displayedCoinDeduction(normalized).toLocaleString(undefined, {
      maximumFractionDigits: 1,
    });
  }
  const displayed = Math.round(normalized * 100) / 100;
  return `${displayed > 0 ? "+" : ""}${displayed.toLocaleString(undefined, {
    maximumFractionDigits: 2,
  })}`;
};
