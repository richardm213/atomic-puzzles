import { normalizeColorOrRange } from "./casino-rules.js";
import { editDistance } from "./edit-distance.js";

const usage = {
  alias: [".alias <name or @member>", ".alias max"],
  account: [".account <link|unlink|suggest> @member [username]", ".account link @member username"],
  baccarat: [".baccarat <amount> <player|banker|tie>", ".bac 10 banker"],
  baccaratgroup: [".bacg [amount] [player|banker|tie]", ".bacg 10 player"],
  bank: [".bank d <amount> · .bank w <amount> · .bank b", ".bank d 50"],
  betdraw: [".betdraw <amount> <red|black|high|low> [second guess]", ".bd 10 red high"],
  betflip: [".betflip <amount> <heads|tails>", ".bf 10 heads"],
  betstats: [".betstats [game]", ".bs roulette"],
  blackjack: [".bj <amount>", ".bj 10"],
  blackjackgroup: [".bjg [amount] or .bjg <hit|stand|double|split>", ".bjg 10"],
  coins: [".coins <username>", ".coins seaside_tiramisu"],
  double: [".double"],
  draw: [".draw"],
  flip: [".flip [count]", ".flip 10"],
  flipgroup: [".fg [amount] [heads|tails]", ".fg 10 heads"],
  gtm: [".gtm [filters|move|stop]", ".gtm nf3"],
  gtt: [".gtt [filters|move|stop]", ".gtt nf3"],
  gttg: [".gttg [filters] [-t seconds]", ".gttg -t 45"],
  betmode: [".bm [fast|slow]", ".bm fast"],
  gte: [
    ".gte [mode] [player] [-y year] [-o opening] [-t tournament year] [--time duration]",
    ".gte -t awc 2026",
  ],
  guess: [".guess <white Elo> <black Elo> [White player] [Black player]", ".guess 1800 1900"],
  fish: [".fish [harbor|reef|offshore|odds]", ".fish odds"],
  gift: [".gift <amount> <@member|site username> [note]", ".gift 25 @member Thanks!"],
  seize: [".seize <amount|all> @member [reason]", ".seize 25 @member"],
  give: [".give <amount> @member [note]", ".give 25 @member Thanks!"],
  help: [".help [page]", ".help 2"],
  hit: [".hit"],
  hold: [".hold <positions to keep>", ".hold 1 3 5"],
  last: [".last"],
  leaderboard: [".lb [page]", ".lb 2"],
  markets: [".markets"],
  networth: [".networth [@member]", ".net @member"],
  points: [".$ [@member]"],
  poker: [".poker <amount>", ".poker 10"],
  raffle: [".raffle <amount> <time>", ".raffle 100 5m"],
  rafflecur: [".rafflecur"],
  rafflejoin: [".rafflejoin"],
  roulette: [".roulette <amount> <number or bet>", ".r 10 red"],
  roulettegroup: [".rg [amount] [number or bet]", ".rg 10 red"],
  roulettehistory: [".roulette history [mine] [page]", ".rh mine"],
  shuffle: [".shuffle"],
  timely: [".timely"],
  slots: [".slots <amount>", ".slots 10"],
  split: [".split"],
  stand: [".stand"],
};

const side = /^(heads|tails|h|t)$/;
const baccaratBet = /^(player|banker|tie)$/;
const rouletteBet = /^(00|[0-9]|[12][0-9]|3[0-6]|red|black|odd|even|low|high|1st|2nd|3rd)$/;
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
  if (
    !guesses.length ||
    guesses.length > maxGuesses ||
    guesses.some((guess) => !choices.test(normalize(guess)))
  ) {
    return null;
  }
  const [commandFormat] = usage[command];
  return `${commandFormat.split(" ")[0]} ${amount} ${guesses.join(" ")}`;
}

export function commandAdvice(command, reason, args = []) {
  const spec = usage[command];
  if (!spec) return reason;
  const reversed = reversedBet(command, args);
  if (reversed)
    return [reason, `Put the amount first. Try \`${reversed}\`.`].filter(Boolean).join(" ");
  const [format, example] = spec;
  const hint = `Use \`${format}\`${example ? ` · Example: \`${example}\`` : ""}.`;
  return [reason, hint].filter(Boolean).join("\n");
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
