import { replyWithPages } from "./paged-reply.js";

const pages = [
  [
    "## Coins and rankings",
    "`.$ [@member]` or `.cur [@member]` · Coin balance · shared with the site for linked accounts",
    "`.timely` · Claim 2 coins every 2 hours",
    "`.net [@member]` or `.networth [@member]` · Total shown on the leaderboard",
    "`.give <amount> @member [note]` · Send Discord coins",
    "`.bank` or `.bk` · Unlinked accounts can use `.bank d <amount>` to deposit, `.bank w <amount>` to withdraw, and `.bank b` to check your balance",
    "`.leaderboard` or `.lb [page]` · Leaderboard by net worth",
    "`.betstats` or `.bs [game]` · Your settled bets",
    "`.markets` or `.m` · Atomic Puzzles markets",
    "`.alias <name or @member>` · Show Discord nicknames and archived alts",
    "`.gift <amount> <@member|site username> [note]` · Gift site coins (Seaside only)",
    "`.seize <amount|all> @member [reason]` · Remove available Discord coins (Seaside only)",
    "`.account` or `.acc` · Manage account links (server owner)",
    "`.stop` or `.end` · End an active game. Add its command name if games overlap.",
    "`.help` or `.h [page]` · Browse these commands",
  ],
  [
    "## Betting games",
    `Bet any whole coin amount up to your spendable balance, or use \`all\` for your entire spendable balance. Blackjack stands after 30 seconds of inactivity. Poker settles after five minutes.`,
    "`.betflip` or `.bf <amount> <heads|tails>` · Correct calls return 1.95×, rounded up",
    "`.betdraw` or `.bd <amount> <red|black|high|low> [second guess]` · Single matches pay 2.075×, combined matches pay 4.15×, and the Joker always pays 2×. Sevens lose.",
    "`.blackjack` or `.bj <amount>` · Dealer stands on 17. Use `.hit`, `.stand`, `.double`, or `.split`",
    "`.poker` or `.p <amount>` · Five-card draw. Use `.ho 1 3 5` (hold) or `.d` (draw)",
    "`.baccarat` or `.bac <amount> <player|banker|tie>` · Reveals one card at a time. Use `.bac fast` for an instant result.",
    "`.betmode` or `.bm [fast|slow]` · View or set how quickly bets reveal. Affects all games with paced reveals.",
    "`.slots` or `.slot <amount>` · A pair returns the bet",
    "`.slots style [classic|emotes|players]` · Change the reel art. All styles have the same odds and payouts.",
    "`.roulette` or `.r <amount> <0–36|00|red|black|odd|even|low|high|1st|2nd|3rd>`",
    "Roulette and card draw shortcuts · `r` red, `b` black, `h` high, `l` low",
    "`.roulette history [mine] [page]` or `.rh [mine] [page]` · Latest 10 spins · `.roulette winnings` · Your roulette stats",
    "`.last` or `.l` · Replay your last result",
  ],
  [
    "## Group tables",
    "`.bjg`, `.bjgroup`, or `.blackjackgroup` opens a shared blackjack table. Use `.bj <amount>` to join within 30 seconds.",
    "On your turn use `.bj hit`, `.bj stand`, `.bj double`, or `.bj split`.",
    "`.fg <amount> <heads|tails>` · Shared coin flip",
    "`.rg <amount> <bet>` · Shared roulette spin. Add more bets with `.r <amount> <bet>` before it spins.",
    "`.bacg <amount> <player|banker|tie>` · Shared baccarat deal",
    "The host or a seated player can start early with `.bj start`, `.r start`, `.bf start`, or `.bac start`.",
    "Blackjack deals each player two cards and gives them 30 seconds to play. Baccarat reveals one card at a time.",
  ],
  [
    "## Free games and raffles",
    "`.gte` · Try `.gte blitz playername`, `.gte -y 2023`, `.gte -o nh3d4 -tc hyper`, or `.gte -t awc 2026`. Add `--time 90s` to change the timer.",
    "Use `.gte end` to reveal scores early if you started the round or are Seaside.",
    "With 3+ guesses, first place earns 1 coin per player if both ratings are within 100 Elo, or 2 per player if both are within 25 Elo. Other players earn 2 coins within 25 Elo on both ratings, or 3 within 10, capped below any first-place prize.",
    "`.gtm` · Guess the Move. Same archive filters as `.gte`.",
    "`.gtt` · Guess the Theory. Mixes both colors. Use `.gtt black` or `.gtt white` to pick a side, or `.gtt nh3d4` to practice an opening. Add an optional White-perspective eval, like `Nf3 12.3`.",
    "`.gttg` · Group Guess the Theory. 30 seconds per position, or `.gttg -t 45` for 45 seconds. A top-move guess ends the game. Otherwise it advances after the reveal.",
    "For either move quiz, type a move by itself (`Nf3`) or use `.g Nf3`.",
    "`.gc` · Continue Guess the Move or Guess the Theory. End with `.gtm end` or `.gtt end`. The `stop` spelling also works for all quizzes.",
    "`.guess <white Elo> <black Elo> [White player] [Black player]` · Submit with `.g 2k 19 - maxwell` or `.gte 2k 19 - maxwell`.",
    "`.fish [harbor|reef|offshore]` or `.fi` · Free coastal fishing, one cast every 45 seconds. Use `.fi odds` for weights and probabilities.",
    "`.flip` or `.f [count]` · Flip up to 20 coins for free",
    "`.draw` or `.d` · Draw a card from the server deck, or replace all cards in your open poker hand",
    "`.shuffle` or `.sh` · Restore and shuffle the full server deck",
    "`.raffle` or `.rf <amount> <time>` · Fund a raffle, e.g. `.raffle 100 5m`",
    "`.rafflejoin` or `.rj` · Enter the raffle for free",
    "`.rafflecur` or `.rc` · Check the prize and end time",
  ],
];

export function showHelp(message, args, reply) {
  const page = Number(args[0] ?? 1);
  if (args.length > 1 || !Number.isInteger(page) || page < 1 || page > pages.length) {
    return reply(message, "Use `.help [page]` with a page from 1 to " + pages.length + ".");
  }
  return replyWithPages(message, reply, {
    pageCount: pages.length,
    initialPage: page,
    render: (selected) => pages[selected - 1].join("\n"),
  });
}
