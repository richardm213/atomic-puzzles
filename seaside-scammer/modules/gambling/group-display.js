import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle } from "discord.js";

import {
  baccaratBetLabel,
  baccaratTotal,
  blackjackMoves,
  blackjackPlayerStake,
  blackjackTotal,
  describeCard,
} from "./casino-rules.js";
import { coinEmoji } from "../../coin-emoji.js";
import { holdemPayload } from "./poker-discord.js";
import { resultPayload, rouletteBetLabel, rouletteWagerSummary } from "./result-image.js";
import { coinDuelGames, oppositeDuelBet } from "./coin-duels.js";
import { renderBlackjackDealer } from "./table-art.js";

const titles = {
  blackjack: "Group Blackjack",
  baccarat: "Group Baccarat",
  betflip: "Group Coin Flip",
  roulette: "Group Roulette",
};
export const groupJoinUsage = {
  blackjack: ".join <amount>",
  baccarat: ".join <amount> <bet>",
  betflip: ".join <amount> <heads|tails>",
  roulette: ".join <amount> <bet>",
};
const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const cards = (hand) => hand.map((card) => (card === null ? "🂠" : describeCard(card))).join("  ");
const closeTime = (table) => `<t:${Math.ceil(table.next_at / 1000)}:R>`;
const net = (amount) => `${coinEmoji()} ${amount > 0 ? "+" : ""}${coins.format(amount)}`;
const byPlayer = (state) => state.seats.map((seat) => `<@${seat.user}> · ${net(seat.change)}`);

async function coinDuelPayload(table, useEmbed) {
  const { state } = table;
  const title = `${coinDuelGames[state.game].name} Duel`;
  if (state.stage === "cancelled") {
    return { content: `## ${title}\n${state.stopped ? "Duel declined." : "Offer expired."} Stake returned.` };
  }
  if (state.stage === "lobby") {
    const [host] = state.seats;
    const guest = state.opponent ? `<@${state.opponent}>` : "Open seat";
    const buttons = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`coin-duel:accept:${table.id}`).setLabel("Accept").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`coin-duel:decline:${table.id}`).setLabel("Decline").setStyle(ButtonStyle.Secondary),
    );
    return {
      content: [
        `## ${title}`,
        `${coinEmoji()} **${coins.format(host.stake)}** each · winner gets **${coins.format(host.stake * 2)}**`,
        `<@${host.user}> · **${host.bet}**\n${guest} · **${oppositeDuelBet(state.game, host.bet)}**`,
        `Accept with \`.join\` · closes ${closeTime(table)}`,
      ].join("\n"),
      components: [buttons],
    };
  }
  const payload = await resultPayload({ kind: state.game, ...state.result }, useEmbed);
  const results = state.seats.map(({ user, bet, change }) => `<@${user}> · ${bet} · ${net(change)}`).join("\n");
  const label = state.seats.every(({ change }) => change === 0) ? "Push · stakes returned" : "Net results";
  if (payload.embeds) {
    payload.embeds[0].title = `${title} Result`;
    payload.embeds[0].fields.push({ name: label, value: results });
  } else {
    payload.content += `\n\n**${label}**\n${results}`;
  }
  return payload;
}

export const blackjackSeat = (state) => state.turn?.seat ?? state.focusSeat ?? 0;
export const blackjackDealerTurn = (state) =>
  !state.solo && (state.stage === "dealer" || state.stage === "settled");

async function blackjackDealerPayload(state, useEmbed) {
  const dealer = state.dealerShown ? state.dealer : state.dealer.slice(0, 1);
  const title = "Group Blackjack · Dealer";
  const description = `${cards(dealer)} · ${blackjackTotal(dealer)}`;
  const results =
    state.stage === "settled"
      ? state.seats.map(
          ({ user, change }, index) => `Seat ${index + 1} · <@${user}> · ${net(change)}`,
        )
      : [];
  const files = [];
  try {
    files.push(
      new AttachmentBuilder(await renderBlackjackDealer(dealer), {
        name: "blackjack-dealer.png",
        description: `Dealer: ${description}`,
      }),
    );
  } catch (error) {
    console.error("Could not render the blackjack dealer:", error.message);
  }

  if (!useEmbed) return { content: [`## ${title}`, description, ...results].join("\n"), files };
  const embed = { title, color: 0x458897 };
  if (files.length) embed.image = { url: `attachment://${files[0].name}` };
  else embed.description = description;
  if (results.length) embed.fields = [{ name: "Net results", value: results.join("\n") }];
  return { embeds: [embed], files };
}

function blackjackView(state, index) {
  const seat = state.seats[index];
  return {
    kind: "blackjack",
    dealer: state.solo && state.dealerShown ? state.dealer : state.dealer.slice(0, 1),
    player: seat.hands[0].cards,
    ...(state.solo ? {} : { playerLabel: `Seat ${index + 1}` }),
    stake: seat.hands.reduce((sum, hand) => sum + hand.stake, 0),
    ...(seat.hands.length > 1 ? { splitHands: seat.hands } : {}),
    ...(seat.change !== undefined ? { change: seat.change, outcome: seat.hands[0].outcome } : {}),
  };
}

export async function groupPayload(table, balance, useEmbed, { seatIndex, coinAppearance } = {}) {
  const { kind, state } = table;
  if (kind === "coin-duel") return coinDuelPayload(table, useEmbed);
  if (kind === "poker") return holdemPayload(table, useEmbed, balance);
  const heading = `## ${titles[kind]}`;
  if (state.stage === "cancelled") {
    const detail = state.stopped
      ? state.seats.length
        ? "The host ended the lobby. Stakes were refunded."
        : "The host ended the lobby."
      : "Nobody joined this round.";
    return { content: `${heading}\n${detail}` };
  }
  if (state.stage === "lobby") {
    const usage = kind === "blackjack" && state.defaultStake !== undefined ? ".join" : groupJoinUsage[kind];
    return {
      content: [
        heading,
        `Joining closes ${closeTime(table)} · Use \`${usage}\` to join.`,
        ...state.seats.map((seat, index) => {
          if (kind === "roulette" && seat.wagers?.length > 1)
            return `<@${seat.user}> · Bets ${coinEmoji()} ${rouletteWagerSummary(seat)}`;
          const bet =
            kind === "roulette"
              ? rouletteBetLabel(seat.bet)
              : kind === "baccarat"
                ? baccaratBetLabel(seat.bet)
                : seat.bet;
          const seatLabel = kind === "blackjack" ? `Seat ${index + 1} · ` : "";
          return `${seatLabel}<@${seat.user}> · Bet ${coinEmoji()} ${coins.format(seat.stake)}${bet === undefined ? "" : ` · ${bet}`}`;
        }),
      ].join("\n"),
    };
  }
  if (kind === "roulette") {
    const { number, outcome } = state.result;
    const payload = await resultPayload({ kind, number, outcome }, useEmbed);
    const results = byPlayer(state).join("\n");
    if (payload.embeds) {
      const [embed] = payload.embeds;
      embed.title = "Group Roulette Result";
      embed.fields.push({ name: "Net results", value: results });
    } else {
      payload.content = `${payload.content}\n\n**Net results**\n${results}`;
    }
    return payload;
  }
  if (kind === "blackjack") {
    if (seatIndex === undefined && blackjackDealerTurn(state)) {
      return blackjackDealerPayload(state, useEmbed);
    }
    seatIndex ??= blackjackSeat(state);
    const view = blackjackView(state, seatIndex);
    const seat = state.seats[seatIndex];
    if (state.solo) {
      if (state.stage === "settled") return resultPayload(seat.result, useEmbed);
      if (state.stage === "turn") {
        const hand = seat.hands[state.turn.hand];
        view.balance = balance(seat.user);
        view.moves = blackjackMoves(
          hand.cards, hand.stake, view.balance, seat.hands.length === 1, blackjackPlayerStake(state.seats, seat.user),
        );
        view.expiresAt = table.next_at;
      } else {
        view.dealing = true;
      }
      return resultPayload(view, useEmbed);
    }
    const lines = [];
    if (state.stage === "turn" && state.turn.seat === seatIndex) {
      const hand = seat.hands[state.turn.hand];
      const moves = blackjackMoves(
        hand.cards,
        hand.stake,
        balance(seat.user),
        seat.hands.length === 1,
        blackjackPlayerStake(state.seats, seat.user),
      );
      lines.push(
        `${view.playerLabel} · <@${seat.user}> to play ${closeTime(table)} · ${moves.map((move) => `\`.${move}\``).join(" · ")}`,
      );
    } else {
      const closed = seat.hands.every((hand) => hand.done);
      lines.push(`${view.playerLabel} · <@${seat.user}>${closed ? " · Turn complete" : ""}`);
    }
    const fallback = [
      ...lines,
      `Dealer · ${cards(view.dealer) || "—"}`,
      ...seat.hands.map((hand) => `${cards(hand.cards) || "—"} · ${blackjackTotal(hand.cards)}`),
    ].join("\n");
    const payload = await resultPayload(view, useEmbed, fallback);
    const status = payload.files.length ? lines.join("\n") : fallback;
    if (payload.embeds) {
      const [embed] = payload.embeds;
      embed.title = titles.blackjack;
      embed.description = status;
      delete embed.footer;
    } else {
      payload.content = [heading, status].join("\n");
    }
    return payload;
  }
  if (kind === "baccarat") {
    const settled = state.stage === "settled";
    if (settled && state.solo) return resultPayload(state.seats[0].result, useEmbed);
    const player = settled
      ? state.result.player
      : state.result.player.slice(0, state.visible.player);
    const banker = settled
      ? state.result.dealer
      : state.result.dealer.slice(0, state.visible.dealer);
    const lines = [
      `**Player** · ${cards(player) || "—"}${player.length ? ` · ${baccaratTotal(player)}` : ""}`,
      `**Banker** · ${cards(banker) || "—"}${banker.length ? ` · ${baccaratTotal(banker)}` : ""}`,
    ];
    if (settled) lines.push(`**${state.result.outcome.toUpperCase()}**`);
    for (const seat of state.seats) {
      lines.push(
        `<@${seat.user}> · ${baccaratBetLabel(seat.bet)} · ${coinEmoji()} ${coins.format(seat.stake)}${settled ? ` · ${net(seat.change)} net` : ""}`,
      );
    }
    const view = {
      kind,
      player,
      dealer: banker,
      ...(settled ? { outcome: state.result.outcome } : {}),
    };
    const title = state.solo ? "Baccarat" : titles.baccarat;
    const payload = await resultPayload(view, useEmbed, [`## ${title}`, ...lines].join("\n"));
    if (payload.embeds) {
      payload.embeds[0].title = title;
      payload.embeds[0].description = lines.join("\n");
    }
    return payload;
  }
  const payload = await resultPayload(
    { kind, outcome: state.result.outcome, coinAppearance },
    useEmbed,
  );
  payload.content = [payload.content, ...byPlayer(state)].filter(Boolean).join("\n");
  return payload;
}
