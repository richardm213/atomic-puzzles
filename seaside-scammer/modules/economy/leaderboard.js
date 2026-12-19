import { isAtomicUsername } from "./accounts.js";
import { loadCoinLeaderboard } from "../../atomic-puzzles.js";
import { coinEmoji } from "../../coin-emoji.js";
import { replyWithPages } from "../../paged-reply.js";

const pageSize = 10;
const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const pnlCoins = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 6,
  signDisplay: "exceptZero",
});
const predictionPnlCoins = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});

export async function showPnlLeaderboard(games, message, args, reply, command) {
  const pageArg = args[0] ?? "1";
  if (args.length > 1 || !/^[1-9]\d{0,5}$/.test(pageArg)) {
    return reply(message, `Use .${command} [page].`);
  }

  const prediction = command === "plb";
  const pnlFormat = prediction ? predictionPnlCoins : pnlCoins;
  const rankings = prediction
    ? (await loadCoinLeaderboard())
        .filter(
          ({ username, realizedPnl }) =>
            isAtomicUsername(username) && Number.isFinite(realizedPnl) && realizedPnl !== 0,
        )
        .map(({ username, realizedPnl }) => ({
          name: `**${username.replaceAll("_", "\\_")}**`,
          pnl: Number(realizedPnl.toFixed(6)),
        }))
        .sort((a, b) => b.pnl - a.pnl || a.name.localeCompare(b.name))
    : games.gamblingRankings().map(({ userId, pnl }) => ({ name: `<@${userId}>`, pnl }));
  if (!rankings.length) {
    return reply(
      message,
      prediction
        ? "No realized prediction profits or losses yet."
        : "No settled Discord wagers yet.",
    );
  }

  const initialPage = Number(pageArg);
  const pageCount = Math.ceil(rankings.length / pageSize);
  if (initialPage > pageCount) return reply(message, `Choose a page from 1 to ${pageCount}.`);
  return replyWithPages(message, reply, {
    initialPage,
    pageCount,
    render(page) {
      const start = (page - 1) * pageSize;
      const title = prediction ? "Site Prediction P&L" : "Discord Gambling P&L";
      const rows = rankings
        .slice(start, start + pageSize)
        .map(
          ({ name, pnl }, index) =>
            `\`#${start + index + 1}\` ${name} · ${coinEmoji()} **${pnlFormat.format(pnl)}**`,
        );
      return [`## ${title}`, ...rows].join("\n");
    },
  });
}

export async function showLeaderboard(message, args, reply) {
  const pageArg = args[0] ?? "1";
  if (args.length > 1 || !/^[1-9]\d{0,5}$/.test(pageArg)) {
    return reply(message, "Use `.lb [page]`.");
  }

  const rankings = (await loadCoinLeaderboard())
    .filter(({ username, netWorth }) => isAtomicUsername(username) && Number.isFinite(netWorth))
    .sort((a, b) => b.netWorth - a.netWorth || a.username.localeCompare(b.username));
  if (!rankings.length) return reply(message, "No coin rankings are available yet.");

  const pageCount = Math.ceil(rankings.length / pageSize);
  const initialPage = Number(pageArg);
  if (initialPage > pageCount) return reply(message, `Choose a page from 1 to ${pageCount}.`);

  return replyWithPages(message, reply, {
    pageCount,
    initialPage,
    render(page) {
      const start = (page - 1) * pageSize;
      const rows = rankings
        .slice(start, start + pageSize)
        .map(
          ({ username, netWorth }, index) =>
            `\`#${start + index + 1}\` **${username.replaceAll("_", "\\_")}** · ${coinEmoji()} ${coins.format(netWorth)}`,
        );
      return ["## Net Worth Leaderboard", ...rows].join("\n");
    },
  });
}
