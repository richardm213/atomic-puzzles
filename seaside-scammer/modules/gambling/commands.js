import { isPositiveCoinAmount } from "../../coin-limits.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } from "discord.js";

import {
  baccaratBetLabel,
  isSlotStyle,
  normalizeBaccaratBet,
  normalizeColorOrRange,
  slotJackpotPairMultiplier,
  slotMultipliers,
} from "./casino-rules.js";
import { commandAdvice } from "../help/command-advice.js";
import { resolveCommand } from "../../command-registry.js";
import {
  canEmbedResult,
  cappedInteger,
  format,
  noMentions,
  parseCoinAmount,
  reply,
} from "../../command-utils.js";
import { coinEmoji } from "../../coin-emoji.js";
import { configureCoin } from "./coin-discord.js";
import { groupPayload } from "./group-display.js";
import { holdemReceiptText, pokerCommand } from "./poker-discord.js";
import { resultPayload } from "./result-image.js";
import { betStatsCommand, showRouletteHistory } from "./stats.js";
import { coinDuelGames, oppositeDuelBet } from "./coin-duels.js";
import { showPnlLeaderboard } from "../economy/leaderboard.js";

const coinSides = new Map([
  ["heads", "heads"],
  ["h", "heads"],
  ["tails", "tails"],
  ["t", "tails"],
]);
const simpleGames = new Set(["betflip", "betdraw", "baccarat", "roulette", "slots"]);

async function openCoinDuel(games, message, game, args, onGroupChange) {
  const invite = /^<@!?(\d{17,20})>$/.exec(args[0] ?? "")?.[1];
  const [amount, rawChoice, ...extra] = invite ? args.slice(1) : args;
  const choice = game === "betflip" ? coinSides.get(rawChoice) : normalizeColorOrRange(rawChoice);
  const stake = parseCoinAmount(amount);
  if (extra.length || !isPositiveCoinAmount(stake) || !oppositeDuelBet(game, choice)) {
    const choices = coinDuelGames[game].sides.flat().join("|");
    return reply(message, `Use \`.${game} duel [@member] <amount> <${choices}>\`.`);
  }
  if (invite) {
    if (invite === message.author.id) return reply(message, "Choose another player for a duel.");
    const member = await message.guild?.members.fetch(invite).catch(() => null);
    if (!member || member.user.bot) return reply(message, "Choose a person in this server.");
  }
  const result = await games.groups.openCoinDuel(
    message.id, message.channelId, message.author.id, game, stake, choice, invite,
  );
  if (result.error) return reply(message, result.error);
  onGroupChange?.();
}

const parseStake = (value) => (value === "all" ? value : parseCoinAmount(value));

async function placeWager(message, place) {
  const result = await place();
  if (!result.confirmation) return result;

  const { confirmation } = result;
  const amount = `**${format.format(confirmation.stake)} coins**`;
  const controls = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("wager-confirm")
      .setLabel("Confirm bet")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("wager-cancel")
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Secondary),
  );
  const prompt = await message.reply({
    content: `Bet ${amount}? Confirm within 30 seconds.`,
    components: [controls],
    allowedMentions: noMentions,
    nonce: `w${message.id}`,
    enforceNonce: true,
  });
  const decision = await prompt
    .awaitMessageComponent({
      componentType: ComponentType.Button,
      filter: (interaction) =>
        interaction.user.id === message.author.id &&
        ["wager-confirm", "wager-cancel"].includes(interaction.customId),
      time: 30_000,
    })
    .catch(() => null);

  if (!decision) {
    await prompt
      .edit({ content: `The bet for ${amount} expired.`, components: [] })
      .catch(() => {});
    return null;
  }
  const confirmed = decision.customId === "wager-confirm";
  await decision.update({
    content: confirmed ? `Checking the bet for ${amount}…` : `Cancelled the bet for ${amount}.`,
    components: [],
  });
  if (!confirmed) return null;
  try {
    const placed = await place(confirmation);
    await prompt
      .edit({
        content: placed.error
          ? `The bet for ${amount} wasn’t placed.`
          : `Placed the bet for ${amount}.`,
        components: [],
      })
      .catch(() => {});
    return placed;
  } catch (error) {
    await prompt
      .edit({ content: `Couldn’t confirm the bet for ${amount}.`, components: [] })
      .catch(() => {});
    throw error;
  }
}

function parseBet(kind, guesses) {
  if (kind === "betdraw") return guesses.map(normalizeColorOrRange);
  if (kind === "baccarat") return normalizeBaccaratBet(guesses.join(" "));
  if (guesses.length !== 1) return undefined;
  if (kind === "betflip") return coinSides.get(guesses[0]);
  if (kind === "roulette") {
    const [bet] = guesses;
    if (bet === "00") throw new RangeError("Roulette uses a single zero (0).");
    return /^\d/.test(bet) ? cappedInteger(bet) : normalizeColorOrRange(bet);
  }
  return guesses[0];
}

function showSlotStyle(games, message, args) {
  const user = message.author.id;
  const style = args[0] === "player" ? "players" : args[0];
  if (args.length > 1 || (style !== undefined && !isSlotStyle(style))) {
    return reply(message, "Use \`.slots style <classic|emotes|players>\`.");
  }
  if (style !== undefined) games.setSlotStyle(user, style);
  const selected = style ?? games.slotStyle(user);
  const jackpot = Object.keys(slotMultipliers[selected]).at(-1);
  const payouts = Object.entries(slotMultipliers[selected])
    .map(([symbol, multiplier]) => `${symbol} ${multiplier}×`)
    .join(" · ");
  return reply(
    message,
    [
      `Slots style: **${selected}**`,
      `Three matching reels pay: ${payouts}`,
      `Two **${jackpot}** pay ${slotJackpotPairMultiplier}×. Other pairs return your bet.`,
      "Switch with \`.slots style <classic|emotes|players>\`.",
    ].join("\n"),
  );
}

export async function showResult(message, result, games) {
  if (!result) return reply(message, "You haven't played a round yet.");
  if (result.error) return reply(message, result.error);
  if (result.variant === "holdem") return reply(message, holdemReceiptText(result));
  const view =
    result.kind === "betflip" ? { ...result, coinAppearance: games?.coinAppearance(message.author.id) } : result;
  const { content, files, embeds } = await resultPayload(view, canEmbedResult(message.channel));
  return reply(message, content, files, [], embeds);
}

export const groupCommands = {
  blackjackgroup: "blackjack",
  flipgroup: "betflip",
  roulettegroup: "roulette",
  baccaratgroup: "baccarat",
};
const groupKinds = new Set(Object.values(groupCommands));
const speedCommands = new Set([
  ...simpleGames,
  ...Object.keys(groupCommands),
  "blackjack",
  "poker",
]);
const blackjackMoves = new Set(["hit", "stand", "double", "split"]);
export function groupKind(command) {
  return Object.hasOwn(groupCommands, command) ? groupCommands[command] : command;
}

function matchingGroup(games, channel, kind) {
  const table = games.groups.current(channel, kind);
  return table?.state.solo ? null : table;
}

export function isImmediateGroupCommand(games, message, command, args) {
  const kind = groupKind(command);
  const stake = parseStake(args[0]);
  if (
    groupKinds.has(kind) &&
    args.length === (kind === "blackjack" ? 1 : 2) &&
    (isPositiveCoinAmount(stake) || stake === "all") &&
    matchingGroup(games, message.channelId, kind)?.state.stage === "lobby"
  ) {
    return true;
  }
  const groupCommand = command === "blackjack" || command === "blackjackgroup";
  const move = groupCommand ? resolveCommand(args[0]) : command;
  if (args.length !== (groupCommand ? 1 : 0) || !blackjackMoves.has(move)) return false;
  const table = games.groups.current(message.channelId, "blackjack");
  return (
    table?.state.stage === "turn" &&
    table.state.seats[table.state.turn.seat].user === message.author.id
  );
}

async function groupCommand(games, message, kind, args, onGroupChange, tableId) {
  const channel = message.channelId;
  const user = message.author.id;
  if (kind === "blackjack" && blackjackMoves.has(resolveCommand(args[0]))) {
    const action = resolveCommand(args[0]);
    if (args.length !== 1)
      return reply(message, commandAdvice("blackjackgroup", "Enter one move at a time."));
    const result = await games.groups.act(message.id, channel, user, action);
    if (result.error) return reply(message, result.error);
    onGroupChange?.();
    return;
  }

  if (!args.length && !(kind === "blackjack" && tableId)) {
    const current = games.groups.current(channel, kind);
    if (current) {
      const { content, files, embeds } = await groupPayload(
        current,
        games.balance,
        canEmbedResult(message.channel),
      );
      return reply(message, content, files, [], embeds);
    }
  }
  return joinGroup({ games, onGroupChange }, message, kind, args, tableId);
}

export async function joinGroup({ games, onGroupChange }, message, kind, args, tableId) {
  const { channelId: channel, author: { id: user } } = message;
  if (kind === "blackjack" && args.length > 1) {
    return reply(message, commandAdvice("blackjackgroup"));
  }
  const requested = args.length ? parseStake(args[0]) : undefined;
  const bet = kind === "blackjack" ? undefined : parseBet(kind, args.slice(1));
  const result = await placeWager(message, (confirmation) =>
    games.groups.join(message.id, channel, user, kind, requested, bet, Date.now(), {
      tableId,
      confirmation,
    }),
  );
  if (!result) return;
  if (result.error) return reply(message, result.error);
  onGroupChange?.();
  if (!result.stake) return reply(message, "Table opened.");
  const label = bet === undefined ? "" : kind === "baccarat" ? baccaratBetLabel(bet) : String(bet);
  const choice = label ? ` on **${label}**` : "";
  return reply(message, `You bet ${coinEmoji()} **${format.format(result.stake)}**${choice}.`);
}

async function setBetPresentation(games, message, args, onGroupChange) {
  const [mode] = args;
  const user = message.author.id;
  if (!args.length)
    return reply(
      message,
      `Bet mode **${games.betMode(user)}** · Use \`.bm fast\` or \`.bm slow\`.`,
    );
  if (args.length !== 1 || (mode !== "fast" && mode !== "slow"))
    return reply(message, "Use `.bm fast` or `.bm slow`.");
  games.setBetMode(user, mode);
  if (mode === "fast" && games.groups.current(message.channelId, "baccarat")) {
    if ((await games.groups.finishBaccaratReveal(message.id, message.channelId, user)).finished)
      onGroupChange?.();
  }
  return reply(message, `Bet mode set to **${mode}**.`);
}

export async function handleGambling({ games, onGroupChange }, message, command, args) {
  if (command === "betflip" && args[0] === "style") return configureCoin(games, message, args);
  const user = message.author.id;
  const duelGame = groupCommands[command] ?? command;
  if (Object.hasOwn(coinDuelGames, duelGame) && args[0] === "duel") {
    return openCoinDuel(games, message, duelGame, args.slice(1), onGroupChange);
  }
  if (command === "duel") {
    if (args.length !== 1 || args[0] !== "decline")
      return reply(message, "Use `.join` to accept or `.duel decline` to decline.");
    const result = await games.groups.answerCoinDuel(
      message.id, message.channelId, user, false,
    );
    if (result.error) return reply(message, result.error);
    onGroupChange?.();
    return;
  }
  if (
    command === "betmode" ||
    (speedCommands.has(command) && args.length === 1 && ["fast", "slow"].includes(args[0]))
  ) {
    return setBetPresentation(games, message, args, onGroupChange);
  }
  if (Object.hasOwn(groupCommands, command)) {
    return groupCommand(games, message, groupCommands[command], args, onGroupChange);
  }
  if (command === "roulette" && args[0] === "history")
    return showRouletteHistory(games, message, args.slice(1));
  if (groupKinds.has(command)) {
    const table = games.groups.current(message.channelId, command);
    if (table && (!table.state.solo || command === "blackjack")) {
      return groupCommand(
        games, message, command, args, onGroupChange, table.state.solo ? undefined : table.id,
      );
    }
  }
  if (blackjackMoves.has(command)) {
    const table = games.groups.current(message.channelId, "blackjack");
    if (table?.state.seats.some((seat) => seat.user === user)) {
      return groupCommand(games, message, "blackjack", [command, ...args], onGroupChange);
    }
  }
  if (command === "betstats") return betStatsCommand(games, message, args);
  if (command === "glb") return showPnlLeaderboard(games, message, args, reply, command);
  if (command === "pokerduel") {
    return pokerCommand(games, message, ["duel", ...args], onGroupChange, reply);
  }
  const soloPoker = command === "poker" && args[0] === "solo";
  if (command === "poker" && !soloPoker) {
    const tableArgs = isPositiveCoinAmount(parseCoinAmount(args[0])) ? ["table", ...args] : args;
    return pokerCommand(
      games,
      message,
      tableArgs,
      onGroupChange,
      reply,
      canEmbedResult(message.channel),
    );
  }
  if (command === "slots" && args[0] === "style") {
    return showSlotStyle(games, message, args.slice(1));
  }
  await games.expire();
  if (command === "last") {
    if (args.length) return reply(message, commandAdvice("last"));
    return showResult(message, games.last(user), games);
  }
  if (command === "baccarat") {
    if (args.length < 2 || args.length > 3) return reply(message, commandAdvice("baccarat"));
    const previous = games.receipt(message.id, user);
    if (previous) {
      if (games.groups.current(message.channelId, "baccarat")) onGroupChange?.();
      return;
    }
    const result = await placeWager(message, (confirmation) =>
      games.groups.join(
        message.id,
        message.channelId,
        user,
        "baccarat",
        parseStake(args[0]),
        parseBet("baccarat", args.slice(1)),
        Date.now(),
        { solo: true, confirmation },
      ),
    );
    if (!result) return;
    if (result.error) return reply(message, result.error);
    onGroupChange?.();
    return;
  }
  if (simpleGames.has(command)) {
    const [stake, ...guesses] = args;
    if (command === "slots" && args.length !== 1) {
      return reply(message, commandAdvice("slots", "Enter a coin amount or use all."));
    }
    const result = await placeWager(message, (confirmation) =>
      games.play(
        message.id,
        user,
        command,
        confirmation?.stake ?? parseStake(stake),
        parseBet(command, guesses),
        message.channelId,
      ),
    );
    if (result) return showResult(message, result, games);
    return;
  }
  if (command === "blackjack" || soloPoker) {
    const wagerArgs = soloPoker ? args.slice(1) : args;
    const usage = soloPoker ? ".poker solo <amount>" : ".bj <amount>";
    if (!wagerArgs.length) {
      const hand = games.current(user, message.channelId);
      if (hand?.kind === command) return showResult(message, hand);
      return reply(message, `Use \`${usage}\` to start a hand.`);
    }
    if (wagerArgs.length !== 1) throw new RangeError(`Use ${usage}.`);
    if (command === "blackjack") {
      const result = await placeWager(message, (confirmation) =>
        games.groups.join(
          message.id,
          message.channelId,
          user,
          "blackjack",
          parseStake(wagerArgs[0]),
          undefined,
          Date.now(),
          { solo: true, confirmation },
        ),
      );
      if (!result) return;
      if (result.error) return reply(message, result.error);
      onGroupChange?.();
      return;
    }
    const result = await placeWager(message, (confirmation) =>
      games.deal(
        message.id, user, command, confirmation?.stake ?? parseStake(wagerArgs[0]),
        Date.now(), message.channelId,
      ),
    );
    if (result) return showResult(message, result);
    return;
  }
  if (command === "hold") {
    if (!args.length) {
      return reply(message, "Use `.hold 1 3 5` to keep positions in your poker hand.");
    }
    return showResult(
      message,
      await games.act(
        message.id,
        user,
        "poker",
        args.map(cappedInteger),
        undefined,
        message.channelId,
      ),
    );
  }
  if (args.length) throw new RangeError(`Use .${command} without arguments.`);
  return showResult(
    message,
    await games.act(message.id, user, "blackjack", command, undefined, message.channelId),
  );
}
