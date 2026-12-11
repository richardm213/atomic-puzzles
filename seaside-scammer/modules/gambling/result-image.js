import { AttachmentBuilder } from "discord.js";
import sharp from "sharp";

import { baccaratBetLabel, describeCard, jokerCard, rouletteWagers } from "./casino-rules.js";
import { coinEmoji } from "../../coin-emoji.js";
import { renderRoulette } from "./roulette-art.js";
import { renderCard } from "./single-result-art.js";
import { renderCoin, renderCoinFlips } from "./coin-art.js";
import { renderSlots } from "./slot-art.js";
import { renderBaccarat, renderBlackjack, tableHandTotal } from "./table-art.js";

const betSymbols = new Map([
  ["red", "🔴"],
  ["black", "⚫"],
  ["high", "⬆️"],
  ["low", "⬇️"],
]);

export const rouletteBetLabel = (bet) => betSymbols.get(bet) ?? bet;
export const roulettePocketIcon = (color) => (color === "green" ? "🟢" : rouletteBetLabel(color));

export function rouletteWagerSummary(entry) {
  const wagers = rouletteWagers(entry);
  const visible = wagers
    .slice(0, 3)
    .map(({ bet, stake }) => `${numberFormat.format(stake)} ${rouletteBetLabel(bet) ?? "—"}`);
  if (wagers.length > visible.length) visible.push(`+${wagers.length - visible.length} more`);
  return visible.join(" · ");
}

const width = 740;
const height = 220;
const titles = {
  betflip: "Coin Flip",
  betdraw: "Card Draw",
  blackjack: "Blackjack",
  poker: "Five-Card Draw",
  baccarat: "Baccarat",
  roulette: "Roulette",
  slots: "Seaside Slots",
};
const escape = (value) =>
  String(value).replace(
    /[<>&"']/g,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c],
  );
const text = (value, x, y, size, fill = "#f5ead4", weight = 600, align = "start") =>
  `<text x="${x}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${size}" fill="${fill}" font-weight="${weight}" text-anchor="${align}">${escape(value)}</text>`;

const cardRow = (cards, y, label) => {
  const spacing = Math.min(70, 465 / cards.length);
  return (
    text(label, 60, y + 38, 19, "#a9c4cb") +
    cards
      .map((card, index) => {
        const x = 190 + index * spacing;
        const hidden = card === null;
        const red = !hidden && [1, 2].includes(Math.floor(card / 13));
        return (
          `<rect x="${x}" y="${y}" width="57" height="69" rx="8" fill="${hidden ? "#254957" : "#f6e8cc"}" stroke="${hidden ? "#82aaa9" : "#d6b778"}"/>` +
          text(
            hidden ? "?" : describeCard(card),
            x + 28,
            y + 43,
            21,
            hidden ? "#b1d5d1" : red ? "#9f2d40" : "#152e3b",
            700,
            "middle",
          )
        );
      })
      .join("")
  );
};

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const delta = (points) =>
  points >= 0 ? `+${numberFormat.format(points)}` : `−${numberFormat.format(-points)}`;

const isDeathCard = (result) => result.kind === "betdraw" && result.outcome === "Death card";
const isJoker = (result) => result.kind === "betdraw" && result.player[0] === jokerCard;

function cardDrawOutcome(outcome) {
  return outcome
    ?.split(" · ")
    .map((label) => {
      const symbol = betSymbols.get(label);
      return symbol ? `${symbol} ${label[0].toUpperCase()}${label.slice(1)}` : label;
    })
    .join(" · ");
}

export function renderResult(result) {
  if (result.kind === "betflip")
    return result.flips
      ? renderCoinFlips(result.flips, result.coinAppearance)
      : renderCoin(result.outcome, result.coinAppearance);
  if (result.kind === "betdraw") return renderCard(result.player[0], isDeathCard(result));
  if (result.kind === "roulette") return renderRoulette(result.number);
  if (result.kind === "slots") return renderSlots(result.reels);
  if (result.kind === "blackjack") return renderBlackjack(result);
  if (result.kind === "baccarat") return renderBaccarat(result);

  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="sea" x2="1" y2="1"><stop stop-color="#0a1928"/><stop offset="1" stop-color="#173e49"/></linearGradient>
    </defs>
    <rect width="740" height="220" rx="20" fill="url(#sea)"/>
    <rect x="12" y="12" width="716" height="196" rx="13" fill="none" stroke="#e5ba74" stroke-opacity=".35"/>
    <g transform="translate(0 -102)">${cardRow(result.player, 130, "Your hand") + cardRow(result.dealer, 212, "Dealer")}</g>
  </svg>`),
  )
    .png()
    .toBuffer();
}

function flipSummary(flips) {
  const heads = flips.filter((side) => side === "heads").length;
  return `${heads} heads · ${flips.length - heads} tails`;
}

function blackjackEmbed(result, attachment) {
  const summary = [];
  if (result.change !== undefined) summary.push(`${coinEmoji()} **${delta(result.change)}**`);
  if (result.balance !== undefined) {
    summary.push(`Balance ${coinEmoji()} **${numberFormat.format(result.balance)}**`);
  }
  if (!result.outcome && result.expiresAt) {
    summary.push(`Auto-stand <t:${Math.floor(result.expiresAt / 1000)}:R>`);
  }
  if (!attachment) {
    if (result.outcome) summary.unshift(result.outcome);
    if (result.stake !== undefined) summary.push(`Bet ${numberFormat.format(result.stake)}`);
    const hands = result.splitHands?.map((hand) => hand.cards) ?? [result.player];
    summary.push(
      `Dealer ${tableHandTotal("blackjack", result.dealer).score} · You ${hands.map((cards) => tableHandTotal("blackjack", cards).score).join(" / ")}`,
    );
  }
  const embed = {
    title: "Blackjack",
    color: result.change > 0 ? 0x3da78c : result.change < 0 ? 0xbd5267 : 0x458897,
  };
  if (summary.length) embed.description = summary.join(" · ");
  if (attachment) embed.image = { url: `attachment://${attachment}` };
  if (result.expired) embed.footer = { text: "Automatic stand" };
  else if (result.dealing) embed.footer = { text: "Dealing cards" };
  else if (!result.outcome)
    embed.footer = {
      text: (result.moves ?? ["hit", "stand"]).map((move) => `.${move}`).join("  ·  "),
    };
  return embed;
}

function slotResultSummary({ reels, payout, stake }) {
  const matching = reels.find((symbol, index) => reels.indexOf(symbol) !== index);
  if (!matching) return "No match";
  const count = reels.filter((symbol) => symbol === matching).length;
  return `${count}× **${matching}** · ${numberFormat.format(payout / stake)}× payout`;
}

export function resultEmbed(result, attachment) {
  if (result.kind === "blackjack") return blackjackEmbed(result, attachment);
  const death = isDeathCard(result);
  const compactArt = result.kind === "betflip" && !result.flips;
  const outcome =
    result.kind === "betdraw"
      ? cardDrawOutcome(result.outcome)
      : result.kind === "baccarat" && result.outcome && result.outcome !== "tie"
        ? result.outcome[0].toUpperCase() + result.outcome.slice(1) + " wins"
        : result.outcome && result.outcome[0].toUpperCase() + result.outcome.slice(1);
  const description = result.flips
    ? flipSummary(result.flips)
    : death
      ? describeCard(result.player[0])
      : result.number !== undefined
        ? `${result.number} · ${outcome}`
        : (outcome ??
          (result.kind === "baccarat"
            ? "Dealing"
            : result.kind === "poker"
              ? "Your move · `.hold 1 3 5` · `.draw`"
              : describeCard(result.player[0])));
  const color = result.change > 0 ? 0x3da78c : result.change < 0 ? 0xbd5267 : 0x458897;
  const embed = {
    color,
    title: result.flips
      ? `${result.flips.length} Coin Flips`
      : death
        ? "☠️ Death Card"
        : isJoker(result)
          ? "🃏 Joker"
          : titles[result.kind],
    description,
    fields: [],
  };
  if (result.kind === "roulette" && result.change !== undefined && result.bet !== undefined) {
    embed.fields.push({
      name: result.wagers ? "Bets" : "Bet",
      value: result.wagers
        ? `${coinEmoji()} ${rouletteWagerSummary(result)}`
        : `${coinEmoji()} ${numberFormat.format(result.stake)} · ${rouletteBetLabel(result.bet)}`,
      inline: true,
    });
  }
  if (result.kind === "baccarat" && result.bet !== undefined) {
    embed.fields.push({
      name: "Bet",
      value: `${baccaratBetLabel(result.bet)} · ${coinEmoji()} ${numberFormat.format(result.stake)}`,
      inline: true,
    });
  }
  if (result.change !== undefined) {
    embed.fields.push({
      name: "Result",
      value: `${coinEmoji()} ${delta(result.change)}`,
      inline: true,
    });
  } else if (result.stake !== undefined) {
    embed.fields.push({
      name: "Bet",
      value: `${coinEmoji()} ${numberFormat.format(result.stake)}`,
      inline: true,
    });
  }
  if (result.balance !== undefined) {
    embed.fields.push({
      name: "Balance",
      value: `${coinEmoji()} ${numberFormat.format(result.balance)}`,
      inline: true,
    });
  }
  if (result.expired) embed.footer = { text: "Hand settled when the timer expired" };
  if (attachment) {
    embed[compactArt ? "thumbnail" : "image"] = { url: `attachment://${attachment}` };
    if (result.kind === "slots") embed.description = slotResultSummary(result);
  }
  return embed;
}

function describeHand(result, cards) {
  const faces = cards.map(describeCard).join("  ");
  if (result.kind !== "blackjack" && result.kind !== "baccarat") return faces;
  const { score } = tableHandTotal(result.kind, cards);
  return `${faces} · ${score}`;
}

export function resultMessage(result) {
  if (result.flips) return `**${result.flips.length} Coin Flips** · ${flipSummary(result.flips)}`;
  if (result.kind === "betflip" || result.kind === "betdraw") {
    const outcome =
      result.kind === "betflip"
        ? result.outcome[0].toUpperCase() + result.outcome.slice(1)
        : [describeCard(result.player[0]), cardDrawOutcome(result.outcome)]
            .filter(Boolean)
            .join(" · ");
    const label = isDeathCard(result)
      ? `☠️ ${outcome}`
      : isJoker(result)
        ? `🃏 ${outcome}`
        : outcome;
    if (result.change === undefined) return `**${label}**`;
    return `**${label}** · ${coinEmoji()} ${delta(result.change)} · Balance ${numberFormat.format(result.balance)}`;
  }

  const blackjack = result.kind === "blackjack";
  const blackjackOutcome = blackjack && result.outcome ? ` · ${result.outcome}` : "";
  const lines = [`**${titles[result.kind]}**${blackjackOutcome}`];
  if (result.outcome && !blackjack)
    lines.push(`${result.number === undefined ? "" : `${result.number} · `}${result.outcome}`);
  if (result.kind === "roulette" && result.bet !== undefined)
    lines.push(`${result.wagers ? "Bets" : "Bet"} ${coinEmoji()} ${rouletteWagerSummary(result)}`);
  if (result.kind === "baccarat" && result.bet !== undefined) {
    lines.push(
      `Bet ${coinEmoji()} ${numberFormat.format(result.stake)} · ${baccaratBetLabel(result.bet)}`,
    );
  }
  if (result.reels) lines.push(result.reels.join(" · "));
  if (result.splitHands) {
    result.splitHands.forEach((hand, index) =>
      lines.push(
        `Hand ${index + 1}: ${describeHand(result, hand.cards)}${hand.outcome ? ` · ${hand.outcome}` : ""}`,
      ),
    );
  } else if (result.player) {
    const playerLabel =
      result.kind === "baccarat" ? "Player" : result.dealer ? "Your hand" : "Card";
    lines.push(
      `${playerLabel}: ${describeHand(result, result.player)}${result.playerLabel ? ` · ${result.playerLabel}` : ""}`,
    );
  }
  if (result.dealer) {
    const dealerLabel = result.kind === "baccarat" ? "Banker" : "Dealer";
    lines.push(
      `${dealerLabel}: ${describeHand(result, result.dealer)}${result.dealerLabel ? ` · ${result.dealerLabel}` : ""}`,
    );
  }
  if (result.change !== undefined) {
    lines.push(
      `**${coinEmoji()} ${delta(result.change)}** · Balance **${numberFormat.format(result.balance)}**`,
    );
  } else if (blackjack) {
    const stake = result.stake === undefined ? "" : `Bet ${numberFormat.format(result.stake)} · `;
    const moves = (result.moves ?? ["hit", "stand"]).map((move) => `\`.${move}\``).join(" · ");
    lines.push(stake + (result.dealing ? "Dealing cards" : moves));
  } else if (result.kind === "poker") {
    lines.push("Next: `.hold 1 3 5` keeps those positions. `.draw` replaces all five cards.");
  }
  if (result.expired) lines.push("Your hand was settled when its timer ran out.");
  return lines.join("\n");
}

export async function resultPayload(result, useEmbed, content = resultMessage(result)) {
  const files = [];
  try {
    files.push(
      new AttachmentBuilder(await renderResult(result), {
        name: `${result.kind}.png`,
        description: content.slice(0, 500),
      }),
    );
  } catch (error) {
    console.error("Could not render a result image:", error.message);
  }
  return useEmbed ? { embeds: [resultEmbed(result, files[0]?.name)], files } : { content, files };
}
