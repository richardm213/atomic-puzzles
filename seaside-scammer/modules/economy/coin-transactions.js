import { escapeMarkdown } from "discord.js";

import { site } from "../../atomic-puzzles.js";
import { coinEmoji } from "../../coin-emoji.js";
import { reply } from "../../command-utils.js";
import { commandAdvice } from "../help/command-advice.js";

const signedCoins = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 6,
  signDisplay: "exceptZero",
});

export async function showCoinTransactions(links, message, args) {
  if (args.length) return reply(message, commandAdvice("curtrs"));
  const username = links.get(message.author.id);
  if (!username) return reply(message, "Link your Atomic Puzzles account to see its coin history.");

  const endpoint = new URL("/api/coins", process.env.DISCORD_COIN_SYNC_URL || site);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "transactions", username }),
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Coin history lookup returned HTTP ${response.status}.`);
  const { result } = await response.json();
  if (!Array.isArray(result)) throw new Error("Invalid coin history response.");
  if (!result.length) return reply(message, "You have no coin transactions yet.");

  const rows = result.slice(0, 10).map((transaction) => {
    const { amount, reason, metadata, description, created_at: createdAt } = transaction;
    const timestamp = Math.floor(Date.parse(createdAt) / 1_000);
    if (
      transaction.username !== username ||
      !Number.isFinite(amount) ||
      typeof reason !== "string" ||
      !Number.isFinite(timestamp)
    ) {
      throw new Error("Invalid coin transaction.");
    }
    const label =
      reason === "discord_activity" && metadata?.operation === "awardCoins"
        ? "Discord moderator award"
        : typeof description === "string" && description
          ? description
          : reason.replaceAll("_", " ");
    return `${coinEmoji()} **${signedCoins.format(amount)}** · ${escapeMarkdown(label.slice(0, 80))} · <t:${timestamp}:R>`;
  });
  const historyUrl = `${site}/rankings/coins?view=transactions&player=${encodeURIComponent(username)}`;
  return reply(
    message,
    ["**Recent coin transactions**", ...rows, `[Full history](${historyUrl})`].join("\n"),
  );
}
