import { accountSearchTerms, isAtomicUsername, suggestAccounts } from "./accounts.js";
import { showAliases } from "./alias-command.js";
import { archiveQuery, loadCoinBalance, loadCoinLeaderboard, site } from "./atomic-puzzles.js";
import {
  isSlotStyle,
  normalizeColorOrRange,
  randomCoinSide,
  slotJackpotPairMultiplier,
  slotMultipliers,
} from "./casino-rules.js";
import { commandAdvice } from "./command-advice.js";
import { handleCoinAdmin } from "./coin-admin.js";
import { coinEmoji } from "./coin-emoji.js";
import { fishingOdds } from "./fishing.js";
import { groupPayload } from "./group-display.js";
import { showHelp } from "./help.js";
import { showLeaderboard } from "./leaderboard.js";
import { replyWithPages } from "./paged-reply.js";
import { activeQuiz, handleQuizCommand, quizCommands } from "./quiz-commands.js";
import { maxRaffleDuration } from "./raffles.js";
import {
  canEmbedResult,
  resultPayload,
  rouletteBetLabel,
  roulettePocketIcon,
  rouletteWagerSummary,
} from "./result-image.js";

const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const noMentions = { parse: [], repliedUser: false };
export const reply = (message, content, files = [], components = [], embeds = []) =>
  message.reply({
    content,
    files,
    components,
    embeds,
    allowedMentions: noMentions,
    nonce: message.id,
    enforceNonce: true,
  });
const unlinked = "Ask the server owner to link your Atomic Puzzles account.";

async function showWallet(games, links, message, command, args) {
  const argument = args[0];
  const target = /^<@!?(\d{17,20})>$/.exec(argument ?? "")?.[1];
  if (args.length > 1 || (command === "points" && argument && !target)) {
    return reply(message, "Use `.$ [@member]` or `.networth [@member]`.");
  }

  if (target) {
    const member =
      message.mentions.members?.get(target) ??
      (await message.guild.members.fetch(target).catch(() => null));
    if (!member || member.user.bot) return reply(message, "Choose a person in this server.");
  }

  const memberId = target ?? message.author.id;
  const mention = target ? `<@${target}> · ` : "";
  if (command === "points") {
    const username = links.get(memberId);
    const name = username ? `**${username}**` : `<@${memberId}>`;
    let balance;
    if (username && memberId !== message.author.id) {
      balance = await loadCoinBalance(username);
      if (balance === null) return reply(message, "That account has no public coin balance.");
    } else {
      balance = games.readWalletBalance
        ? await games.readWalletBalance(memberId)
        : games.balance(memberId);
    }
    return reply(message, `${name} has ${coinEmoji()} **${format.format(Math.floor(balance))}**`);
  }

  const username = !target && argument ? argument : links.get(memberId);
  if (!username) {
    return reply(message, target ? `${mention}No Atomic Puzzles account linked.` : unlinked);
  }
  if (!isAtomicUsername(username)) return reply(message, "Enter an Atomic Puzzles username.");

  try {
    const amount = (await loadCoinLeaderboard()).find(
      (entry) => entry.username === username,
    )?.netWorth;
    if (!Number.isFinite(amount)) return reply(message, "That account has no public coin ranking.");
    return reply(
      message,
      `${mention || `**${username}** · `}${coinEmoji()} **${format.format(Math.floor(amount))}** · Net worth`,
    );
  } catch {
    return reply(message, "That balance is temporarily unavailable.");
  }
}

async function manageAccount(games, links, message, [action, mention, requested, ...extra]) {
  if (message.author.id !== message.guild.ownerId) {
    return reply(message, "Only the server owner can manage account links.");
  }
  const id = /^<@!?(\d{17,20})>$/.exec(mention ?? "")?.[1];
  if (
    !id ||
    extra.length ||
    !["suggest", "link", "unlink"].includes(action) ||
    (action === "link" ? !isAtomicUsername(requested ?? "") : Boolean(requested))
  ) {
    return reply(
      message,
      "Use `.account suggest @member`, `.account link @member username`, or `.account unlink @member`.",
    );
  }
  if (action === "unlink") {
    if (!links.unlink(id)) return reply(message, "That member has no link.");
    await games.syncWalletLinks?.();
    return reply(message, "Account link removed.");
  }

  const member = await message.guild.members.fetch(id).catch(() => null);
  if (!member || member.user.bot) return reply(message, "Choose a person in this server.");
  const existing = links.get(id);
  if (existing)
    return reply(
      message,
      `Already linked to **${existing}**. Use .account unlink before replacing it.`,
    );

  if (action === "link") {
    const [aliases, wallets] = await Promise.all([
      archiveQuery({ resource: "aliases", username: requested }),
      loadCoinLeaderboard(),
    ]);
    const canonical =
      aliases[0]?.username?.toLowerCase() ??
      (wallets.some((entry) => entry.username === requested) ? requested : "");
    if (!isAtomicUsername(canonical))
      return reply(message, "I couldn't find that Atomic Puzzles account.");
    if (!links.link(id, canonical, message.author.id)) {
      return reply(message, "This member or Atomic Puzzles account already has a link.");
    }
    await games.syncWalletLinks?.();
    return reply(message, `Linked <@${id}> to **${canonical}**.`);
  }

  const names = [member.user.username, member.user.globalName, member.nickname].filter(Boolean);
  const [wallets, ...aliases] = await Promise.all([
    loadCoinLeaderboard(),
    ...accountSearchTerms(names).map((query) =>
      archiveQuery({ resource: "aliases", query, limit: "12" }),
    ),
  ]);
  const suggestions = suggestAccounts(names, aliases.flat(), wallets);
  if (!suggestions.length) return reply(message, "I couldn't find a convincing name match.");
  const lines = suggestions.map(
    ({ username, score }) =>
      `• **${username}** · ${["", "similar name", "normalized name match", "exact name"][score]}`,
  );
  try {
    await message.author.send({
      content: [
        `Possible matches for Discord member <@${id}>`,
        ...lines,
        "Use `.account link` to confirm a match.",
      ].join("\n"),
      allowedMentions: noMentions,
    });
  } catch {
    return reply(
      message,
      "I couldn't send the private suggestions. Check your server DM settings.",
    );
  }
  return reply(message, "I sent you the suggested accounts privately.");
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

async function showResult(message, result) {
  if (!result) return reply(message, "You haven't played a round yet.");
  if (result.error) return reply(message, result.error);
  const { content, files, embeds } = await resultPayload(result, canEmbedResult(message.channel));
  return reply(message, content, files, [], embeds);
}

export const aliases = new Map([
  ["end", "stop"],
  ["$", "points"],
  ["cur", "points"],
  ["cash", "points"],
  ["net", "networth"],
  ["bf", "betflip"],
  ["bd", "betdraw"],
  ["bj", "blackjack"],
  ["bjg", "blackjackgroup"],
  ["bjgroup", "blackjackgroup"],
  ["fg", "flipgroup"],
  ["betflipgroup", "flipgroup"],
  ["rg", "roulettegroup"],
  ["bacg", "baccaratgroup"],
  ["sp", "split"],
  ["slot", "slots"],
  ["lb", "leaderboard"],
  ["bs", "betstats"],
  ["bm", "betmode"],
  ["rh", "roulettehistory"],
  ["r", "roulette"],
  ["h", "help"],
  ["g", "guess"],
  ["bk", "bank"],
  ["rf", "raffle"],
  ["rj", "rafflejoin"],
  ["rc", "rafflecur"],
  ["m", "markets"],
  ["acc", "account"],
  ["bac", "baccarat"],
  ["p", "poker"],
  ["hi", "hit"],
  ["st", "stand"],
  ["db", "double"],
  ["ho", "hold"],
  ["f", "flip"],
  ["fi", "fish"],
  ["d", "draw"],
  ["sh", "shuffle"],
  ["l", "last"],
]);
const coinSides = new Map([
  ["heads", "heads"],
  ["h", "heads"],
  ["tails", "tails"],
  ["t", "tails"],
]);
const simpleGames = new Set(["betflip", "betdraw", "baccarat", "roulette", "slots"]);
export const knownCommands = new Set([
  ...simpleGames,
  "help",
  "gte",
  "gtm",
  "gtt",
  "gttg",
  "gc",
  "guess",
  "stop",
  "points",
  "timely",
  "networth",
  "leaderboard",
  "betstats",
  "betmode",
  "roulettehistory",
  "give",
  "gift",
  "seize",
  "bank",
  "raffle",
  "rafflejoin",
  "rafflecur",
  "markets",
  "account",
  "alias",
  "blackjack",
  "blackjackgroup",
  "flipgroup",
  "roulettegroup",
  "baccaratgroup",
  "split",
  "poker",
  "hit",
  "stand",
  "double",
  "hold",
  "flip",
  "fish",
  "draw",
  "shuffle",
  "last",
]);

const cappedInteger = (value) => (/^(?:0|[1-9]\d{0,2})$/.test(value ?? "") ? Number(value) : NaN);
const parseCoinAmount = (value) => (/^[1-9]\d*$/.test(value ?? "") ? Number(value) : NaN);
const parseStake = (value) => (value === "all" ? value : parseCoinAmount(value));

function parseBet(kind, guesses) {
  if (kind === "betdraw") return guesses.map(normalizeColorOrRange);
  if (guesses.length !== 1) return undefined;
  if (kind === "betflip") return coinSides.get(guesses[0]);
  if (kind === "roulette") {
    const [bet] = guesses;
    return bet !== "00" && /^\d/.test(bet) ? cappedInteger(bet) : normalizeColorOrRange(bet);
  }
  return guesses[0];
}

const raffleTimeUnits = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };

async function showBank(games, message, args) {
  const user = message.author.id;
  const [action = "b", amountArg] = args;
  if (["b", "balance"].includes(action) && args.length <= 1) {
    return reply(message, `Bank · ${coinEmoji()} **${format.format(games.bank.balance(user))}**`);
  }
  const direction = {
    d: "deposit",
    deposit: "deposit",
    w: "withdraw",
    withdraw: "withdraw",
  }[action];
  const amount = parseCoinAmount(amountArg);
  if (
    !["deposit", "withdraw"].includes(direction) ||
    args.length !== 2 ||
    !Number.isSafeInteger(amount)
  ) {
    return reply(message, commandAdvice("bank"));
  }
  const result = await games.bank.move(message.id, user, direction, amount);
  if (result.error) return reply(message, result.error);
  const moved = direction === "deposit" ? "Deposited" : "Withdrew";
  return reply(
    message,
    `${moved} ${coinEmoji()} **${format.format(amount)}** · Bank **${format.format(result.bank)}**`,
  );
}

async function giveCoins(games, message, [rawAmount, mention, ...note]) {
  const recipient = /^<@!?(\d{17,20})>$/.exec(mention ?? "")?.[1];
  const amount = parseCoinAmount(rawAmount);
  if (!recipient || !Number.isSafeInteger(amount)) {
    return reply(message, commandAdvice("give"));
  }
  const member =
    message.mentions.members?.get(recipient) ??
    (await message.guild.members.fetch(recipient).catch(() => null));
  if (!member || member.user.bot) return reply(message, "Choose a person in this server.");
  const gift = await games.give(message.id, message.author.id, recipient, amount);
  if (gift.error) return reply(message, gift.error);
  return reply(
    message,
    [`Sent ${coinEmoji()} **${format.format(gift.amount)}** to <@${recipient}>.`, note.join(" ")]
      .filter(Boolean)
      .join("\n"),
  );
}

async function showFishing(games, message, args) {
  if (args.length > 1) return reply(message, commandAdvice("fish"));
  if (args[0] === "odds") {
    const { outcomes, rarities } = fishingOdds();
    const percent = (value) => `${(100 * value).toFixed(2)}%`;
    return reply(
      message,
      [
        "**Fishing odds per cast**",
        ...outcomes.map(
          ({ name, weight, total, chance }) =>
            `${name} · ${weight}/${total} · **${percent(chance)}**`,
        ),
        "",
        "**Fish rarity**",
        ...rarities.map(
          ({ name, weight, total, castChance }) =>
            `${name} · ${weight}/${total} of fish catches · **${percent(castChance)}** per cast`,
        ),
      ].join("\n"),
    );
  }
  const cast = await games.fish(message.id, message.author.id, args[0], message.createdTimestamp);
  if (cast.error) return reply(message, cast.error);
  if (cast.nextAt) {
    return reply(message, `You can cast again <t:${Math.ceil(cast.nextAt / 1000)}:R>.`);
  }

  const result = {
    fish: `🐟 ${cast.name}`,
    salvage: cast.name,
    coin: `${coinEmoji()} +1 coin`,
    empty: "The line came back empty.",
  }[cast.kind];
  const detail = cast.rarity ? `${cast.spot} · ${cast.rarity}` : cast.spot;
  if (!canEmbedResult(message.channel)) return reply(message, `🎣 **${detail}** · ${result}`);
  const colors = { Common: 0x377e83, Uncommon: 0x3371a2, Rare: 0x7563bf, Exceptional: 0xb98a38 };
  const color = colors[cast.rarity] ?? (cast.kind === "coin" ? 0xb98a38 : 0x607789);
  const angler =
    message.member?.displayName ?? message.author.globalName ?? message.author.username;
  return reply(
    message,
    undefined,
    [],
    [],
    [
      {
        ...(angler ? { author: { name: angler } } : {}),
        title: result,
        color,
        footer: { text: detail },
      },
    ],
  );
}

async function manageRaffle(raffles, message, command, args) {
  const channel = message.channelId;
  const user = message.author.id;
  if (command === "rafflejoin") {
    if (args.length) return reply(message, commandAdvice("rafflejoin"));
    const entry = await raffles.join(channel, user);
    return reply(message, entry.error ?? "You’re entered.");
  }
  if (command === "rafflecur") {
    if (args.length) return reply(message, commandAdvice("rafflecur"));
    const raffle = raffles.current(channel);
    if (!raffle) return reply(message, "There’s no open raffle in this channel.");
    return reply(
      message,
      `${coinEmoji()} **${format.format(raffle.prize)}** · ${raffle.entries} entered · Ends <t:${Math.floor(raffle.closes_at / 1000)}:R>\nUse \`.rafflejoin\` to enter.`,
    );
  }

  const prize = parseCoinAmount(args[0]);
  const time = /^([1-9]\d*)([smhd]?)$/.exec(args[1] ?? "");
  const duration = time ? Number(time[1]) * raffleTimeUnits[time[2] || "s"] : NaN;
  if (
    args.length !== 2 ||
    !Number.isSafeInteger(prize) ||
    !Number.isSafeInteger(duration) ||
    duration > maxRaffleDuration
  ) {
    return reply(
      message,
      commandAdvice("raffle", "Enter an amount and a duration of up to 7 days."),
    );
  }
  const raffle = await raffles.create(message.id, channel, user, prize, duration);
  if (raffle.error) return reply(message, raffle.error);
  return reply(
    message,
    `**Coin Raffle** · ${coinEmoji()} **${format.format(raffle.prize)}**\nEnds <t:${Math.floor(raffle.closes_at / 1000)}:R>. Use \`.rafflejoin\` to enter.`,
  );
}

export function raffleAnnouncement(raffle) {
  const prize = `${coinEmoji()} **${format.format(raffle.prize)}**`;
  return raffle.winner_id
    ? `🎉 <@${raffle.winner_id}> won ${prize} in the raffle!`
    : `Nobody entered. ${prize} was returned to <@${raffle.creator_id}>.`;
}

async function showBetStats(games, message, game) {
  await games.expire();
  const stats = games.betStats(message.author.id, game);
  const title = game ? `Bet Stats · ${game}` : "Bet Stats";
  if (stats.rounds === 0) return reply(message, `**${title}**\nNo settled bets yet.`);
  const net = `${stats.net > 0 ? "+" : ""}${format.format(stats.net)}`;
  return reply(
    message,
    [
      `**${title}**`,
      `${format.format(stats.rounds)} bets · ${format.format(stats.wins)} won · ${format.format(stats.losses)} lost · ${format.format(stats.pushes)} even`,
      `Wagered **${coinEmoji()} ${format.format(stats.wagered)}** · Net **${coinEmoji()} ${net}**`,
    ].join("\n"),
  );
}

function showRouletteHistory(games, message, args) {
  const personal = args[0] === "mine";
  const pageSize = 10;
  const pageArg = args[personal ? 1 : 0] ?? "1";
  if (args.length > (personal ? 2 : 1) || !/^[1-9]\d{0,5}$/.test(pageArg)) {
    return reply(message, "Use `.roulette history [mine] [page]`.");
  }
  const total = personal
    ? games.roulettePlayerCount(message.author.id)
    : games.rouletteTableCount();
  if (!total) {
    return reply(
      message,
      personal ? "You haven’t played roulette yet." : "No roulette spins recorded yet.",
    );
  }

  const pageCount = Math.ceil(total / pageSize);
  const initialPage = Number(pageArg);
  if (initialPage > pageCount) return reply(message, `Choose a page from 1 to ${pageCount}.`);
  return replyWithPages(message, reply, {
    initialPage,
    pageCount,
    render(page) {
      const offset = (page - 1) * pageSize;
      const rows = personal
        ? games.rouletteHistory(message.author.id, pageSize, offset)
        : games.rouletteTable(null, pageSize, offset);
      const heading = personal ? "## Your Roulette History" : "## Roulette History · All Channels";
      const lines = rows.map((round, index) => {
        const rank = offset + index + 1;
        const row = `${rank}. ${roulettePocketIcon(round.outcome)} **${round.number}**`;
        if (!personal) return row;
        const net = `${round.change > 0 ? "+" : ""}${format.format(round.change)}`;
        return `${row} · **${coinEmoji()} ${net}**\n-# ${round.wagers ? "Bets" : "Bet"} ${rouletteWagerSummary(round)}`;
      });
      return [heading, ...lines, "-# Most recent first"].join("\n");
    },
  });
}

const groupCommands = {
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
const groupStartKind = (command, args) =>
  args[0] === "start" && (groupKinds.has(command) ? command : groupCommands[command]);

export function isImmediateGroupCommand(games, message, command, args) {
  const startKind = groupStartKind(command, args);
  if (startKind && args.length === 1) {
    return games.groups.canStart(message.channelId, message.author.id, startKind);
  }
  if (
    (command === "roulette" || command === "roulettegroup") &&
    args.length === 2 &&
    args[0] !== "history" &&
    args[0] !== "winnings" &&
    games.groups.current(message.channelId, "roulette")?.state.stage === "lobby"
  )
    return true;
  const groupCommand = command === "blackjack" || command === "blackjackgroup";
  const move = groupCommand ? (aliases.get(args[0]) ?? args[0]) : command;
  if (args.length !== (groupCommand ? 1 : 0) || !blackjackMoves.has(move)) return false;
  const table = games.groups.current(message.channelId, "blackjack");
  return (
    table?.state.stage === "turn" &&
    table.state.seats[table.state.turn.seat].user === message.author.id
  );
}

async function groupCommand(games, message, kind, args, onGroupChange, fromSolo = false) {
  const channel = message.channelId;
  const user = message.author.id;
  if (kind === "blackjack" && blackjackMoves.has(aliases.get(args[0]) ?? args[0])) {
    const action = aliases.get(args[0]) ?? args[0];
    if (args.length !== 1)
      return reply(message, commandAdvice("blackjackgroup", "Enter one move at a time."));
    const result = await games.groups.act(message.id, channel, user, action);
    if (result.error) return reply(message, result.error);
    onGroupChange?.();
    return;
  }

  if (!args.length && !fromSolo) {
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
  if (kind === "blackjack" && args.length > 1) {
    return reply(message, commandAdvice("blackjackgroup"));
  }
  const requested = args.length ? parseStake(args[0]) : undefined;
  const bet = kind === "blackjack" ? undefined : parseBet(kind, args.slice(1));
  const result = await games.groups.join(message.id, channel, user, kind, requested, bet);
  if (result.error) return reply(message, result.error);
  onGroupChange?.();
  const status = result.opened ? "Table opened" : result.added ? "Bet added" : "You joined";
  const stake = result.stake ? ` · ${coinEmoji()} **${format.format(result.stake)}** reserved` : "";
  const choice = kind === "roulette" && bet !== undefined ? ` · ${rouletteBetLabel(bet)}` : "";
  return reply(message, `${status}${stake}${choice}.`);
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

async function stopActiveGame({ games, links, onGroupChange, onEloStop }, message, args) {
  if (args.length > 1) return reply(message, "Use `.stop`, `.end`, or `.stop <game>`.");
  const channel = message.channelId;
  const user = message.author.id;
  const isSeaside = links?.get(user) === "seaside_tiramisu";
  const quiz = activeQuiz(games, channel);
  const requested = aliases.get(args[0]) ?? args[0];
  const kind = Object.hasOwn(groupCommands, requested) ? groupCommands[requested] : requested;
  if (["gte", "gtm", "gtt", "gttg"].includes(kind) || (!kind && quiz)) {
    return handleQuizCommand({ games, links, onEloStop }, message, kind ?? quiz, ["stop"], reply);
  }

  const table = games.groups.current(channel, kind);
  if (table) {
    const result = await games.groups.stop(message.id, channel, user, table.kind, isSeaside);
    if (result.error) return reply(message, result.error);
    onGroupChange?.();
    return;
  }

  const hand = games.current(user, channel);
  if (hand && (!kind || hand.kind === kind)) {
    return showResult(message, await games.stopHand(message.id, user, channel, hand.kind));
  }
  if (kind === "raffle" || (!kind && games.raffles.current(channel))) {
    const result = await games.raffles.stop(channel, user, isSeaside);
    return reply(message, result.error ?? "Raffle ended.");
  }
  return reply(message, "There’s no matching game to end in this channel.");
}

export async function handleCommand(
  { games, links, accountGuildId, coinOperatorId, onGroupChange, onEloStop },
  message,
  command,
  args,
) {
  const user = message.author.id;
  if (command === "help") return showHelp(message, args, reply);
  if (command === "stop") {
    return stopActiveGame({ games, links, onGroupChange, onEloStop }, message, args);
  }
  if (command === "alias") return showAliases(links, message, args, reply);
  if (quizCommands.has(command)) {
    return handleQuizCommand({ games, links, onEloStop }, message, command, args, reply);
  }
  if (
    command === "betmode" ||
    (speedCommands.has(command) && args.length === 1 && ["fast", "slow"].includes(args[0]))
  ) {
    return setBetPresentation(games, message, args, onGroupChange);
  }
  const startKind = groupStartKind(command, args);
  if (startKind) {
    if (args.length !== 1) return reply(message, `Use \`.${command} start\`.`);
    const result = await games.groups.start(message.id, message.channelId, user, startKind);
    if (result.error) return reply(message, result.error);
    onGroupChange?.();
    return;
  }
  if (Object.hasOwn(groupCommands, command)) {
    return groupCommand(games, message, groupCommands[command], args, onGroupChange);
  }
  if (command === "blackjack" || blackjackMoves.has(command)) {
    const table = games.groups.current(message.channelId, "blackjack");
    if (table && command === "blackjack")
      return groupCommand(games, message, "blackjack", args, onGroupChange, true);
    if (table?.state.seats.some((seat) => seat.user === user)) {
      return groupCommand(games, message, "blackjack", [command, ...args], onGroupChange);
    }
  }
  if (command === "fish") return showFishing(games, message, args);
  if (command === "timely") {
    if (args.length) return reply(message, "Use \`.timely\` to claim 2 coins.");
    const claim = await games.claimTimely(message.id, user, message.createdTimestamp);
    if (claim.error) return reply(message, claim.error);
    const next = `<t:${Math.ceil(claim.nextAt / 1000)}:R>`;
    return reply(
      message,
      claim.amount
        ? `You claimed ${coinEmoji()} **${claim.amount}**. Next claim ${next}.`
        : `You can claim again ${next}.`,
    );
  }
  if (command === "give") return giveCoins(games, message, args);
  if (command === "gift" || command === "seize") {
    return handleCoinAdmin({ games, links, coinOperatorId }, message, command, args, reply);
  }
  if (command === "bank") {
    if (links.get(user))
      return reply(message, "Your linked coins are in your shared balance. Use `.$` to check it.");
    return showBank(games, message, args);
  }
  if (["raffle", "rafflejoin", "rafflecur"].includes(command)) {
    return manageRaffle(games.raffles, message, command, args);
  }
  if (command === "leaderboard") return showLeaderboard(message, args, reply);
  if (command === "roulettehistory") return showRouletteHistory(games, message, args);
  if (command === "roulette") {
    if (args[0] === "history") return showRouletteHistory(games, message, args.slice(1));
    if (args[0] === "winnings") {
      if (args.length !== 1) return reply(message, "Use `.roulette winnings`.");
      return showBetStats(games, message, "roulette");
    }
    if (games.groups.current(message.channelId, "roulette"))
      return groupCommand(games, message, "roulette", args, onGroupChange);
  }
  if (command === "betstats") {
    const game = aliases.get(args[0]) ?? args[0];
    if (
      args.length > 1 ||
      (game && !simpleGames.has(game) && !["poker", "blackjack"].includes(game))
    ) {
      return reply(
        message,
        "Use `.betstats [betflip|betdraw|slots|roulette|baccarat|blackjack|poker]`.",
      );
    }
    return showBetStats(games, message, game);
  }
  if (command === "points" || command === "networth") {
    return showWallet(games, links, message, command, args);
  }
  if (command === "account") {
    if (message.guildId !== accountGuildId) {
      return reply(message, "Account linking is managed in the bot’s original server.");
    }
    return manageAccount(games, links, message, args);
  }
  if (command === "markets") {
    if (args.length) return reply(message, commandAdvice("markets"));
    return reply(message, `[Browse Atomic Puzzles markets](${site}/betting)`);
  }
  if (command === "flip") {
    if (games.channelBusy(message.channelId))
      return reply(message, "There’s already a game in progress in this channel.");
    const count = args.length ? cappedInteger(args[0]) : 1;
    if (args.length > 1 || !Number.isInteger(count) || count < 1 || count > 20) {
      return reply(message, commandAdvice("flip", "Choose a count from 1 to 20."));
    }
    if (count === 1) return showResult(message, { kind: "betflip", outcome: randomCoinSide() });
    return showResult(message, {
      kind: "betflip",
      flips: Array.from({ length: count }, randomCoinSide),
    });
  }
  if (command === "slots" && args[0] === "style") {
    return showSlotStyle(games, message, args.slice(1));
  }
  if (command === "shuffle") {
    if (args.length) throw new RangeError("Use .shuffle without arguments.");
    games.freeDecks.shuffle(message.guildId, message.id);
    return reply(message, "Shuffled the server deck.");
  }
  await games.expire();
  if (command === "last") {
    if (args.length) return reply(message, commandAdvice("last"));
    return showResult(message, games.last(user));
  }
  if (command === "baccarat") {
    if (args.length !== 2) return reply(message, commandAdvice("baccarat"));
    const previous = games.receipt(message.id, user);
    if (previous) {
      if (games.groups.current(message.channelId, "baccarat")) onGroupChange?.();
      return;
    }
    const result = await games.groups.join(
      message.id,
      message.channelId,
      user,
      "baccarat",
      parseStake(args[0]),
      parseBet("baccarat", args.slice(1)),
      Date.now(),
      { solo: true },
    );
    if (result.error) return reply(message, result.error);
    onGroupChange?.();
    return;
  }
  if (simpleGames.has(command)) {
    const [stake, ...guesses] = args;
    if (command === "slots" && args.length !== 1) {
      return reply(message, commandAdvice("slots", "Enter a whole coin amount or use all."));
    }
    return showResult(
      message,
      await games.play(
        message.id,
        user,
        command,
        parseStake(stake),
        parseBet(command, guesses),
        message.channelId,
      ),
    );
  }
  if (command === "blackjack" || command === "poker") {
    if (!args.length) {
      const hand = games.current(user);
      return hand?.kind === command
        ? showResult(message, hand)
        : reply(message, `Use .${command} <amount> to start a hand.`);
    }
    if (args.length !== 1) throw new RangeError(`Use .${command} <amount>.`);
    return showResult(
      message,
      await games.deal(
        message.id,
        user,
        command,
        parseStake(args[0]),
        Date.now(),
        message.channelId,
      ),
    );
  }
  if (command === "draw") {
    if (args.length) throw new RangeError("Use .draw without arguments.");
    const priorHand = games.receipt(message.id, user);
    if (priorHand) return showResult(message, priorHand);

    const priorCard = games.freeDecks.previous(message.guildId, message.id);
    if (priorCard === undefined && games.current(user)?.kind === "poker")
      return showResult(message, await games.act(message.id, user, "poker", []));

    if (priorCard === undefined && games.channelBusy(message.channelId)) {
      return reply(message, "There’s already a game in progress in this channel.");
    }
    const card =
      priorCard === undefined ? games.freeDecks.draw(message.guildId, message.id) : priorCard;
    return card === null
      ? reply(message, "The deck is empty. Use `.shuffle` to refill it.")
      : showResult(message, { kind: "betdraw", player: [card] });
  }
  if (command === "hold") {
    if (!args.length) {
      return reply(message, "Use `.hold 1 3 5` to keep positions in your poker hand.");
    }
    return showResult(message, await games.act(message.id, user, "poker", args.map(cappedInteger)));
  }
  if (args.length) throw new RangeError(`Use .${command} without arguments.`);
  return showResult(message, await games.act(message.id, user, "blackjack", command));
}
