import { isAtomicUsername } from "./accounts.js";
import { commandAdvice } from "./command-advice.js";
import { coinEmoji } from "./coin-emoji.js";
import { discordCoinSyncConfigured, giftSiteCoins } from "./discord-coin-sync.js";

const format = new Intl.NumberFormat("en-US");

export async function handleCoinAdmin(
  { games, links, coinOperatorId },
  message,
  command,
  args,
  reply,
) {
  const operatorId = message.author.id;
  if (operatorId !== coinOperatorId) return reply(message, "Only Seaside can use this command.");

  const [amountText, recipientText, ...words] = args;
  const debitAll = command === "seize" && amountText?.toLowerCase() === "all";
  const amount = debitAll ? "all" : /^[1-9]\d*$/.test(amountText ?? "") ? Number(amountText) : NaN;
  const memberId = /^<@!?(\d{17,20})>$/.exec(recipientText ?? "")?.[1];
  const note = words.join(" ").trim();
  if (
    !recipientText ||
    (!debitAll && !Number.isSafeInteger(amount)) ||
    (command === "gift" && amount > 100_000) ||
    note.length > 280
  ) {
    return reply(message, commandAdvice(command));
  }

  if (command === "gift") {
    const recipient = memberId ? links.get(memberId) : recipientText.toLowerCase();
    if (!recipient || !isAtomicUsername(recipient)) {
      return reply(message, "Use a linked Discord member or an Atomic Puzzles username.");
    }
    if (!discordCoinSyncConfigured()) return reply(message, "Site coin gifts are unavailable.");
    let result;
    try {
      result = await giftSiteCoins({
        id: message.id,
        operatorId,
        recipient,
        amount,
        message: note || null,
      });
    } catch (error) {
      console.error("Discord site gift confirmation failed:", error.message);
      return reply(
        message,
        "I couldn't confirm the gift. Check the site coin history before sending it again.",
      );
    }
    if (result.error) return reply(message, result.error);
    return reply(
      message,
      `Sent ${coinEmoji()} **${format.format(result.amount)}** site coins to **${result.recipientUsername}**.`,
    );
  }

  if (!memberId) return reply(message, commandAdvice(command));
  const member =
    message.mentions.members?.get(memberId) ??
    (await message.guild.members.fetch(memberId).catch(() => null));
  if (!member || member.user.bot) return reply(message, "Choose a person in this server.");
  const result = await games.seizeCoins(message.id, operatorId, memberId, amount, note);
  if (result.error) return reply(message, result.error);
  return reply(
    message,
    `Seized ${coinEmoji()} **${format.format(result.amount)}** Discord coins from <@${memberId}>.`,
  );
}
