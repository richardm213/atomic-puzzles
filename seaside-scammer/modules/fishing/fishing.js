import { isCoinAmount, maxSharedCoins } from "../../coin-limits.js";
import { setTimeout as delay } from "node:timers/promises";

import { fishIsAvailable, fishingSalvage, fishingSpots } from "./fishing-catalog.js";
import { defaultFishingSpot, fishingConditions } from "./fishing-world.js";
import { randomInt } from "../../game-random.js";

export const maxFishingLevel = 35;
export const maxDailyFishingCasts = 1_000;
export const rareCatchTickets = 10_000;
const dayInMilliseconds = 24 * 60 * 60 * 1000;
const specialCatchDenominator = 2_000;
const xpThresholds = [0];
for (let step = 0; step < maxFishingLevel - 1; step++) {
  xpThresholds.push(xpThresholds[step] + 30 + 3 * step + Math.floor(1.5 * step ** 2));
}
const fishingXp = { Common: 10, Uncommon: 16, Rare: 25, Exceptional: 40, Special: 70, Treasure: 70 };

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
const salvageAt = (spot) => fishingSalvage.filter(({ spot: habitat }) => !habitat || habitat === spot);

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

// Special fish and treasure share one roll. Each eligible rare catch keeps its
// advertised chance per cast, even as other catches unlock.
function rareCatches(spot, level, conditions) {
  const { special, treasures } = fishingSpots[spot];
  return [
    ...(special ? [{
      kind: "fish", name: special, rarity: "Special", coins: 0,
      weight: fishIsAvailable(special, conditions) ? rareCatchTickets / specialCatchDenominator : 0,
    }] : []),
    ...treasures.map(({ oneIn, unlockLevel, ...treasure }) => ({
      kind: "treasure", rarity: "Treasure", unlockLevel, ...treasure,
      weight: level >= unlockLevel ? rareCatchTickets / oneIn : 0,
    })),
  ];
}

export function fishingOdds(spot, level, conditions = fishingConditions()) {
  const rare = rareCatches(spot, level, conditions);
  const standardChance = 1 - totalWeight(rare) / rareCatchTickets;
  const special = rare.find(({ kind }) => kind === "fish");
  const specialChance = (special?.weight ?? 0) / rareCatchTickets;
  const availableOutcomes = outcomeWeights(level);
  const outcomeTotal = totalWeight(availableOutcomes);
  const salvageRate = (availableOutcomes[1].weight / outcomeTotal) * standardChance;
  const salvage = salvageAt(spot);
  const salvageTotal = totalWeight(salvage);
  const fishRate = (availableOutcomes[0].weight / outcomeTotal) * standardChance;
  const totalFishRate = fishRate + specialChance;
  const fish = availableFish(spot, level, conditions);
  const fishTotal = totalWeight(fish);
  return {
    outcomes: availableOutcomes.map(({ name, weight }) => ({
      name,
      chance: (weight / outcomeTotal) * standardChance,
    })),
    rarities: rarities.map(({ name, unlockLevel }) => {
      const chance = totalWeight(fish.filter(({ rarity }) => rarity === name)) / fishTotal;
      const castChance = fishRate * chance;
      return { name, unlockLevel, chance: castChance / totalFishRate, castChance };
    }),
    special: special ? { name: special.name, castChance: specialChance } : null,
    pearls: salvage.filter(({ coins }) => coins).map(({ name, coins, weight }) => ({
      name,
      coins,
      castChance: salvageRate * weight / salvageTotal,
    })),
    treasures: rare.filter(({ kind }) => kind === "treasure").map(
      ({ name, icon, coins, unlockLevel, weight }) => ({
        name, icon, coins, unlockLevel, castChance: weight / rareCatchTickets,
      }),
    ),
  };
}

export function castLine(spot, level, roll = randomInt, conditions = fishingConditions()) {
  const { name } = fishingSpots[spot];
  const rare = rareCatches(spot, level, conditions);
  if (totalWeight(rare)) {
    let ticket = roll(rareCatchTickets);
    for (const { kind, name: catchName, rarity, coins, icon, weight } of rare) {
      if (ticket < weight) {
        return { kind, name: catchName, rarity, spot: name, coins, ...(icon ? { icon } : {}) };
      }
      ticket -= weight;
    }
  }
  const { kind } = selectWeighted(outcomeWeights(level), roll);
  if (kind === "fish") {
    const { name: species, rarity } = selectWeighted(availableFish(spot, level, conditions), roll);
    return { kind, name: species, rarity, spot: name, coins: 0 };
  }
  if (kind === "salvage") {
    const item = selectWeighted(salvageAt(spot), roll);
    return { kind, name: item.name, spot: name, coins: item.coins ?? 0 };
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
    CREATE INDEX IF NOT EXISTS fishing_casts_user_time ON fishing_casts (user_id, cast_at);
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
      WHERE json_extract(result, '$.kind') IN ('fish', 'salvage', 'treasure')
        AND json_type(result, '$.name') = 'text'
      GROUP BY user_id, json_extract(result, '$.name');
    `);
  });
  const find = db.prepare("SELECT user_id, result FROM fishing_casts WHERE event_id = ?");
  const countCasts = db.prepare(`
    SELECT COUNT(*) AS total FROM fishing_casts
    WHERE user_id = ? AND cast_at >= ? AND cast_at < ?
  `);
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

  function dailyLimitError(user, now) {
    const start = Math.floor(now / dayInMilliseconds) * dayInMilliseconds;
    const reset = start + dayInMilliseconds;
    if (countCasts.get(user, start, reset).total < maxDailyFishingCasts) return;
    return {
      error: `You’ve reached the daily fishing limit of ${maxDailyFishingCasts.toLocaleString("en-US")} casts. It resets <t:${reset / 1000}:R> at midnight UTC.`,
    };
  }

  function settle(id, user, spot, now = Date.now()) {
    return transaction(() => {
      const prior = find.get(id);
      if (prior) {
        return prior.user_id === user
          ? JSON.parse(prior.result)
          : { error: "Invalid fishing cast." };
      }
      const limit = dailyLimitError(user, now);
      if (limit) return limit;

      const previous = progress(user);
      const conditions = fishingConditions(now);
      const result = { ...castLine(spot, previous.level, roll, conditions), ...conditions };
      const collected =
        result.kind === "fish" || result.kind === "salvage" || result.kind === "treasure";
      if (collected) {
        result.xpEarned = result.kind === "salvage" ? 6 : fishingXp[result.rarity];
        result.progress = progressAt(previous.totalXp + result.xpEarned);
        result.levelUp = result.progress.level > previous.level;
        if (result.levelUp) {
          const gained = result.progress.level - previous.level;
          result.levelUpCoins = (gained * (previous.level + 1 + result.progress.level)) / 2;
        }
      }

      const reward = result.coins + (result.levelUpCoins ?? 0);
      if (reward) {
        const nextBalance = balance(user) + reward;
        if (!isCoinAmount(nextBalance) || nextBalance > maxSharedCoins) {
          return { error: "Your coin balance is too large." };
        }
        saveBalance(user, nextBalance);
      }
      if (collected) {
        recordCatch.run(user, result.name);
        saveXp.run(user, result.progress.totalXp);
      }
      record.run(id, user, now, JSON.stringify(result));
      return result;
    });
  }
  return {
    settle,
    checkDailyLimit: (id, user, now) => (find.get(id) ? undefined : dailyLimitError(user, now)),
    progress,
    channelSpot,
    setChannelSpot,
    collection: (user) => readCollection.all(user),
    leaderboard: () => readLeaderboard.all(),
  };
}

export function createFishingSession(settle, wait = () => delay(1000 * randomInt(3, 6))) {
  const active = new Map();
  const channels = new Map();
  return {
    channelBusy: (channel) => channels.has(channel),
    async cast(id, user, spot, now = Date.now(), onCast, channel) {
      if (!Object.hasOwn(fishingSpots, spot)) return { error: "This channel has no fishing spot." };
      if (active.has(user)) return { error: "You already have a line in the water." };

      const cast = wait().then(() => settle(id, user, spot, now));
      active.set(user, cast);
      if (channel) channels.set(channel, (channels.get(channel) ?? 0) + 1);
      try {
        onCast?.({ spot: fishingSpots[spot].name, ...fishingConditions(now) });
        return await cast;
      } finally {
        active.delete(user);
        if (channel) {
          const remaining = channels.get(channel) - 1;
          if (remaining) channels.set(channel, remaining);
          else channels.delete(channel);
        }
      }
    },
    async idle() {
      await Promise.allSettled(active.values());
    },
  };
}
