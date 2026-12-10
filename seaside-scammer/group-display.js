import { baccaratTotal, blackjackMoves, blackjackTotal, describeCard } from "./casino-rules.js";
import { coinEmoji } from "./coin-emoji.js";
import { resultPayload, rouletteBetLabel, rouletteWagerSummary } from "./result-image.js";

const titles = {
  blackjack: "Group Blackjack",
  baccarat: "Group Baccarat",
  betflip: "Group Coin Flip",
  roulette: "Group Roulette",
};
const formats = {
  blackjack: ".bj <amount>",
  baccarat: ".bacg <amount> <player|banker|tie>",
  betflip: ".fg <amount> <heads|tails>",
  roulette: ".rg <amount> <bet>",
};
const coins = new Intl.NumberFormat("en-US");
const cards = (hand) => hand.map((card) => (card === null ? "🂠" : describeCard(card))).join("  ");
const closeTime = (table) => `<t:${Math.ceil(table.next_at / 1000)}:R>`;
const net = (amount) => `${coinEmoji()} ${amount > 0 ? "+" : ""}${coins.format(amount)}`;
const byPlayer = (state) => state.seats.map((seat) => `<@${seat.user}> · ${net(seat.change)}`);

export function roulettePayoutMessage(table) {
  if (table.kind !== "roulette" || table.state.stage !== "settled") return;
  return ["**Roulette payouts**", ...byPlayer(table.state)].join("\n");
}

export const blackjackSeat = (state) => state.turn?.seat ?? state.focusSeat ?? 0;

function blackjackView(state, index) {
  const seat = state.seats[index];
  return {
    kind: "blackjack",
    dealer: state.dealerShown ? state.dealer : state.dealer.slice(0, 1),
    player: seat.hands[0].cards,
    playerLabel: `Seat ${index + 1}`,
    stake: seat.hands.reduce((sum, hand) => sum + hand.stake, 0),
    ...(seat.hands.length > 1 ? { splitHands: seat.hands } : {}),
    ...(seat.change !== undefined ? { change: seat.change, outcome: seat.hands[0].outcome } : {}),
  };
}

export async function groupPayload(
  table,
  balance,
  useEmbed,
  seatIndex = blackjackSeat(table.state),
) {
  const { kind, state } = table;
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
    return {
      content: [
        heading,
        `Joining closes ${closeTime(table)} · Use \`${formats[kind]}\` to join.`,
        ...state.seats.map((seat) => {
          if (kind === "roulette" && seat.wagers?.length > 1)
            return `<@${seat.user}> · Bets ${coinEmoji()} ${rouletteWagerSummary(seat)}`;
          const bet = kind === "roulette" ? rouletteBetLabel(seat.bet) : seat.bet;
          return `<@${seat.user}> · Bet ${coinEmoji()} ${coins.format(seat.stake)}${bet === undefined ? "" : ` · ${bet}`}`;
        }),
      ].join("\n"),
    };
  }
  if (kind === "roulette") {
    const { number, outcome } = state.result;
    return resultPayload({ kind, number, outcome }, useEmbed);
  }
  if (kind === "blackjack") {
    const view = blackjackView(state, seatIndex);
    const seat = state.seats[seatIndex];
    const lines = [];
    if (state.stage === "turn" && state.turn.seat === seatIndex) {
      const hand = seat.hands[state.turn.hand];
      const moves = blackjackMoves(
        hand.cards,
        hand.stake,
        balance(seat.user),
        seat.hands.length === 1,
      );
      lines.push(
        `<@${seat.user}> to play ${closeTime(table)} · ${moves.map((move) => `\`.bj ${move}\``).join(" · ")}`,
      );
    } else {
      const closed = seat.hands.every((hand) => hand.done) && state.stage === "turn";
      lines.push(`${view.playerLabel} · <@${seat.user}>${closed ? " · Turn complete" : ""}`);
    }
    if (state.stage === "settled" && seatIndex === blackjackSeat(state))
      lines.push(...byPlayer(state));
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
    if (settled) lines.push(`**${state.result.outcome.toUpperCase()}**`, ...byPlayer(state));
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
  const payload = await resultPayload({ kind, outcome: state.result.outcome }, useEmbed);
  payload.content = [payload.content, ...byPlayer(state)].filter(Boolean).join("\n");
  return payload;
}
