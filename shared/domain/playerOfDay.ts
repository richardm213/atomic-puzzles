const DAY_MS = 86_400_000;

export const nextUtcDay = (timestamp: number): number =>
  (Math.floor(timestamp / DAY_MS) + 1) * DAY_MS;
