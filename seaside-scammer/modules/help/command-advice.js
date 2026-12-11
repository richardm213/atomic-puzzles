import { commands } from "../../command-registry.js";
import {
  isBaccaratBet,
  normalizeBaccaratBet,
  normalizeColorOrRange,
} from "../gambling/casino-rules.js";
import { editDistance } from "./edit-distance.js";

const side = /^(heads|tails|h|t)$/;
const baccaratBet = (guesses) => isBaccaratBet(normalizeBaccaratBet(guesses.join(" ")));
const rouletteBet = /^([0-9]|[12][0-9]|3[0-6]|red|black|odd|even|low|high|1st|2nd|3rd)$/;
const drawBet = /^(red|black|high|low)$/;
const reversibleBets = {
  baccarat: baccaratBet,
  baccaratgroup: baccaratBet,
  betdraw: drawBet,
  betflip: side,
  flipgroup: side,
  roulette: rouletteBet,
  roulettegroup: rouletteBet,
};

function reversedBet(command, args) {
  const choices = reversibleBets[command];
  const amount = args.at(-1);
  if (!choices || !/^(all|[1-9]\d*)$/.test(amount ?? "")) return null;
  const normalize =
    choices === rouletteBet || choices === drawBet ? normalizeColorOrRange : (guess) => guess;
  const guesses = args.slice(0, -1);
  const maxGuesses = command === "betdraw" ? 2 : 1;
  const valid =
    choices === baccaratBet
      ? baccaratBet(guesses)
      : guesses.length > 0 &&
        guesses.length <= maxGuesses &&
        guesses.every((guess) => choices.test(normalize(guess)));
  if (!valid) return null;
  const [commandFormat] = commands.get(command)?.usage;
  return `${commandFormat.split(" ")[0]} ${amount} ${guesses.join(" ")}`;
}

export function commandAdvice(command, reason, args = []) {
  const spec = commands.get(command)?.usage;
  if (!spec) return reason;
  const reversed = reversedBet(command, args);
  if (reversed)
    return [reason, `Put the amount first. Try \`${reversed}\`.`].filter(Boolean).join(" ");
  const [format, example] = spec;
  const hint = `Use \`${format}\`${example ? ` · Example: \`${example}\`` : ""}.`;
  const baccarat = command === "baccarat" || command === "baccaratgroup";
  const choices = baccarat
    ? "Bets: player, banker, tie, player pair, banker pair, either pair, perfect pair."
    : "";
  return [reason, hint, choices].filter(Boolean).join("\n");
}

export function suggestCommand(typed, knownCommands, aliases) {
  if (!/^[a-z][a-z0-9-]{2,22}$/.test(typed)) return null;
  const distances = new Map();
  for (const [name, canonical] of [
    ...Array.from(knownCommands, (name) => [name, name]),
    ...aliases,
  ]) {
    if (name.length < 2 || (name.length === 2 && typed.length !== 3)) continue;
    const distance = editDistance(typed, name);
    if (distance <= (typed.length >= 6 && name.length >= 6 ? 2 : 1)) {
      distances.set(canonical, Math.min(distances.get(canonical) ?? Infinity, distance));
    }
  }
  if (!distances.size) return null;

  const best = Math.min(...distances.values());
  const matches = [...distances].filter(([, distance]) => distance === best).map(([name]) => name);
  if (matches.length === 1) return commandAdvice(matches[0], `Did you mean \`.${matches[0]}\`?`);
  if (matches.length > 3) return null;
  return `Did you mean ${matches.map((name) => `\`.${name}\``).join(" or ")}? Use \`.help\` for examples.`;
}
