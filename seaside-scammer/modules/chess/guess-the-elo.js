import { isPositiveCoinAmount } from "../../coin-limits.js";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";

import { modeLabels } from "../../../src/constants/matches.ts";
import { discordMemberNames, linkedGuildMember } from "../economy/accounts.js";
import { coinEmoji } from "../../coin-emoji.js";
import { editDistance } from "../help/edit-distance.js";
import {
  archivePlayedAt,
  archivePlayers,
  formatArchiveRating,
  gameDateLabel,
  getEloAnswer,
  hasArchivedTiming,
  loadArchiveGame,
  sampleEloGames,
} from "./elo-archive.js";
import { buildEloReplay, renderEloReplay } from "./elo-replay.js";
import { parseEloRoundOptions, resolveQuizFilters } from "./quiz-options.js";
import { canEmbedResult, format, parseCoinAmount } from "../../command-utils.js";

export { parseEloRoundOptions } from "./quiz-options.js";

const starting = new Set();
const lastSecondReaction = "kekwbrug:1399623820297633792";
const startUsage =
  "Use `.gte [mode or clock] [player] [-y year] [-o opening] [-t tournament year] [--time duration]`.";
const guessUsage = "Use `.guess <white Elo> <black Elo> [White player] [Black player]`.";
const escape = (text) => text.replace(/([_\\*~`|])/g, "\\$1");

export function parseEloRating(raw) {
  const parts = /^(\d+(?:\.\d+)?)(k?)$/i.exec(raw ?? "");
  if (!parts) return null;
  const digits = parts[1];
  const shorthand = parts[2] || digits.includes(".");
  const multiplier = shorthand || digits.length === 1 ? 1_000 : digits.length === 2 ? 100 : 1;
  const rating = Math.round(Number(digits) * multiplier);
  return rating > 0 && rating < 10_000 ? rating : null;
}

const nameKey = (name) => name.replace(/[_-]/g, "");

function aliasDistance(guess, aliases) {
  let closest = Infinity;
  for (const alias of aliases) {
    const candidate = nameKey(alias.toLowerCase());
    if (guess === candidate) return 0;

    const length = Math.min(guess.length, candidate.length);
    const tolerance = length >= 8 ? 2 : length >= 4 ? 1 : 0;
    if (!tolerance || Math.abs(guess.length - candidate.length) > tolerance) continue;
    const distance = editDistance(guess, candidate);
    if (distance <= tolerance) closest = Math.min(closest, distance);
  }
  return closest;
}

function matchesPlayer(name, player, otherPlayer) {
  if (!name) return null;
  const guess = name.toLowerCase();
  const exact = player.aliases.includes(guess);
  const otherExact = otherPlayer.aliases.includes(guess);
  if (exact || otherExact) return exact && !otherExact;
  if (!/^[a-z0-9_-]+$/.test(guess)) return false;

  const key = nameKey(guess);
  return (
    Boolean(key) && aliasDistance(key, player.aliases) < aliasDistance(key, otherPlayer.aliases)
  );
}

export function scoreEloGuess(answer, ratings, names) {
  const players = [answer.white, answer.black];
  return players.map((player, index) => {
    const difference = Math.abs(player.elo - ratings[index]);
    const match = matchesPlayer(names[index], player, players[1 - index]);
    return {
      difference,
      match,
      points: Math.max(0, 100 - Math.ceil(difference / 10)) + (match ? 50 : 0),
    };
  });
}

function parseGuess(args, event) {
  const [white, black, ...rawNames] = args;
  const ratings = [parseEloRating(white), parseEloRating(black)];
  if (ratings.includes(null) || rawNames.length > 2) return null;
  return { event, ratings, names: rawNames.map((name) => (name === "-" ? null : name)) };
}

function formatWindow(duration) {
  if (duration % 3_600_000 === 0) return `${duration / 3_600_000}h`;
  if (duration % 60_000 === 0) return `${duration / 60_000}m`;
  return `${duration / 1_000}s`;
}

async function startRound(rounds, message, args, reply, links, wagerRoundId) {
  const options = parseEloRoundOptions(args);
  if (!options) return reply(message, startUsage);
  const channel = message.channelId;
  const previous = rounds.current(channel);
  if (wagerRoundId && (previous?.round_id !== wagerRoundId || previous.wager?.phase !== "starting"))
    return;
  if (!wagerRoundId && previous?.round_id === message.id) return;
  if (!wagerRoundId && previous && !previous.announced) {
    if (previous.expires_at > Date.now()) {
      return reply(
        message,
        `A round is open until <t:${Math.ceil(previous.expires_at / 1_000)}:R>.`,
      );
    }
    return reply(message, "The previous round's scores are being posted. Try again in a moment.");
  }
  if (starting.has(channel) || starting.size >= 2) {
    return reply(message, "A replay is being prepared. Try again in a moment.");
  }

  starting.add(channel);
  try {
    const filters = await resolveQuizFilters(options, message, links);
    if (filters.error) return reply(message, filters.error);
    const { tournaments } = filters;
    const games = await sampleEloGames({
      ...filters,
      previousId: previous?.answer.gameId,
      recentGameIds: previous?.answer.recentGameIds,
    });
    let replay, game;
    for (const candidate of games) {
      try {
        replay = buildEloReplay(candidate);
        game = candidate;
        break;
      } catch {
        // Try another record if the archived moves cannot be replayed.
      }
    }
    if (!game) return reply(message, "No rated game in the archive matched those filters.");

    const [answer, gif] = await Promise.all([
      getEloAnswer(game, undefined, async (name) =>
        discordMemberNames(await linkedGuildMember(message.guild, links, name)),
      ),
      renderEloReplay(replay),
    ]);
    answer.recentGameIds = [
      ...new Set([answer.gameId, ...(previous?.answer.recentGameIds ?? [])]),
    ].slice(0, 16);
    const image = new AttachmentBuilder(gif, {
      name: "guess-the-elo.gif",
      description: "Atomic chess replay, White at the bottom, with a clock for each side.",
    });
    const replayTime = replay.delays.reduce((total, delay) => total + delay, 0);
    const closesAt = Math.ceil((Date.now() + replayTime + options.duration) / 1_000);
    const prompt = [
      `${modeLabels[game.mode] ?? "Atomic"} · ${game.time_control}${tournaments ? ` · ${tournaments.length === 1 ? tournaments[0].title : `${tournaments[0].series_name} ${tournaments[0].year}`}` : ""}`,
      ...(!hasArchivedTiming(game) ? ["Original clock times are unavailable."] : []),
      `Guesses close <t:${closesAt}:R> · ${formatWindow(options.duration)} after the replay`,
      ...(wagerRoundId
        ? [`Winner takes ${coinEmoji()} **${format.format(previous.wager.stake * previous.wager.players.length)}**`]
        : []),
      wagerRoundId ? "Use the Guess privately button to submit." : guessUsage,
    ].join("\n");
    const controls = wagerRoundId ? [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`elo-wager:guess:${wagerRoundId}`)
          .setLabel("Guess privately").setStyle(ButtonStyle.Primary),
      ),
    ] : [];
    if (wagerRoundId) {
      if (!(await rounds.startWagerRound(channel, wagerRoundId, answer, closesAt * 1_000))) return;
    } else {
      await rounds.save(channel, message.id, answer, closesAt * 1_000, message.author.id);
    }
    try {
      if (canEmbedResult(message.channel)) {
        return await reply(
          message,
          undefined,
          [image],
          controls,
          [
            {
              title: "Guess the Elo",
              color: 0x466657,
              description: prompt,
              image: { url: "attachment://guess-the-elo.gif" },
            },
          ],
        );
      }
      return await reply(message, `**Guess the Elo**\n${prompt}`, [image], controls);
    } catch (error) {
      if (wagerRoundId) await rounds.failWager(channel, wagerRoundId);
      else await rounds.cancel(channel, message.id);
      throw error;
    }
  } finally {
    starting.delete(channel);
  }
}

async function stopRound(rounds, message, args, reply, { onStop }) {
  if (args.length !== 1) return reply(message, "Use `.stop` to end the round.");
  const round = rounds.current(message.channelId);
  if (!round || round.announced || round.expires_at <= Date.now()) {
    return reply(message, "There’s no active round to stop.");
  }
  if (round.wager) {
    if (round.wager.phase !== "lobby") return reply(message, "Wagered rounds run until the guess deadline.");
    const result = await rounds.cancelWager(message.channelId, round.round_id, message.author.id);
    if (result.error) return reply(message, result.error);
    onStop?.();
    return;
  }

  const host =
    round.host_id ??
    (await message.channel?.messages?.fetch(round.round_id).catch(() => null))?.author.id;
  if (message.author.id !== host)
    return reply(message, "Only the round starter can end this round.");
  if (!(await rounds.finish(message.channelId, round.round_id))) {
    return reply(message, "That round has already ended.");
  }
  onStop?.();
}

async function controlEloWager(rounds, message, action, reply, { links, onStop }) {
  const channel = message.channelId;
  const user = message.author.id;
  const lobby = rounds.current(channel);
  const wager = lobby?.wager;
  if (wager?.phase !== "lobby" || lobby.expires_at <= Date.now())
    return reply(message, "There’s no open Guess the Elo wager here.");
  if (action === "start" && wager.mode === "duel")
    return reply(message, "The challenger can use `.join` to start the duel.");

  if (action === "join") {
    const result = await rounds.joinWager(channel, lobby.round_id, user);
    if (result.error) return reply(message, result.error);
    if (wager.mode === "group") {
      const count = rounds.current(channel).wager.players.length;
      return reply(message, `You’re in · ${count} players · pot ${coinEmoji()} **${format.format(count * wager.stake)}**.`);
    }
  }

  const result = await rounds.beginWager(channel, lobby.round_id, user);
  if (result.error) return reply(message, result.error);
  try {
    return await startRound(rounds, message, wager.filters, reply, links, lobby.round_id);
  } finally {
    const current = rounds.current(channel);
    if (current?.round_id === lobby.round_id && current.wager?.phase === "starting") {
      await rounds.failWager(channel, lobby.round_id);
    }
    onStop?.();
  }
}

async function openEloWager(rounds, message, mode, args, reply) {
  const channel = message.channelId;
  const user = message.author.id;
  const round = rounds.current(channel);
  const lobby = round?.wager?.mode === mode && round.wager.phase === "lobby" &&
    round.expires_at > Date.now() ? round : null;
  const command = mode === "duel" ? ".gte duel" : ".gteg";
  const title = mode === "duel" ? "Guess the Elo Duel" : "Group Guess the Elo";
  if (!args.length && lobby) {
    return reply(message, `**${title}** · ${lobby.wager.players.length} joined · ${coinEmoji()} ${format.format(lobby.wager.stake)} each. Use \`.join\`.`);
  }
  const opponent = mode === "duel" ? /^<@!?(\d{17,20})>$/.exec(args[0] ?? "")?.[1] : undefined;
  const [amount, ...filters] = opponent ? args.slice(1) : args;
  const stake = parseCoinAmount(amount);
  if (!isPositiveCoinAmount(stake) || !parseEloRoundOptions(filters)) {
    const target = mode === "duel" ? " [@member]" : "";
    return reply(message, `Use \`${command}${target} <stake> [replay filters]\`.`);
  }
  if (opponent) {
    if (opponent === user) return reply(message, "Choose another player for a duel.");
    const member = await message.guild?.members.fetch(opponent).catch(() => null);
    if (!member || member.user.bot) return reply(message, "Choose a person in this server.");
  }
  const result = await rounds.openWager(channel, message.id, user, { mode, stake, opponent, filters });
  if (result.error) return reply(message, result.error);
  const audience = opponent ? `<@${opponent}>` : "Open to challengers";
  return reply(message, [
    `## ${title}`,
    `${coinEmoji()} **${format.format(stake)}** each · winner takes the pot`,
    mode === "duel" ? audience : "The host starts the replay with `.start`.",
    `Use \`.join\` before <t:${Math.ceil(result.expiresAt / 1000)}:R>.`,
  ].join("\n"));
}

export async function handleEloCommand(rounds, message, command, args, reply, options = {}) {
  if (command === "join" || command === "start") return controlEloWager(rounds, message, command, reply, options);
  if (command === "gte" && ["stop", "end"].includes(args[0]))
    return stopRound(rounds, message, args, reply, options);
  if (command === "gteg") return openEloWager(rounds, message, "group", args, reply);
  if (command === "gte" && args[0] === "duel")
    return openEloWager(rounds, message, "duel", args.slice(1), reply);
  const round = rounds.current(message.channelId);
  if (command === "gte") {
    if (args[0] === "guess") args = args.slice(1);
    else if (
      !round ||
      round.announced ||
      round.expires_at <= Date.now() ||
      !parseGuess(args, message.id)
    ) {
      return startRound(rounds, message, args, reply, options.links);
    }
  }
  if (!round || round.announced || round.expires_at <= Date.now()) {
    return reply(message, "There’s no active round. Use \`.gte\` to start one.");
  }
  const guess = parseGuess(args, message.id);
  if (round.wager) {
    return reply(message, "Use the Guess privately button on the wagered replay.");
  }
  if (!guess) return reply(message, guessUsage);
  const receivedAt = Date.now();
  const result = await rounds.guess(message.channelId, message.author.id, guess, receivedAt);
  if (result.error) return reply(message, result.error);
  const reaction =
    round.expires_at - (message.createdTimestamp ?? receivedAt) <= 10_000
      ? lastSecondReaction
      : "👍";
  await message.react(reaction).catch(() => {
    if (reaction !== "👍") return message.react("👍").catch(() => {});
  });
}

export async function handleEloWagerInteraction(rounds, interaction) {
  const id = interaction.customId ?? "";
  const match = /^elo-wager:(guess|submit):(\d{17,20})$/.exec(id);
  if (!match) return;
  const [, action, roundId] = match;
  if (action === "guess" && !interaction.isButton()) return;
  if (action === "submit" && !interaction.isModalSubmit()) return;
  const round = rounds.current(interaction.channelId);
  const user = interaction.user.id;
  if (round?.round_id !== roundId || round.wager?.phase !== "playing" ||
    round.announced || round.expires_at <= Date.now() || !round.wager.players.includes(user)) {
    return interaction.reply({
      content: "Only entrants can guess while this wagered round is open.",
      flags: MessageFlags.Ephemeral,
    });
  }
  if (action === "guess") {
    const input = (key, label, required) => new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(key).setLabel(label).setStyle(TextInputStyle.Short)
        .setRequired(required).setMaxLength(required ? 8 : 50),
    );
    return interaction.showModal(new ModalBuilder()
      .setCustomId(`elo-wager:submit:${roundId}`)
      .setTitle("Guess the Elo")
      .addComponents(
        input("white", "White Elo", true), input("black", "Black Elo", true),
        input("whiteName", "White player (optional)", false),
        input("blackName", "Black player (optional)", false),
      ));
  }
  const value = (key) => interaction.fields.getTextInputValue(key).trim();
  const guess = parseGuess([
    value("white"), value("black"), value("whiteName") || "-", value("blackName") || "-",
  ], interaction.id);
  if (!guess) {
    return interaction.reply({ content: "Enter a valid rating for both players.", flags: MessageFlags.Ephemeral });
  }
  const receivedAt = Date.now();
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const result = await rounds.guess(interaction.channelId, user, guess, receivedAt, roundId);
    await interaction.editReply(result.error ?? "Your private guess was recorded.");
  } catch (error) {
    console.error("Wagered Guess the Elo submission failed:", error.message);
    await interaction.editReply("Could not confirm your guess. Try again before the round closes.").catch(() => {});
  }
}

function eloStandings({ answer, guesses }) {
  return Object.entries(guesses)
    .map(([user, guess]) => {
      const scores = scoreEloGuess(answer, guess.ratings, guess.names);
      return {
        user,
        ...guess,
        points: scores.reduce((total, score) => total + score.points, 0),
        difference: scores.reduce((total, score) => total + score.difference, 0),
        maxDifference: Math.max(...scores.map((score) => score.difference)),
        matchedPlayers: scores.filter((score) => score.match).length,
      };
    })
    .sort((a, b) => b.points - a.points || a.difference - b.difference);
}

function eloRewards(standings) {
  if (standings.length < 3) return [];
  const [winner] = standings;
  const winnerAmount =
    winner.maxDifference <= 100 ? standings.length * (winner.maxDifference <= 25 ? 2 : 1) : 0;
  const runnerUpCap = winnerAmount ? winnerAmount - 1 : 3;
  return standings.flatMap(({ user, maxDifference }, index) => {
    const amount =
      index === 0
        ? winnerAmount
        : Math.min(runnerUpCap, maxDifference <= 10 ? 3 : maxDifference <= 25 ? 2 : 0);
    return amount ? [{ user, amount }] : [];
  });
}

export function eloResultPages(round, { standings = eloStandings(round), rewards = [], refunded = false } = {}) {
  const { answer } = round;
  const original = answer.url ?? `https://lichess.org/${answer.gameId}`;
  const header = [
    "## Guess the Elo results",
    `**White** · ${escape(answer.white.name)} · **${formatArchiveRating(answer.white)}**`,
    `**Black** · ${escape(answer.black.name)} · **${formatArchiveRating(answer.black)}**`,
    `[View original game](${original})${gameDateLabel(answer.playedAt)}`,
  ];

  if (refunded) header.push("Stakes returned. There was no outright winner.");
  if (!standings.length) return [[...header, "No guesses were submitted."].join("\n")];
  const earned = new Map(rewards.map(({ user, amount }) => [user, amount]));
  const winner = standings[0].user;
  if (earned.has(winner)) {
    header.push(
      round.wager
        ? `<@${winner}> won the pot of ${coinEmoji()} **${format.format(earned.get(winner))}**.`
        : `<@${winner}> earned ${coinEmoji()} **${earned.get(winner)}** for the winning guess.`,
    );
  }
  header.push("100 points per rating, minus 1 per 10 Elo off, plus 50 per correct player.");
  const pages = [header.join("\n")];
  for (const [index, { user, ratings, points, matchedPlayers, names }] of standings.entries()) {
    const identities = names.some(Boolean)
      ? ` · ${[names[0], names[1]].map((name) => (name ? `\`${name.replaceAll("\`", "'")}\`` : "–")).join(" / ")}`
      : "";
    const bonus = matchedPlayers ? ` (+${matchedPlayers * 50} player bonus)` : "";
    const emotes = matchedPlayers === 2 ? " 🎯🎊" : matchedPlayers === 1 ? " 🎯" : "";
    const prize = index > 0 && earned.has(user) ? ` · ${coinEmoji()} **+${earned.get(user)}**` : "";
    const line = `\n${index + 1}. <@${user}> · **${points} pts**${bonus}${emotes} · ${ratings.join(" / ")}${identities}${prize}`;
    if (pages.at(-1).length + line.length > 1900) pages.push("## Guess the Elo results");
    pages[pages.length - 1] += line;
  }
  return pages;
}

export function settleEloWager(rounds, round) {
  if (!round.wager) return null;
  const [first, second] = round.wager.phase === "playing" ? eloStandings(round) : [];
  const winner = first && (first.points !== second?.points || first.difference !== second?.difference)
    ? first.user
    : null;
  return rounds.settleWager(round, winner);
}

export async function publishEloResults(rounds, channel, round) {
  const wagerResult = await settleEloWager(rounds, round);
  if (round.wager && !wagerResult) return;
  if (round.wager && round.wager.phase !== "playing") {
    await channel.send({
      content: "Guess the Elo wager closed. Stakes returned.",
      allowedMentions: { parse: [] },
      nonce: `e${round.round_id}0`,
      enforceNonce: true,
    });
    await rounds.markPublished(round, 1, true);
    return;
  }
  const { answer } = round;
  const needsArchive =
    !answer.playedAt ||
    answer.white.provisional === undefined ||
    answer.black.provisional === undefined;
  const game =
    round.published_pages === 0 && needsArchive
      ? await loadArchiveGame(answer.gameId).catch(() => null)
      : null;
  const [white, black] = game ? archivePlayers(game) : [];
  const standings = eloStandings(round);
  const paidRewards = wagerResult
    ? wagerResult.refunded ? [] : wagerResult.rewards
    : await rounds.award(round, round.published_pages ? [] : eloRewards(standings));
  const displayRound = {
    ...round,
    answer: {
      ...answer,
      playedAt: answer.playedAt ?? archivePlayedAt(game),
      white: { ...answer.white, provisional: answer.white.provisional ?? white?.provisional },
      black: { ...answer.black, provisional: answer.black.provisional ?? black?.provisional },
    },
  };
  const pages = eloResultPages(displayRound, { standings, rewards: paidRewards, refunded: wagerResult?.refunded });
  for (let index = round.published_pages; index < pages.length; index++) {
    await channel.send({
      content: pages[index],
      allowedMentions: { parse: [] },
      nonce: `e${round.round_id}${index.toString(36)}`,
      enforceNonce: true,
    });
    await rounds.markPublished(round, index + 1, index + 1 === pages.length);
  }
}

const warnings = [
  { stage: 1, remaining: 60_000, label: "1 minute" },
  { stage: 2, remaining: 30_000, label: "30 seconds" },
  { stage: 3, remaining: 10_000, label: "10 seconds" },
];

export function eloWarningDue(round, now = Date.now()) {
  const remaining = round.expires_at - now;
  return warnings.find(
    ({ stage, remaining: target }) =>
      stage > round.warning_stage && remaining <= target && remaining > target - 3_000,
  );
}

export async function publishEloWarning(rounds, channel, round, now = Date.now()) {
  const current = rounds.current(round.channel_id);
  if (!current || current.round_id !== round.round_id || current.announced) return;
  const warning = eloWarningDue(current, now);
  if (!warning) return;
  await channel.send({
    content: `Guess the Elo closes in **${warning.label}**.`,
    allowedMentions: { parse: [] },
    nonce: `w${round.round_id}${warning.stage}`,
    enforceNonce: true,
  });
  await rounds.markWarning(round, warning.stage);
}
