import { createHash } from "node:crypto";

import { fishingSpots } from "./fishing-catalog.js";

const twoHours = 2 * 60 * 60 * 1000;
const locations = Object.keys(fishingSpots);
const channelAliases = new Map([
  ["harbor", "ocean"],
  ["offshore", "ocean"],
  ["gambling", "ocean"],
  ["casino", "ocean"],
  ["spam", "swamp"],
  ["bot-spam", "swamp"],
]);

export function defaultFishingSpot(channelId, channelName = "") {
  const name = channelName.toLowerCase();
  const tokens = name.split(/[^a-z]+/);
  const spot = tokens.find((token) => Object.hasOwn(fishingSpots, token));
  if (spot) return spot;
  const alias =
    channelAliases.get(name) ?? tokens.map((token) => channelAliases.get(token)).find(Boolean);
  if (alias) return alias;
  if (!channelId) return "ocean";
  const hash = createHash("sha256").update(String(channelId)).digest().readUInt16BE();
  return locations[hash % locations.length];
}

function weatherForPeriod(period) {
  const roll = createHash("sha256").update(`seaside-weather:${period}`).digest()[0] % 32;
  if (roll < 9) return "Clear";
  if (roll < 15) return "Rain";
  if (roll < 20) return "Storm";
  if (roll < 24) return "Snow";
  if (roll < 28) return "Fog";
  if (roll < 31) return "Windy";
  return "Heatwave";
}

export function fishingConditions(now = Date.now()) {
  // A full fishing day loops every 12 real hours, on UTC.
  const hour = new Date(now).getUTCHours() % 12;
  const time = hour < 3 ? "Night" : hour < 4 ? "Dawn" : hour < 11 ? "Day" : "Dusk";
  return { time, weather: weatherForPeriod(Math.floor(now / twoHours)) };
}

export function fishingForecast(now = Date.now()) {
  const next = Math.floor(now / twoHours) + 1;
  return Array.from({ length: 4 }, (_, index) => {
    const period = next + index;
    return { weather: weatherForPeriod(period), startsAt: period * twoHours };
  });
}
