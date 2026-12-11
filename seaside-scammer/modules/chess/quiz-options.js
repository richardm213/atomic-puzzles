import { modeLabels } from "../../../src/constants/matches.ts";
import { isAtomicUsername } from "../economy/accounts.js";
import { findAliasOwner } from "../economy/alias-command.js";
import { parseEloClock } from "./elo-archive.js";
import { parseEloOpening } from "./elo-openings.js";
import { findEloTournaments } from "./elo-tournaments.js";

const modeAliases = new Map([
  ...Object.keys(modeLabels).map((mode) => [mode, mode]),
  ["hyper", "hyperbullet"],
  ["ultra", "ultrabullet"],
  ["wr", "wolfrandom"],
  ["960", "atomic960"],
]);
const timeUnits = { s: 1_000, m: 60_000, h: 3_600_000 };
const roundFlags = new Map([
  ["--time", "duration"],
  ["-tc", "clockFilter"],
  ["--tc", "clockFilter"],
  ["--time-control", "clockFilter"],
  ["-p", "player"],
  ["--player", "player"],
  ["-y", "year"],
  ["--year", "year"],
  ["-o", "opening"],
  ["--opening", "opening"],
  ["-t", "tournament"],
  ["--tournament", "tournament"],
]);
const unquote = (value) => value?.replace(/^(["'])(.*)\1$/, "$2");
const yearValue = (text) => (/^[1-9]\d{3}$/.test(text ?? "") ? Number(text) : null);
const durationValue = (text) => {
  const parsed = /^([1-9]\d*)([smh]?)$/.exec(text ?? "");
  if (!parsed) return null;
  const duration = Number(parsed[1]) * timeUnits[parsed[2] || "s"];
  return Number.isSafeInteger(duration) &&
    Number.isFinite(new Date(Date.now() + duration + 300_000).getTime())
    ? duration
    : null;
};
const mention = /^<@!?\d{17,20}>$/;

export function parseEloRoundOptions(
  args,
  { timed = true, theory = false, theoryGroup = false } = {},
) {
  const tokens = args.join(" ").match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  const options = {};
  for (let index = 0; index < tokens.length; index++) {
    const item = unquote(tokens[index]);
    const [flag, inline] = item.split(/=(.*)/s, 2);
    const groupTime =
      theoryGroup &&
      flag === "-t" &&
      /^\d+[smh]?$/.test(unquote(inline ?? tokens[index + 1]) ?? "");
    const field = groupTime ? "duration" : roundFlags.get(flag);
    let value;
    if (field) {
      value = unquote(inline ?? tokens[++index]);
      if (!value || value.startsWith("-") || options[field] !== undefined) return null;
    } else if (item.startsWith("-")) return null;

    if (field === "clockFilter") {
      const mode = modeAliases.get(value);
      if (mode && !options.mode) options.mode = mode;
      else if (parseEloClock(value) && !options.timeControl) options.timeControl = value;
      else return null;
    } else if (field === "player") {
      if (value.length > 100) return null;
      options.player = value;
    } else if (field === "year") {
      options.year = yearValue(value);
      if (!options.year) return null;
    } else if (field === "opening") {
      options.opening = parseEloOpening(value);
      if (!options.opening) return null;
      while (tokens[index + 1] && !tokens[index + 1].startsWith("-")) {
        const joined = `${value} ${unquote(tokens[index + 1])}`;
        const opening = parseEloOpening(joined);
        if (!opening) break;
        options.opening = opening;
        value = joined;
        index++;
      }
    } else if (field === "tournament") {
      options.tournament = { name: value };
      const year = yearValue(tokens[index + 1]);
      if (year) {
        options.tournament.year = year;
        index++;
      }
    } else if (!field && modeAliases.has(item)) {
      if (options.mode) return null;
      options.mode = modeAliases.get(item);
    } else if (field === "duration" || /^\d+[smh]?$/.test(item)) {
      if (!timed || options.duration !== undefined) return null;
      options.duration = durationValue(value ?? item);
      if (options.duration === null) return null;
    } else if (parseEloClock(item)) {
      if (options.timeControl) return null;
      options.timeControl = item;
    } else if (theory && (item === "white" || item === "black")) {
      if (options.side) return null;
      options.side = item;
    } else {
      const opening = theory && !options.opening ? parseEloOpening(item) : null;
      if (opening) options.opening = opening;
      else if (!options.player && (isAtomicUsername(item) || mention.test(item)))
        options.player = item;
      else return null;
    }
  }

  return {
    mode: undefined,
    timeControl: undefined,
    ...(timed ? { duration: theoryGroup ? 30_000 : 45_000 } : {}),
    ...options,
  };
}

export async function resolveQuizFilters(options, message, links) {
  let player;
  if (options.player) {
    const requested = options.player.toLowerCase();
    const owner = await findAliasOwner(links, message, requested);
    if (owner.alternatives?.length > 1)
      return { error: "That name matches multiple players. Use a main account or @member." };
    const canonical = owner.canonical ?? (isAtomicUsername(requested) ? requested : null);
    if (!canonical) return { error: "No linked player or archived alias matched that name." };
    player = {
      canonical,
      requested,
      aliases: [...(owner.rows ?? []).map(({ alias }) => alias?.toLowerCase()).filter(Boolean)],
    };
  }

  let tournaments;
  if (options.tournament) {
    tournaments = await findEloTournaments(
      options.tournament.name,
      options.tournament.year ?? options.year,
    );
    if (!tournaments.length) return { error: "No tournament matched that name and year." };
  }

  return { ...options, player, tournaments };
}
