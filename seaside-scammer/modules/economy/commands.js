import { PermissionFlagsBits } from "discord.js";

import { isPositiveCoinAmount } from "../../coin-limits.js";
import {
  accountSearchTerms,
  discordMemberNames,
  isAtomicUsername,
  suggestAccounts,
} from "./accounts.js";
import { showAliases } from "./alias-command.js";
import { archiveQuery, loadCoinBalance, loadCoinLeaderboard, site } from "../../atomic-puzzles.js";
import { commandAdvice } from "../help/command-advice.js";
import { format, noMentions, parseCoinAmount, reply } from "../../command-utils.js";
import { coinEmoji } from "../../coin-emoji.js";
import { claimDailyCoins } from "./discord-coin-sync.js";
import { showCoinTransactions } from "./coin-transactions.js";
import { showLeaderboard, showPnlLeaderboard } from "./leaderboard.js";
import { handleShop } from "./shop-commands.js";
import { showSiteBets } from "./site-bets.js";
import { isBankBalanceRequest } from "./manifest.js";

async function showWallet(games, links, message, args) {
  const query = args.join(" ").trim();
  const mention = /^<@!?(\d{17,20})>$/.exec(query)?.[1];
  if (query.length > 100 || (!mention && query.startsWith("<@"))) {
    return reply(message, "Invalid balance lookup.");
  }

  const balanceReply = (name, balance) =>
    reply(message, `${name} has ${coinEmoji()} **${format.format(balance)}**`);
  const author = message.author.id;
  let memberId = mention ?? author;
  if (mention) {
    const member =
      message.mentions?.members?.get(mention) ??
      (await message.guild?.members.fetch(mention).catch(() => null));
    if (!member || member.user.bot) return reply(message, "Choose a person in this server.");
  } else if (query) {
    const name = query.replace(/^@/, "");
    const username = name.toLowerCase();
    const linkedId = links.discordIdFor?.(username);
    if (linkedId === author) {
      memberId = author;
    } else {
      if (isAtomicUsername(username)) {
        const balance = await loadCoinBalance(username);
        if (balance !== null) return balanceReply(`**${username}**`, balance);
        if (linkedId) return reply(message, "That account has no public coin balance.");
      }

      const members = message.guild?.members;
      const search = await members?.search({ query: name, limit: 25 }).catch(() => null);
      const matches = new Set();
      for (const member of [...(members?.cache?.values() ?? []), ...(search?.values() ?? [])]) {
        if (
          !member.user.bot &&
          discordMemberNames(member).some((label) => label.toLowerCase() === username)
        ) {
          matches.add(member.id);
        }
      }
      if (matches.size > 1)
        return reply(message, "More than one member has that name. Use a mention.");
      [memberId] = matches;
      if (!memberId) return reply(message, "No matching Atomic Puzzles account or Discord member.");
    }
  }

  const username = links.get(memberId);
  const balance =
    username && memberId !== author
      ? await loadCoinBalance(username)
      : games.readWalletBalance
        ? await games.readWalletBalance(memberId)
        : games.balance(memberId);
  if (balance === null) return reply(message, "That account has no public coin balance.");
  return balanceReply(username ? `**${username}**` : `<@${memberId}>`, balance);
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
    if (!(await games.changeWalletLink(id, () => links.unlink(id))))
      return reply(message, "That member has no link.");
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
    if (!(await games.changeWalletLink(id, () => links.link(id, canonical, message.author.id)))) {
      return reply(message, "This member or Atomic Puzzles account already has a link.");
    }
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
    !isPositiveCoinAmount(amount)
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
  if (!recipient || !isPositiveCoinAmount(amount)) {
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

async function awardCoins(games, message, [first, second, ...extra]) {
  const permissions = message.member?.permissions;
  if (
    !message.guild ||
    !(permissions?.has(PermissionFlagsBits.ModerateMembers) ||
      permissions?.has(PermissionFlagsBits.ManageGuild))
  ) {
    return reply(message, "Only server moderators can award coins.");
  }

  const [rawAmount, mention] = first?.startsWith("<@") ? [second, first] : [first, second];
  const recipient = /^<@!?(\d{17,20})>$/.exec(mention ?? "")?.[1];
  const amount = parseCoinAmount(rawAmount);
  if (extra.length || !recipient || !isPositiveCoinAmount(amount)) {
    return reply(message, commandAdvice("award"));
  }
  const member =
    message.mentions?.members?.get(recipient) ??
    (await message.guild.members.fetch(recipient).catch(() => null));
  if (!member || member.user.bot) return reply(message, "Choose a person in this server.");

  const award = await games.awardCoins(message.id, message.author.id, recipient, amount);
  if (award.error) return reply(message, award.error);
  return reply(message, `Awarded ${coinEmoji()} **${format.format(award.amount)}** to <@${recipient}>.`);
}

export async function handleEconomy({ games, links, accountGuildId }, message, command, args) {
  const user = message.author.id;
  if (command === "$") return showWallet(games, links, message, args);
  if (command === "curtrs") return showCoinTransactions(links, message, args);
  if (command === "alias") return showAliases(links, message, args, reply);
  if (command === "leaderboard") return showLeaderboard(message, args, reply);
  if (command === "plb") return showPnlLeaderboard(games, message, args, reply, command);
  if (command === "bets") return showSiteBets(links, message, args, reply);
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
  if (command === "daily") {
    if (args.length) return reply(message, commandAdvice("daily"));
    const username = links.get(user);
    const result = username ? await claimDailyCoins(user, username) : { status: "unlinked" };
    if (result.status === "unlinked") {
      return reply(message, "Link your Atomic Puzzles account to claim the daily bonus.");
    }
    if (result.status === "already_claimed") {
      return reply(message, "You already claimed today’s bonus. It resets at midnight UTC.");
    }
    return reply(
      message,
      `Daily bonus claimed. You received ${coinEmoji()} **${result.awarded}**.`,
    );
  }
  if (command === "shop" || command === "buy") {
    return handleShop(message, command, args, links, reply);
  }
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
  if (command === "award") return awardCoins(games, message, args);

  if (command === "bank") {
    if (!isBankBalanceRequest(args) && links.get(user))
      return reply(message, "Your linked coins are in your shared balance. Use `.$` to check it.");
    return showBank(games, message, args);
  }
}
