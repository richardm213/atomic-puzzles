import { randomInt } from "../../game-random.js";
import {
  baccaratRound,
  betDrawResult,
  randomCoinSide,
  rouletteColor,
  rouletteWheel,
  shuffledDeck,
} from "./casino-rules.js";

const coinSides = [["heads", "tails"]];
const colorRanges = [["red", "black"], ["high", "low"]];

export const coinDuelGames = {
  betflip: { name: "Coin Flip", sides: coinSides },
  roulette: { name: "Roulette", sides: colorRanges },
  baccarat: { name: "Baccarat", sides: [["player", "banker"]] },
  betdraw: { name: "Bet Draw", sides: colorRanges },
};

export function oppositeDuelBet(game, choice) {
  const sides = coinDuelGames[game]?.sides.find((pair) => pair.includes(choice));
  return sides?.find((side) => side !== choice);
}

export function rollCoinDuel(game, choice) {
  if (game === "betflip") {
    const outcome = randomCoinSide();
    return { result: { outcome }, winner: outcome };
  }
  if (game === "roulette") {
    const number = rouletteWheel[randomInt(1, rouletteWheel.length)];
    const outcome = rouletteColor(number);
    const winner = ["low", "high"].includes(choice) ? (number <= 18 ? "low" : "high") : outcome;
    return { result: { number, outcome }, winner };
  }
  if (game === "baccarat") {
    const result = baccaratRound(shuffledDeck(8));
    return { result, winner: result.outcome === "tie" ? null : result.outcome };
  }
  const result = betDrawResult(randomInt(52), 1, [choice]);
  return {
    result: { player: result.player, outcome: result.outcome },
    winner: result.outcome === "Death card"
      ? null
      : result.payout > 0 ? choice : oppositeDuelBet(game, choice),
  };
}
