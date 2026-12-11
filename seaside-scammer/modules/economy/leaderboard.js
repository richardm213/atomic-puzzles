import { isAtomicUsername } from "./accounts.js";
import { loadCoinLeaderboard } from "../../atomic-puzzles.js";
import { coinEmoji } from "../../coin-emoji.js";
import { replyWithPages } from "../../paged-reply.js";

const pageSize = 10;
const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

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
