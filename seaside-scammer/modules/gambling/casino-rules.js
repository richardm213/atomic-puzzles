import { addCoins, maxSharedCoins, maxWagerCoins, payoutCoins } from "../../coin-limits.js";
import { randomInt } from "../../game-random.js";

const colorAndRangeAliases = new Map([
  ["r", "red"],
  ["b", "black"],
  ["h", "high"],
  ["hi", "high"],
  ["l", "low"],
  ["lo", "low"],
]);
export const normalizeColorOrRange = (bet) => colorAndRangeAliases.get(bet) ?? bet;

export const randomCoinSide = () => (randomInt(2) === 0 ? "heads" : "tails");
export const ranks = "23456789TJQKA";
export const suits = ["♣", "♦", "♥", "♠"];
export const jokerCard = 52;
const redNumbers = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const rank = (card) => (card % 13) + 2;
const suit = (card) => Math.floor(card / 13);
export const describeCard = (card) =>
  card === null
    ? "hidden"
    : card === jokerCard
      ? "Joker"
      : `${ranks[card % 13].replace("T", "10")}${suits[suit(card)]}`;

export function shuffledDeck(decks = 1) {
  const cards = Array.from({ length: 52 * decks }, (_, index) => index % 52);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

export const rouletteWheel = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

const isZeroPocket = (number) => number === 0 || number === "00";

export const rouletteColor = (number) =>
  isZeroPocket(number) ? "green" : redNumbers.has(number) ? "red" : "black";

export function spinRoulette(allowDoubleZero = false) {
  const index = randomInt(rouletteWheel.length + Number(allowDoubleZero));
  const number = rouletteWheel[index] ?? "00";
  return { kind: "roulette", number, outcome: rouletteColor(number) };
}

const rouletteBets = {
  red: (n) => rouletteColor(n) === "red",
  black: (n) => rouletteColor(n) === "black",
  odd: (n) => n % 2 === 1,
  even: (n) => n % 2 === 0,
  low: (n) => n <= 18,
  high: (n) => n >= 19,
  "1st": (n) => n <= 12,
  "2nd": (n) => n >= 13 && n <= 24,
  "3rd": (n) => n >= 25,
};

export function roulettePayout(number, bet, stake) {
  if (typeof bet === "number" || bet === "00") return number === bet ? payoutCoins(stake, 36) : 0;
  if (isZeroPocket(number) || !rouletteBets[bet](number)) return 0;
  return payoutCoins(stake, /^[123]/.test(bet) ? 3 : 2);
}

export const rouletteWagers = ({ wagers, bet, stake }) => wagers ?? [{ bet, stake }];

const baccaratPoint = (card) => (rank(card) === 14 ? 1 : Math.min(rank(card), 10) % 10);
export const baccaratTotal = (hand) =>
  hand.reduce((sum, card) => sum + baccaratPoint(card), 0) % 10;

export function baccaratRound(deck) {
  const player = [deck.pop()];
  const banker = [deck.pop()];
  player.push(deck.pop());
  banker.push(deck.pop());
  if (baccaratTotal(player) < 8 && baccaratTotal(banker) < 8) {
    if (baccaratTotal(player) <= 5) player.push(deck.pop());
    const third = player.length === 3 ? baccaratPoint(player[2]) : null;
    const total = baccaratTotal(banker);
    const draws =
      third === null
        ? total <= 5
        : total <= 2 ||
          (total === 3 && third !== 8) ||
          (total === 4 && third >= 2 && third <= 7) ||
          (total === 5 && third >= 4 && third <= 7) ||
          (total === 6 && (third === 6 || third === 7));
    if (draws) banker.push(deck.pop());
  }
  const difference = baccaratTotal(player) - baccaratTotal(banker);
  return {
    player,
    dealer: banker,
    outcome: difference === 0 ? "tie" : difference > 0 ? "player" : "banker",
  };
}

const slotTripleMultipliers = [10, 13, 16, 19, 22, 30];
export const slotJackpotPairMultiplier = 2;
export const coinEmotes = ["kekw", "cmonbrug", "weirdchamp", "kreygasm"];
export const coinStyles = ["classic", "modern", "letter", "emotes", "emotes2"];

const slotStyleSymbols = {
  classic: [["wave"], ["shell"], ["compass"], ["anchor"], ["lighthouse"], ["treasure"]],
  emotes: [
    ["kekwbrug"],
    ["kekwfacepalm"],
    ["weirdchamp"],
    ["kappa"],
    ["cmonbrug"],
    ["hyperkreygasm"],
  ],
  players: [
    ["thuban", "lesha"],
    ["wolfram", "arjan"],
    ["seaside"],
    ["opabinia"],
    ["natso"],
    ["noz"],
  ],
};
export const slotMultipliers = Object.fromEntries(
  Object.entries(slotStyleSymbols).map(([style, tiers]) => [
    style,
    Object.fromEntries(
      tiers.flatMap((symbols, tier) =>
        symbols.map((symbol) => [symbol, slotTripleMultipliers[tier]]),
      ),
    ),
  ]),
);
export const isSlotStyle = (style) => Object.hasOwn(slotStyleSymbols, style);

export function slotPayout([first, second, third], stake) {
  if (first === second && second === third) return payoutCoins(stake, slotTripleMultipliers[first]);
  const pair = first === second || first === third ? first : second === third ? second : null;
  if (pair === null) return 0;
  return payoutCoins(stake, pair === slotTripleMultipliers.length - 1 ? slotJackpotPairMultiplier : 1);
}

export function coinFlipPayout(outcome, bet, stake) {
  return bet === outcome ? payoutCoins(stake, 49, 25) : 0;
}

const baccaratBetLabels = {
  player: "Player",
  banker: "Banker",
  tie: "Tie",
  playerpair: "Player Pair",
  bankerpair: "Banker Pair",
  eitherpair: "Either Pair",
  perfectpair: "Perfect Pair",
};
const baccaratAliases = { pp: "playerpair", bp: "bankerpair", ep: "eitherpair" };
const perfectPairBothProfit = 200;

export const baccaratBetLabel = (bet) => baccaratBetLabels[bet];
export const isBaccaratBet = (bet) => Object.hasOwn(baccaratBetLabels, bet);
export function normalizeBaccaratBet(value) {
  const compact = value.toLowerCase().replace(/[\s-]+/g, "");
  return Object.hasOwn(baccaratAliases, compact) ? baccaratAliases[compact] : compact;
}

export const baccaratWagerFits = (bet, stake, funds) =>
  bet !== "perfectpair" || payoutCoins(stake, perfectPairBothProfit) <= addCoins(maxSharedCoins, -funds);

export function baccaratPayout({ outcome, player, dealer }, bet, stake) {
  switch (bet) {
    case "player":
      return outcome === "player" ? payoutCoins(stake, 2) : outcome === "tie" ? stake : 0;
    case "banker": {
      if (outcome !== "banker") return outcome === "tie" ? stake : 0;
      return payoutCoins(stake, 39, 20);
    }
    case "tie":
      return outcome === "tie" ? payoutCoins(stake, 9) : 0;
    case "playerpair":
      return rank(player[0]) === rank(player[1]) ? payoutCoins(stake, 12) : 0;
    case "bankerpair":
      return rank(dealer[0]) === rank(dealer[1]) ? payoutCoins(stake, 12) : 0;
    case "eitherpair":
      return rank(player[0]) === rank(player[1]) || rank(dealer[0]) === rank(dealer[1])
        ? payoutCoins(stake, 6)
        : 0;
    case "perfectpair": {
      const pairs = Number(player[0] === player[1]) + Number(dealer[0] === dealer[1]);
      return pairs === 2 ? payoutCoins(stake, perfectPairBothProfit + 1) : pairs === 1 ? payoutCoins(stake, 26) : 0;
    }
    default:
      throw new RangeError("Invalid baccarat bet.");
  }
}

export function betDrawResult(card, stake, bet) {
  if (card === jokerCard) return { player: [card], outcome: "2× payout", payout: payoutCoins(stake, 2) };
  const value = rank(card) === 14 ? 1 : rank(card);
  const color = [1, 2].includes(suit(card)) ? "red" : "black";
  const range = value > 7 ? "high" : "low";
  const deathCard = value === 7;
  const won = !deathCard && bet.every((guess) => guess === color || guess === range);
  const payout = won ? payoutCoins(stake, 83, bet.length === 2 ? 20 : 40) : 0;
  return {
    player: [card],
    outcome: deathCard ? "Death card" : `${color} · ${range}`,
    payout,
  };
}

export function singleRound(kind, stake, bet, slotStyle = "classic") {
  switch (kind) {
    case "slots": {
      const tiers = Array.from({ length: 3 }, () => randomInt(slotTripleMultipliers.length));
      const payout = slotPayout(tiers, stake);
      // Resolve the artwork after drawing the outcome. A tier shows the same symbol on every reel.
      const symbols = slotStyleSymbols[slotStyle].map((options) =>
        options.length === 1 ? options[0] : options[randomInt(options.length)],
      );
      const reels = tiers.map((tier) => symbols[tier]);
      const outcome = tiers.every((tier) => tier === tiers[0])
        ? "Three of a kind"
        : payout > stake
          ? "Jackpot pair"
          : payout === stake
            ? "Pair · stake returned"
            : "No match";
      return { kind, reels, outcome, payout, style: slotStyle };
    }
    case "betflip": {
      const outcome = randomCoinSide();
      return { kind, outcome, payout: coinFlipPayout(outcome, bet, stake) };
    }
    case "betdraw":
      return { kind, ...betDrawResult(randomInt(jokerCard + 1), stake, bet) };
    case "roulette": {
      const result = spinRoulette();
      return {
        ...result,
        payout: roulettePayout(result.number, bet, stake),
      };
    }
    case "baccarat": {
      const result = baccaratRound(shuffledDeck(8));
      return { kind, ...result, payout: baccaratPayout(result, bet, stake), bet };
    }
    default:
      throw new RangeError("Unknown wager type.");
  }
}

export function blackjackTotal(hand) {
  let total = 0;
  let aces = 0;
  for (const card of hand) {
    const value = rank(card);
    if (value === 14) aces++;
    total += value === 14 ? 1 : Math.min(value, 10);
  }
  return aces > 0 && total <= 11 ? total + 10 : total;
}

export const pokerNames = [
  "High card",
  "Pair",
  "Two pair",
  "Three of a kind",
  "Straight",
  "Flush",
  "Full house",
  "Four of a kind",
  "Straight flush",
];

export function pokerRank(hand) {
  const values = hand.map(rank).sort((a, b) => b - a);
  const groups = [...new Set(values)]
    .map((value) => [values.filter((card) => card === value).length, value])
    .sort(([ac, av], [bc, bv]) => bc - ac || bv - av);
  const flush = hand.every((card) => suit(card) === suit(hand[0]));
  const straight =
    groups.length === 5 &&
    (values[0] - values[4] === 4 ? values[0] : values.join() === "14,5,4,3,2" ? 5 : 0);
  if (straight && flush) return [8, straight];
  if (groups[0][0] === 4) return [7, ...groups.flatMap(([, value]) => value)];
  if (groups[0][0] === 3 && groups[1][0] === 2) return [6, ...groups.flatMap(([, value]) => value)];
  if (flush) return [5, ...values];
  if (straight) return [4, straight];
  const pattern = groups.map(([count]) => count).join("");
  const category = { 311: 3, 221: 2, 2111: 1 }[pattern] ?? 0;
  return [category, ...groups.flatMap(([, value]) => value)];
}

export const compareRanks = (left, right) => {
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
};

export function dealHand(kind, stake) {
  const deck = shuffledDeck();
  const count = kind === "blackjack" ? 2 : 5;
  const player = deck.splice(-count);
  const dealer = deck.splice(-count);
  return { kind, stake, deck, player, dealer };
}

export function blackjackEnd(hand, action) {
  const { player, dealer, stake, deck } = hand;
  if (action === "deal") {
    const natural = blackjackTotal(player) === 21;
    const dealerNatural = blackjackTotal(dealer) === 21;
    if (natural || dealerNatural)
      return {
        outcome: natural && dealerNatural ? "Push" : natural ? "Blackjack" : "Dealer blackjack",
        payout: natural && dealerNatural ? stake : natural ? payoutCoins(stake, 5, 2) : 0,
      };
    return null;
  }
  if (action === "hit" || action === "double") player.push(deck.pop());
  const total = blackjackTotal(player);
  if (total > 21) return { outcome: "Bust", payout: 0 };
  if (action === "hit" && total < 21) return null;
  while (blackjackTotal(dealer) < 17) dealer.push(deck.pop());
  return blackjackPayout(player, dealer, stake);
}

export const blackjackNatural = (cards) => cards.length === 2 && blackjackTotal(cards) === 21;
export const canSplitBlackjack = (cards) => cards.length === 2 && rank(cards[0]) === rank(cards[1]);

export const ALL_IN_CONFIRMATION_THRESHOLD = 1_000;

export function blackjackStake(hands) {
  return hands.reduce((total, hand) => addCoins(total, hand.stake), 0);
}

export function blackjackPlayerStake(seats, user) {
  return seats.reduce(
    (total, seat) => seat.user === user ? addCoins(total, blackjackStake(seat.hands)) : total,
    0,
  );
}

export function blackjackMoves(cards, stake, available, allowSplit, totalStake = stake) {
  const moves = ["hit", "stand"];
  if (cards.length !== 2 || available < stake || addCoins(totalStake, stake) > maxWagerCoins)
    return moves;
  moves.push("double");
  if (allowSplit && canSplitBlackjack(cards)) moves.push("split");
  return moves;
}

export function splitBlackjackCards(cards, deck, stake) {
  const aces = rank(cards[0]) === 14;
  return cards.map((card) => {
    const dealt = [card, deck.pop()];
    return { cards: dealt, stake, split: true, done: aces || blackjackTotal(dealt) === 21 };
  });
}

export function blackjackPayout(player, dealer, stake, naturalAllowed = true) {
  const total = blackjackTotal(player);
  const dealerTotal = blackjackTotal(dealer);
  if (total > 21) return { outcome: "Bust", payout: 0 };
  const natural = naturalAllowed && blackjackNatural(player);
  if (blackjackNatural(dealer)) {
    return natural
      ? { outcome: "Push", payout: stake }
      : { outcome: "Dealer blackjack", payout: 0 };
  }
  if (natural) return { outcome: "Blackjack", payout: payoutCoins(stake, 5, 2) };
  if (dealerTotal === total) return { outcome: "Push", payout: stake };
  if (dealerTotal > 21 || total > dealerTotal) return { outcome: "You win", payout: payoutCoins(stake, 2) };
  return { outcome: "Dealer wins", payout: 0 };
}

export function pokerEnd(hand, hold) {
  hand.player = hand.player.map((card, index) =>
    hold.includes(index + 1) ? card : hand.deck.pop(),
  );
  if (pokerRank(hand.dealer)[0] < 4) {
    const ranks = hand.dealer.map(rank);
    const pairs = ranks.filter((value, index) => ranks.indexOf(value) !== index);
    const keep = pairs.length ? pairs : [...ranks].sort((a, b) => b - a).slice(0, 2);
    hand.dealer = hand.dealer.map((card) => (keep.includes(rank(card)) ? card : hand.deck.pop()));
  }
  const player = pokerRank(hand.player);
  const dealer = pokerRank(hand.dealer);
  const difference = compareRanks(player, dealer);
  return {
    outcome: difference > 0 ? "You win" : difference < 0 ? "Dealer wins" : "Push",
    playerLabel: pokerNames[player[0]],
    dealerLabel: pokerNames[dealer[0]],
    payout: difference > 0 ? payoutCoins(hand.stake, 2) : difference < 0 ? 0 : hand.stake,
  };
}
