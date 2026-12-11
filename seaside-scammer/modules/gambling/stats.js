import { commandAdvice } from "../help/command-advice.js";
import { resolveCommand } from "../../command-registry.js";
import { format, reply } from "../../command-utils.js";
import { coinEmoji } from "../../coin-emoji.js";
import { replyWithPages } from "../../paged-reply.js";
import { roulettePocketIcon, rouletteWagerSummary } from "./result-image.js";

const formatRoi = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 2,
});

const betGameNames = new Map([
  ["betflip", "Coin Flip"],
  ["betdraw", "Bet Draw"],
  ["slots", "Slots"],
  ["roulette", "Roulette"],
  ["baccarat", "Baccarat"],
  ["blackjack", "Blackjack"],
  ["poker", "Poker"],
]);

function betStatsTable(entries) {
  const header = ["Game", "Wagered", "Net", "ROI"];
  const rows = [];
  for (const [name, stats] of entries) {
    if (!stats?.rounds) continue;
    const roi =
      stats.wagered > 0 ? formatRoi.format((stats.wagered + stats.net) / stats.wagered) : "—";
    const net = `${stats.net > 0 ? "+" : ""}${format.format(stats.net)}`;
    rows.push([name, format.format(stats.wagered), net, roi]);
  }
  if (!rows.length) return "No settled bets.";

  const widths = header.map((label, index) =>
    Math.max(label.length, ...rows.map((row) => row[index].length)),
  );
  const rule = widths.map((width) => "─".repeat(width)).join("─┼─");
  const renderRow = (row) =>
    row
      .map((value, index) =>
        index === 0 ? value.padEnd(widths[index]) : value.padStart(widths[index]),
      )
      .join(" │ ");
  const lines = [renderRow(header), rule];
  for (const row of rows) {
    if (row[0] === "TOTAL" && lines.length > 2) lines.push(rule);
    lines.push(renderRow(row));
  }
  return `\`\`\`\n${lines.join("\n")}\n\`\`\``;
}

async function showBetStats(games, message, user, game) {
  await games.expire();
  let entries;
  if (game) {
    entries = [[betGameNames.get(game), games.betStats(user, game)]];
  } else {
    const report = new Map(games.betStatsReport(user).map((row) => [row.kind, row]));
    entries = [...betGameNames].map(([kind, name]) => [name, report.get(kind)]);
    entries.push(["TOTAL", report.get(null)]);
  }

  const title = user ? `Bet stats for <@${user}>` : "Bet stats for all players";
  return reply(message, `${coinEmoji()} **${title}**\n${betStatsTable(entries)}`);
}

export async function betStatsCommand(games, message, args) {
  const author = message.author.id;
  const mention = /^<@!?(\d{17,20})>$/.exec(args[0] ?? "")?.[1];
  const self = args[0] === "me";
  const user = self ? author : (mention ?? null);
  const [gameArg, ...extra] = mention || self ? args.slice(1) : args;
  const game = resolveCommand(gameArg);
  if (!extra.length && game === "poker" && !user)
    return reply(message, "Use `.betstats me poker` or `.betstats @member poker` for personal poker stats.");
  if (extra.length || (game && !betGameNames.has(game))) {
    return reply(message, commandAdvice("betstats"));
  }
  if (mention && mention !== author) {
    const member =
      message.mentions.members?.get(mention) ??
      (await message.guild.members.fetch(mention).catch(() => null));
    if (!member || member.user.bot) return reply(message, "Choose a person in this server.");
  }
  return showBetStats(games, message, user, game);
}

export function showRouletteHistory(games, message, args) {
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
