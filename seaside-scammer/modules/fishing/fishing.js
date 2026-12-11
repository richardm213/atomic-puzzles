import { addCoins, isCoinAmount } from "../../coin-limits.js";
import { setTimeout as delay } from "node:timers/promises";

import { fishIsAvailable, fishingSalvage, fishingSpots } from "./fishing-catalog.js";
import { defaultFishingSpot, fishingConditions } from "./fishing-world.js";
import { randomInt } from "../../game-random.js";

export const maxFishingLevel = 35;
export const specialCatchDenominator = 2000;
const xpThresholds = [0];
for (let step = 0; step < maxFishingLevel - 1; step++) {
  xpThresholds.push(xpThresholds[step] + 30 + 3 * step + Math.floor(1.5 * step ** 2));
}
const fishingXp = { Common: 10, Uncommon: 16, Rare: 25, Exceptional: 40, Special: 70 };

function progressAt(totalXp) {
  const next = xpThresholds.findIndex((threshold) => threshold > totalXp);
  const level = next === -1 ? maxFishingLevel : next;
  const start = xpThresholds[level - 1];
  return {
    level,
    totalXp,
    xp: totalXp - start,
    nextLevelXp: next === -1 ? null : xpThresholds[next] - start,
  };
}

// Nadeko publishes these base outcome weights. The species weights are specific to Seaside.
const outcomes = [
  { kind: "fish", name: "Fish", weight: 80 },
  { kind: "salvage", name: "Salvage", weight: 15 },
  { kind: "empty", name: "Empty cast", weight: 5 },
  { kind: "coin", name: "1 Discord coin", weight: 1 },
];
const rarities = [
  { name: "Common", weight: 100 },
  { name: "Uncommon", weight: 35 },
  { name: "Rare", weight: 12, unlockLevel: 6 },
  { name: "Exceptional", weight: 2, unlockLevel: 17 },
];
export const fishingRarities = rarities.map(({ name }) => name);
const totalWeight = (entries) => entries.reduce((total, { weight }) => total + weight, 0);

function outcomeWeights(level) {
  // Scale by 100 to preserve fractional weights in an integer draw.
  const bonus = Math.round(100 * (level - 1) / (maxFishingLevel - 1));
  return outcomes.map((outcome) => {
    let multiplier = 100;
    if (outcome.kind === "fish") multiplier = Math.min(bonus + 20, 100);
    if (outcome.kind === "salvage") multiplier = 200 - bonus;
    return { ...outcome, weight: outcome.weight * multiplier };
  });
}

function selectWeighted(entries, draw) {
  let ticket = draw(totalWeight(entries));
  for (const entry of entries) {
    if (ticket < entry.weight) return entry;
    ticket -= entry.weight;
  }
  throw new RangeError("Invalid fishing roll.");
}

function availableFish(spot, level, conditions) {
  return fishingSpots[spot].fish.flatMap((species, index) => {
    const { name: rarity, weight: base, unlockLevel } = rarities[index];
    const multiplier = unlockLevel === undefined
      ? 1
      : Math.max(0, (level - unlockLevel + 1) / (maxFishingLevel - unlockLevel + 1));
    const weight = Math.round(100 * base * multiplier);
    return weight
      ? species.filter((name) => fishIsAvailable(name, conditions)).map((name) => ({
          name, rarity, weight,
        }))
      : [];
  });
}

export function fishingOdds(spot, level, conditions = fishingConditions()) {
  const specialName = fishingSpots[spot].special;
  const specialChance = specialName && fishIsAvailable(specialName, conditions)
    ? 1 / specialCatchDenominator
    : 0;
  const availableOutcomes = outcomeWeights(level);
  const outcomeTotal = totalWeight(availableOutcomes);
  const fishRate = (availableOutcomes[0].weight / outcomeTotal) * (1 - specialChance);
  const totalFishRate = fishRate + specialChance;
  const fish = availableFish(spot, level, conditions);
  const fishTotal = totalWeight(fish);
  return {
    outcomes: availableOutcomes.map(({ name, weight }) => ({
      name,
      chance: (weight / outcomeTotal) * (1 - specialChance),
    })),
    rarities: rarities.map(({ name, unlockLevel }) => {
      const chance = totalWeight(fish.filter(({ rarity }) => rarity === name)) / fishTotal;
      const castChance = fishRate * chance;
      return { name, unlockLevel, chance: castChance / totalFishRate, castChance };
    }),
    special: specialName ? { name: specialName, castChance: specialChance } : null,
  };
}

export function castLine(spot, level, roll = randomInt, conditions = fishingConditions()) {
  const { name, special } = fishingSpots[spot];
  if (special && fishIsAvailable(special, conditions) && roll(specialCatchDenominator) === 0) {
    return { kind: "fish", name: special, rarity: "Special", spot: name, coins: 0 };
  }
  const { kind } = selectWeighted(outcomeWeights(level), roll);
  if (kind === "fish") {
    const { name: species, rarity } = selectWeighted(availableFish(spot, level, conditions), roll);
    return { kind, name: species, rarity, spot: name, coins: 0 };
  }
  if (kind === "salvage") {
    const item = selectWeighted(fishingSalvage, roll);
    return { kind, name: item.name, spot: name, coins: 0 };
  }
  return { kind, spot: name, coins: kind === "coin" ? 1 : 0 };
}

export function createFishing(db, transaction, balance, saveBalance, roll = randomInt) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fishing_casts (
      event_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      cast_at INTEGER NOT NULL,
      result TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS fishing_progress (
      user_id TEXT PRIMARY KEY,
      xp INTEGER NOT NULL CHECK (xp >= 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS fishing_channel_spots (
      channel_id TEXT PRIMARY KEY,
      spot TEXT NOT NULL
    ) STRICT;
  `);
  transaction(() => {
    const existing = db.prepare(
      "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'fishing_catch_counts'",
    );
    if (existing.get()) return;
    db.exec(`
      CREATE TABLE fishing_catch_counts (
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        catches INTEGER NOT NULL,
        PRIMARY KEY (user_id, name)
      ) STRICT;
      INSERT INTO fishing_catch_counts (user_id, name, catches)
      SELECT user_id, json_extract(result, '$.name'), COUNT(*)
      FROM fishing_casts
      WHERE json_extract(result, '$.kind') IN ('fish', 'salvage')
        AND json_type(result, '$.name') = 'text'
      GROUP BY user_id, json_extract(result, '$.name');
    `);
  });
  const find = db.prepare("SELECT user_id, result FROM fishing_casts WHERE event_id = ?");
  const record = db.prepare("INSERT INTO fishing_casts VALUES (?, ?, ?, ?)");
  const recordCatch = db.prepare(`
    INSERT INTO fishing_catch_counts (user_id, name, catches) VALUES (?, ?, 1)
    ON CONFLICT (user_id, name) DO UPDATE SET catches = catches + 1
  `);
  const readCollection = db.prepare(`
    SELECT name, catches FROM fishing_catch_counts
    WHERE user_id = ? ORDER BY catches DESC, name COLLATE NOCASE
  `);
  const readLeaderboard = db.prepare(`
    SELECT user_id AS userId, COUNT(*) AS uniqueCatches, SUM(catches) AS totalCatches
    FROM fishing_catch_counts
    GROUP BY user_id
    ORDER BY uniqueCatches DESC, totalCatches DESC, user_id
  `);
  // XP starts fresh. Legacy skill and catch receipts are kept for history.
  const readXp = db.prepare("SELECT xp FROM fishing_progress WHERE user_id = ?");
  const saveXp = db.prepare(`
    INSERT INTO fishing_progress (user_id, xp) VALUES (?, ?)
    ON CONFLICT (user_id) DO UPDATE SET xp = excluded.xp
  `);
  const progress = (user) => progressAt(readXp.get(user)?.xp ?? 0);
  const readSpot = db.prepare("SELECT spot FROM fishing_channel_spots WHERE channel_id = ?");
  const saveSpot = db.prepare(`
    INSERT INTO fishing_channel_spots (channel_id, spot) VALUES (?, ?)
    ON CONFLICT (channel_id) DO UPDATE SET spot = excluded.spot
  `);
  const clearSpot = db.prepare("DELETE FROM fishing_channel_spots WHERE channel_id = ?");
  const channelSpot = (id, name) => readSpot.get(id ?? "")?.spot ?? defaultFishingSpot(id, name);
  function setChannelSpot(id, spot) {
    if (spot === "auto") clearSpot.run(id);
    else if (Object.hasOwn(fishingSpots, spot)) saveSpot.run(id, spot);
    else throw new RangeError("Unknown fishing spot.");
  }

  function settle(id, user, spot, now = Date.now()) {
    return transaction(() => {
      const prior = find.get(id);
      if (prior) {
        return prior.user_id === user
          ? JSON.parse(prior.result)
          : { error: "Invalid fishing cast." };
      }

      const previous = progress(user);
      const conditions = fishingConditions(now);
      const result = { ...castLine(spot, previous.level, roll, conditions), ...conditions };
      if (result.coins) {
        const nextBalance = addCoins(balance(user), result.coins);
        if (!isCoinAmount(nextBalance)) return { error: "Your coin balance is too large." };
        saveBalance(user, nextBalance);
      }
      if (result.kind === "fish" || result.kind === "salvage") {
        recordCatch.run(user, result.name);
        result.xpEarned = result.kind === "salvage" ? 6 : fishingXp[result.rarity];
        result.progress = progressAt(previous.totalXp + result.xpEarned);
        result.levelUp = result.progress.level > previous.level;
        saveXp.run(user, result.progress.totalXp);
      }
      record.run(id, user, now, JSON.stringify(result));
      return result;
    });
  }
  return {
    settle,
    progress,
    channelSpot,
    setChannelSpot,
    collection: (user) => readCollection.all(user),
    leaderboard: () => readLeaderboard.all(),
  };
}

export function createFishingSession(settle, wait = () => delay(1000 * randomInt(3, 6))) {
  const active = new Map();
  const channels = new Set();
  return {
    channelBusy: (channel) => channels.has(channel),
    async cast(id, user, spot, now = Date.now(), onCast, channel) {
      if (!Object.hasOwn(fishingSpots, spot)) return { error: "This channel has no fishing spot." };
      if (active.has(user)) return { error: "You already have a line in the water." };

      const cast = wait().then(() => settle(id, user, spot, now));
      active.set(user, cast);
      if (channel) channels.add(channel);
      try {
        onCast?.({ spot: fishingSpots[spot].name, ...fishingConditions(now) });
        return await cast;
      } finally {
        active.delete(user);
        if (channel) channels.delete(channel);
      }
    },
    async idle() {
      await Promise.allSettled(active.values());
    },
  };
}
