// The site stores amounts and balances as numeric(18, 6).
export const maxSharedCoins = 999_999_999_999;
export const maxWagerCoins = 1_000;
export const wagerLimitMessage = `You can wager up to ${maxWagerCoins.toLocaleString("en-US")} coins per game.`;

export const coinCents = (value) => Math.round(value * 100);
export const isCoinAmount = (value) =>
  typeof value === "number" &&
  Number.isSafeInteger(coinCents(value)) &&
  coinCents(value) / 100 === value;
export const isPositiveCoinAmount = (value) => isCoinAmount(value) && value > 0;
export const addCoins = (...amounts) =>
  amounts.reduce((total, amount) => total + coinCents(amount), 0) / 100;
export const payoutCoins = (stake, numerator, denominator = 1) =>
  Number((BigInt(coinCents(stake)) * BigInt(numerator)) / BigInt(denominator)) / 100;
