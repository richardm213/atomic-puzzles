import { ButtonBuilder, ButtonStyle, escapeMarkdown } from "discord.js";

import { site } from "../../atomic-puzzles.js";
import { coinEmoji } from "../../coin-emoji.js";
import { replyWithPages } from "../../paged-reply.js";
import { canEmbedResult } from "../../command-utils.js";

const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
const signedCoins = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 6,
  signDisplay: "exceptZero",
});
const pageSize = 4;

async function loadOpenBets(username) {
  const endpoint = new URL("/api/betting", process.env.DISCORD_COIN_SYNC_URL || site);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "bettorProfile", username }),
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  });
  if (response.status === 404) return { openCost: 0, openPositions: [], markets: {} };
  if (!response.ok) throw new Error(`Bet lookup returned HTTP ${response.status}.`);

  const { result } = await response.json();
  if (
    !Number.isFinite(result?.openCost) ||
    typeof result.markets !== "object" ||
    result.markets === null ||
    Array.isArray(result.markets) ||
    !Array.isArray(result.openPositions) ||
    result.openPositions.some(
      ({ marketId, outcome, quantity, cost }) =>
        typeof marketId !== "string" ||
        !["yes", "no"].includes(outcome) ||
        !Number.isFinite(quantity) ||
        !Number.isFinite(cost),
    )
  ) {
    throw new Error("Invalid open bets response.");
  }
  return result;
}

function describeBet(position, market, coin) {
  const name = escapeMarkdown((market?.title || position.marketId).slice(0, 120));
  const fallback = position.outcome === "yes" ? "Yes" : "No";
  const selection = escapeMarkdown((market?.[position.outcome] || fallback).slice(0, 80));
  // A winning contract pays one coin, so its quantity is the gross payout.
  const payout = position.quantity;
  const profit = payout - position.cost;
  const value = [
    `🎯 **Pick:** ${selection} · ${coin} **Staked:** ${coins.format(position.cost)}`,
    `💰 **If correct:** ${coins.format(payout)} payout · **${signedCoins.format(profit)} net**`,
  ].join("\n");
  return { name, value };
}

export async function showSiteBets(links, message, args, reply) {
  if (args.length) return reply(message, "Use `.bets` to see your open Atomic Puzzles bets.");
  const username = links.get(message.author.id);
  if (!username) return reply(message, "Ask the server owner to link your Atomic Puzzles account.");

  let portfolio;
  try {
    portfolio = await loadOpenBets(username);
  } catch (error) {
    console.error("Could not load Atomic Puzzles bets:", error.message);
    return reply(message, "Your Atomic Puzzles bets are unavailable right now.");
  }
  const { markets, openCost, openPositions } = portfolio;
  if (!openPositions.length) return reply(message, "You have no open Atomic Puzzles bets.");

  const title = "🎟️ Open Atomic Puzzles bets";
  const coin = coinEmoji();
  const count = openPositions.length;
  const description = `${coin} **${coins.format(openCost)} coins staked** across **${coins.format(count)} open ${count === 1 ? "bet" : "bets"}**`;
  const pageCount = Math.ceil(count / pageSize);
  const useEmbed = canEmbedResult(message.channel);
  const linkButton = new ButtonBuilder()
    .setStyle(ButtonStyle.Link)
    .setLabel("View bets on Atomic Puzzles")
    .setURL(`${site}/@/${encodeURIComponent(username)}/betting`);
  return replyWithPages(message, reply, {
    pageCount,
    initialPage: 1,
    linkButton,
    render(page) {
      const start = (page - 1) * pageSize;
      const fields = openPositions
        .slice(start, start + pageSize)
        .map((position) => describeBet(position, markets[position.marketId], coin));
      const pageLabel = pageCount > 1 ? `Page ${page} of ${pageCount}` : null;
      if (useEmbed) {
        return {
          embeds: [
            {
              title,
              description,
              color: 0x466657,
              fields,
              ...(pageLabel ? { footer: { text: pageLabel } } : {}),
            },
          ],
        };
      }
      const entries = fields.map(({ name, value }) => `**${name}**\n${value}`);
      if (pageLabel) entries.push(`-# ${pageLabel}`);
      return { content: [`## ${title}\n${description}`, ...entries].join("\n\n") };
    },
  });
}
