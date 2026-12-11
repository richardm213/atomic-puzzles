import { ChannelType } from "discord.js";

import { randomCoinSide } from "../gambling/casino-rules.js";
import { configureCoin } from "../gambling/coin-discord.js";
import { commandAdvice } from "./command-advice.js";
import { resolveCommand } from "../../command-registry.js";
import { cappedInteger, reply } from "../../command-utils.js";
import { activeQuiz, handleQuizCommand } from "../chess/quiz-commands.js";
import { groupKind, joinGroup, showResult } from "../gambling/commands.js";
import { groupJoinUsage } from "../gambling/group-display.js";
import { joinRaffle } from "../raffles/commands.js";

const quizzes = new Set(["gte", "gteg", "gtm", "gtt", "gttg"]);
const joinGames = new Set([...quizzes, ...Object.keys(groupJoinUsage), "poker", "betdraw", "duel", "raffle"]);

async function controlGame(context, message, action, args) {
  const { games, onGroupChange } = context;
  const { id, channelId: channel, author: { id: user } } = message;
  const requested = groupKind(resolveCommand(args[0]));
  const joining = action === "join";
  const explicit = !joining || joinGames.has(requested);
  const kind = explicit ? requested : undefined;
  const entry = explicit ? args.slice(1) : args;
  if (!joining && entry.length) return reply(message, `Use \`.${action} [game]\`.`);

  const quiz = activeQuiz(games, channel);
  if (quizzes.has(kind) || (!kind && quiz)) {
    const wager = quiz === "gte" ? games.eloRounds.current(channel)?.wager : undefined;
    const matchesQuiz = quiz && (!kind || kind === quiz || (kind === "gteg" && wager?.mode === "group"));
    if (!matchesQuiz) return reply(message, `There’s no matching quiz to ${action}.`);
    if (action === "stop") {
      return handleQuizCommand(context, message, quiz, ["stop"], reply);
    }
    if (!wager) {
      return reply(message, joining
        ? "Use `.g` to play this quiz."
        : "Start a quiz with its game command.");
    }
    if (entry.length) return reply(message, "Use `.join` to enter at the listed stake.");
    return handleQuizCommand(context, message, action, [], reply);
  }

  if (message.channel?.type === ChannelType.DM)
    return reply(message, "Use a server channel for multiplayer coin games.");

  const table = games.groups.current(channel);
  const matchesTable = table && (!kind || table.kind === kind ||
    (table.kind === "coin-duel" && (kind === "duel" || kind === table.state.game)));
  if (matchesTable) {
    if (joining && (table.state.solo || table.state.stage !== "lobby" || table.next_at <= Date.now()))
      return reply(message, "This table is already playing or has closed.");
    if (joining && Object.hasOwn(groupJoinUsage, table.kind)) {
      if ((!entry.length && (table.kind !== "blackjack" || table.state.defaultStake === undefined)) ||
          (entry.length === 1 && table.kind !== "blackjack"))
        return reply(message, `Use \`${groupJoinUsage[table.kind]}\` to place your bet.`);
      return joinGroup(context, message, table.kind, entry, table.id);
    }
    if (entry.length) return reply(message, "Use `.join` to enter at the listed stake.");
    let result;
    if (!joining) result = await games.groups[action](id, channel, user, table.kind, Date.now(), table.id);
    else if (table.kind === "poker") result = await games.groups.joinPoker(id, channel, user, table.id);
    else result = await games.groups.answerCoinDuel(id, channel, user, true, table.id);
    if (result.error) return reply(message, result.error);
    onGroupChange?.();
    return;
  }

  if (kind === "raffle" || (!kind && games.raffles.current(channel))) {
    if (joining) return joinRaffle(games.raffles, message, entry);
    if (action === "start") return reply(message, "The raffle draws when entries close.");
    const result = await games.raffles.stop(channel, user);
    return reply(message, result.error ?? "Raffle ended.");
  }

  if (action === "stop") {
    const hand = games.current(user, channel);
    if (hand && (!kind || hand.kind === kind))
      return showResult(message, await games.stopHand(id, user, channel, hand.kind));
  }
  return reply(message, `There’s no matching game to ${action} in this channel.`);
}

export async function handleGameControls(context, message, command, args) {
  const { games } = context;
  const user = message.author.id;
  if (["join", "start", "stop"].includes(command)) return controlGame(context, message, command, args);
  if (command === "flip") {
    if (args[0] === "style") return reply(message, "Use `.bf style` to preview or change your coin style.");
    if (args[0] === "set") return configureCoin(games, message, args);
    if (games.channelBusy(message.channelId))
      return reply(message, "There’s already a game in progress in this channel.");
    const count = args.length ? cappedInteger(args[0]) : 1;
    if (args.length > 1 || !Number.isInteger(count) || count < 1 || count > 20) {
      return reply(message, commandAdvice("flip", "Choose a count from 1 to 20."));
    }
    const result = count === 1
      ? { kind: "betflip", outcome: randomCoinSide() }
      : { kind: "betflip", flips: Array.from({ length: count }, randomCoinSide) };
    return showResult(message, result, games);
  }
  if (command === "shuffle") {
    if (args.length) throw new RangeError("Use .shuffle without arguments.");
    games.freeDecks.shuffle(message.guildId ?? message.channelId, message.id);
    return reply(message, "Shuffled the deck.");
  }
  await games.expire();
  if (command === "draw") {
    if (args.length) throw new RangeError("Use .draw without arguments.");
    const priorHand = games.receipt(message.id, user);
    if (priorHand) return showResult(message, priorHand);

    const deck = message.guildId ?? message.channelId;
    const priorCard = games.freeDecks.previous(deck, message.id);
    if (
      priorCard === undefined &&
      message.channel?.type !== ChannelType.DM &&
      games.current(user, message.channelId)?.kind === "poker"
    )
      return showResult(
        message,
        await games.act(message.id, user, "poker", [], undefined, message.channelId),
      );

    if (priorCard === undefined && games.channelBusy(message.channelId)) {
      return reply(message, "There’s already a game in progress in this channel.");
    }
    const card = priorCard === undefined ? games.freeDecks.draw(deck, message.id) : priorCard;
    return card === null
      ? reply(message, "The deck is empty. Use `.shuffle` to refill it.")
      : showResult(message, { kind: "betdraw", player: [card] });
  }
}
