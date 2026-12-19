// The site stores amounts and balances as numeric(18, 6).
export const maxSharedCoins = 999_999_999_999;
export const maxWagerCoins = 5_000;
export const wagerLimitMessage = `The maximum wager is ${maxWagerCoins.toLocaleString("en-US")} coins per player per game.`;

export const isCoinAmount = Number.isSafeInteger;
export const isPositiveCoinAmount = (value) => isCoinAmount(value) && value > 0;
export const payoutCoins = (stake, numerator, denominator = 1) =>
  Number((BigInt(stake) * BigInt(numerator)) / BigInt(denominator));
