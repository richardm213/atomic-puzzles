// The site stores amounts and balances as numeric(18, 6).
export const maxSharedCoins = 999_999_999_999;
// Keep large payouts within the shared wallet's numeric range.
export const maxWagerCoins = Math.floor(maxSharedCoins / 36);
export const wagerLimitMessage = "That wager is too large for the shared wallet.";

export const isCoinAmount = Number.isSafeInteger;
export const isPositiveCoinAmount = (value) => isCoinAmount(value) && value > 0;
export const payoutCoins = (stake, numerator, denominator = 1) =>
  Number((BigInt(stake) * BigInt(numerator)) / BigInt(denominator));
