import { addCoins, coinCents, isPositiveCoinAmount, maxWagerCoins } from "../../coin-limits.js";
import { compareRanks, pokerNames, pokerRank, shuffledDeck } from "./casino-rules.js";
import { randomInt } from "../../game-random.js";

export const holdemSeatLimit = 6;
export const holdemTimeout = 60_000;
export const holdemMoves = new Set(["check", "call", "bet", "raise", "fold"]);
export const holdemWagerLabels = { halfpot: "½ pot", pot: "1× pot", allin: "All in" };
const streets = ["Preflop", "Flop", "Turn", "River"];
export const holdemStreet = (state) => streets[state.street];
const remainingWager = (seat) => Math.max(0, addCoins(maxWagerCoins, -seat.stake));

function bestHoldemRank(cards) {
  if (cards.length === 5) return pokerRank(cards);
  let best = [];
  for (let index = 0; index < cards.length; index++) {
    const remaining = cards.filter((_, candidate) => candidate !== index);
    if (cards.length === 6) {
      const rank = pokerRank(remaining);
      if (compareRanks(rank, best) > 0) best = rank;
      continue;
    }
    // Omit each pair once when the entire board has been dealt.
    for (let second = index; second < remaining.length; second++) {
      const rank = pokerRank(remaining.filter((_, candidate) => candidate !== second));
      if (compareRanks(rank, best) > 0) best = rank;
    }
  }
  return best;
}

export function holdemHandName(cards, board) {
  if (cards.length + board.length < 5) return;
  return pokerNames[bestHoldemRank([...cards, ...board])[0]];
}

export function holdemSettlement(state) {
  const live = state.seats.filter((seat) => !seat.folded);
  const ranks = new Map();
  if (live.length > 1) {
    for (const seat of live) {
      const rank = bestHoldemRank([...seat.cards, ...state.board]);
      ranks.set(seat, rank);
      seat.handName = pokerNames[rank[0]];
    }
  }
  const roundingRefunds = new Map();
  for (const seat of state.seats) seat.payout = 0;
  const levels = [...new Set(state.seats.map((seat) => seat.stake))].sort((a, b) => a - b);
  let previous = 0;
  const buttonOrder = [...state.seats.slice(state.first), ...state.seats.slice(0, state.first)];
  for (const level of levels) {
    const contributors = buttonOrder.filter((seat) => seat.stake >= level);
    const amount = (coinCents(level) - coinCents(previous)) * contributors.length;
    previous = level;
    if (contributors.length === 1) {
      // Return the unmatched portion of the last bet rather than counting it as a wager.
      contributors[0].stake = addCoins(contributors[0].stake, -amount / 100);
      contributors[0].refund = addCoins(contributors[0].refund ?? 0, amount / 100);
      continue;
    }
    const eligible = contributors.filter((seat) => !seat.folded);
    if (!eligible.length) {
      const highestLiveStake = Math.max(...live.map((seat) => seat.stake));
      eligible.push(...live.filter((seat) => seat.stake === highestLiveStake));
    }
    if (eligible.length > 1) {
      eligible.sort((a, b) => compareRanks(ranks.get(b), ranks.get(a)));
    }
    const winners = eligible.filter(
      (seat) => seat === eligible[0] || compareRanks(ranks.get(seat), ranks.get(eligible[0])) === 0,
    );
    const share = Math.floor(amount / winners.length);
    for (const seat of winners) seat.payout = addCoins(seat.payout, share / 100);
    // Unsplit cents are returned to contributors instead of rounding a winner up.
    for (const seat of contributors.slice(0, amount % winners.length)) {
      roundingRefunds.set(seat, (roundingRefunds.get(seat) ?? 0) + 1);
    }
  }
  for (const [seat, cents] of roundingRefunds) {
    seat.stake = addCoins(seat.stake, -cents / 100);
    seat.refund = addCoins(seat.refund ?? 0, cents / 100);
  }
  state.stage = "settled";
  state.turn = null;
  delete state.deck;
}

function openStreet(state) {
  state.high = 0;
  state.minRaise = state.ante;
  for (const seat of state.seats) {
    seat.streetStake = 0;
    seat.acted = false;
  }
}

export function nextHoldemTurn(state, start) {
  const live = state.seats.filter((seat) => !seat.folded);
  if (live.length === 1) return false;
  const canBet = live.filter((seat) => !seat.allIn).length > 1;
  for (;;) {
    for (let offset = 0; offset < state.seats.length; offset++) {
      const index = (start + offset) % state.seats.length;
      const seat = state.seats[index];
      if (
        !seat.folded &&
        !seat.allIn &&
        (seat.streetStake < state.high || (canBet && !seat.acted))
      ) {
        state.turn = index;
        return true;
      }
    }
    if (state.street === streets.length - 1) return false;
    if (!canBet) {
      state.stage = "runout";
      state.turn = null;
      return false;
    }
    state.street++;
    openStreet(state);
    state.deck.pop(); // Burn one card before each set of community cards.
    state.board.push(...state.deck.splice(state.street === 1 ? -3 : -1));
    start = state.first;
  }
}

export function revealHoldemCard(state) {
  if (state.board.length !== 1 && state.board.length !== 2) {
    state.street++;
    state.deck.pop(); // Burn once before the flop, turn, and river.
  }
  state.board.push(state.deck.pop());
}

export function dealHoldem(state, balance) {
  state.stage = "betting";
  state.deck = shuffledDeck();
  state.board = [];
  state.street = 0;
  state.first = randomInt(state.seats.length);
  for (const seat of state.seats) {
    seat.cards = state.deck.splice(-2);
    seat.allIn = balance(seat.user) <= 0 || remainingWager(seat) === 0;
  }
  openStreet(state);
  return nextHoldemTurn(state, state.first);
}

export function holdemRaiseRange(state) {
  if (state.seats.filter((seat) => !seat.folded && !seat.allIn).length < 2) return;
  const min = addCoins(state.high, state.minRaise);
  const seat = state.seats[state.turn];
  const max = Math.min(state.betLimit, addCoins(seat.streetStake, remainingWager(seat)));
  if (min <= max) return { min, max };
}

export function holdemPresetWager(state, preset, spendable) {
  const seat = state.seats[state.turn];
  const owed = addCoins(state.high, -seat.streetStake);
  const available = addCoins(seat.streetStake, spendable);
  const allIn = preset === "allin";
  if (spendable <= 0) return;
  if (allIn && spendable <= owed) return { action: "call", amount: available };

  const range = holdemRaiseRange(state);
  if (!range) return;
  const max = Math.min(range.max, available);
  if (max < range.min || (allIn && available > max)) return;
  const potAfterCall = state.seats.reduce((pot, player) => addCoins(pot, player.stake), owed);
  const raise = preset === "halfpot" ? Math.ceil(coinCents(potAfterCall) / 2) / 100 : potAfterCall;
  const target = addCoins(state.high, raise);
  return {
    action: state.high ? "raise" : "bet",
    amount: allIn ? available : Math.max(range.min, Math.min(max, target)),
  };
}

export function playHoldem(state, action, amount, spendable, spend) {
  const seat = state.seats[state.turn];
  const owed = addCoins(state.high, -seat.streetStake);
  let payment = 0;
  if (action === "check" && owed) return "There’s a bet to call or fold to.";
  if (action === "call") {
    if (!owed) return "There’s nothing to call. Use check.";
    payment = Math.min(owed, Math.max(0, spendable), remainingWager(seat));
  }
  if (action === "bet" || action === "raise") {
    const expected = state.high ? "raise" : "bet";
    if (action !== expected) return `Use ${expected} on this betting round.`;
    const range = holdemRaiseRange(state);
    if (!range) return "Betting is capped. You can check, call, or fold as appropriate.";
    if (!isPositiveCoinAmount(amount) || amount < range.min || amount > range.max)
      return `Choose a total between ${range.min} and ${range.max} coins for this round.`;
    payment = addCoins(amount, -seat.streetStake);
    if (payment > spendable) return "You don’t have enough spendable coins for that amount.";
    state.minRaise = addCoins(amount, -state.high);
    state.high = amount;
  }
  if (payment) spend(seat.user, payment);
  if (action === "fold") seat.folded = true;
  if (action !== "fold" && (spendable <= payment || remainingWager(seat) === payment))
    seat.allIn = true;
  seat.streetStake = addCoins(seat.streetStake, payment);
  seat.stake = addCoins(seat.stake, payment);
  seat.acted = true;
  state.lastMove = { user: seat.user, action, payment, amount };
}
