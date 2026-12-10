import { randomInt } from "node:crypto";

export const fishingCooldownMs = 45_000;

const spots = {
  harbor: {
    name: "Harbor",
    fish: ["European seabass", "Sand smelt", "Gilthead bream", "Striped red mullet"],
  },
  reef: {
    name: "Reef",
    fish: ["Bicolor damselfish", "Bluehead wrasse", "French angelfish", "Spotted trunkfish"],
  },
  offshore: {
    name: "Offshore",
    fish: ["Atlantic mackerel", "Skipjack tuna", "Mahi-mahi", "Opah"],
  },
};
// Nadeko publishes these base outcome weights. The species weights are specific to Seaside.
const outcomes = [
  { kind: "fish", name: "Fish", weight: 80 },
  { kind: "salvage", name: "Salvage", weight: 15 },
  { kind: "empty", name: "Empty cast", weight: 5 },
  { kind: "coin", name: "1 Discord coin", weight: 1 },
];
const rarities = [
  { name: "Common", weight: 70 },
  { name: "Uncommon", weight: 22 },
  { name: "Rare", weight: 7 },
  { name: "Exceptional", weight: 1 },
];
const salvage = ["A piece of sea glass", "A brass swivel", "A scrap of driftwood"];
const totalWeight = (entries) => entries.reduce((total, { weight }) => total + weight, 0);

function weightedIndex(entries, draw) {
  let ticket = draw(totalWeight(entries));
  for (const [index, { weight }] of entries.entries()) {
    if (ticket < weight) return index;
    ticket -= weight;
  }
  throw new RangeError("Invalid fishing roll.");
}

export function fishingOdds() {
  const outcomeTotal = totalWeight(outcomes);
  const fishRate = outcomes[0].weight / outcomeTotal;
  const rarityTotal = totalWeight(rarities);
  return {
    outcomes: outcomes.map(({ name, weight }) => ({
      name,
      weight,
      total: outcomeTotal,
      chance: weight / outcomeTotal,
    })),
    rarities: rarities.map(({ name, weight }) => ({
      name,
      weight,
      total: rarityTotal,
      castChance: (fishRate * weight) / rarityTotal,
    })),
  };
}

export function castLine(spot, roll = randomInt) {
  const { name, fish } = spots[spot];
  const { kind } = outcomes[weightedIndex(outcomes, roll)];
  if (kind === "fish") {
    const index = weightedIndex(rarities, roll);
    return { kind, name: fish[index], rarity: rarities[index].name, spot: name, coins: 0 };
  }
  if (kind === "salvage")
    return { kind, name: salvage[roll(salvage.length)], spot: name, coins: 0 };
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
    CREATE INDEX IF NOT EXISTS fishing_casts_user_time ON fishing_casts(user_id, cast_at DESC);
  `);
  const find = db.prepare("SELECT user_id, result FROM fishing_casts WHERE event_id = ?");
  const latest = db.prepare(
    "SELECT cast_at FROM fishing_casts WHERE user_id = ? ORDER BY cast_at DESC LIMIT 1",
  );
  const record = db.prepare("INSERT INTO fishing_casts VALUES (?, ?, ?, ?)");

  return (id, user, spot = "harbor", now = Date.now()) => {
    if (!Object.hasOwn(spots, spot)) return { error: "Use `.fish [harbor|reef|offshore]`." };
    return transaction(() => {
      const prior = find.get(id);
      if (prior) {
        return prior.user_id === user
          ? JSON.parse(prior.result)
          : { error: "Invalid fishing cast." };
      }

      const last = latest.get(user);
      if (last && last.cast_at + fishingCooldownMs > now) {
        return { nextAt: last.cast_at + fishingCooldownMs };
      }
      const result = castLine(spot, roll);
      if (result.coins) {
        const nextBalance = balance(user) + result.coins;
        if (!Number.isSafeInteger(nextBalance)) return { error: "Your coin balance is too large." };
        saveBalance(user, nextBalance);
      }
      record.run(id, user, now, JSON.stringify(result));
      return result;
    });
  };
}
