export default {
  id: "gambling",
  title: "Gambling",
  description: "Wagers, group tables, and betting history",
  commands: {
    blackjack: {
      summary: "Play blackjack. The dealer draws one card at a time and stands on 17. Your turn lasts 30 seconds.",
      usage: [".bj <amount>", ".bj 10"],
      aliases: ["bj"],
    },
    blackjackgroup: {
      summary: "Open a blackjack lobby. Each `.bj <amount>` during the lobby buys a separate seat.",
      usage: [".bjg [amount] or .bjg <hit|stand|double|split>", ".bjg 10"],
      aliases: ["bjg", "bjgroup"],
    },
    hit: {
      summary: "Take another blackjack card.",
      usage: [".hit"],
      aliases: ["hi"],
    },
    stand: {
      summary: "Finish your turn without taking another blackjack card.",
      usage: [".stand"],
      aliases: ["st"],
    },
    double: {
      summary: "Double your blackjack bet and take one card.",
      usage: [".double"],
      aliases: ["db"],
    },
    split: {
      summary: "Split a matching pair into two blackjack hands.",
      usage: [".split"],
      aliases: ["sp"],
    },
    poker: {
      summary:
        "Open Hold’em, or use `.poker solo <amount>` to play five-card draw.",
      usage: [".poker <ante> [bet cap]", ".p 10"],
      aliases: ["p"],
    },
    pokerduel: {
      summary: "Invite a player to a heads-up duel. Use `.pd again` for a rematch.",
      usage: [".pd @member <ante> [bet cap] or .pd again", ".pd @member 5 25"],
      aliases: ["pd"],
    },
    hold: {
      summary: "Keep the specified cards in solo five-card draw.",
      usage: [".hold <positions to keep>", ".hold 1 3 5"],
      aliases: ["ho"],
    },
    baccarat: {
      summary: "Bet on the player, banker, tie, or a pair. Use `.bac fast` for instant results.",
      usage: [".bac <amount> <bet>", ".bac 10 player pair"],
      aliases: ["bac"],
    },
    baccaratgroup: {
      summary: "Open or join a 20-second group baccarat lobby.",
      usage: [".bacg [amount] [bet]", ".bacg 10 banker pair"],
      aliases: ["bacg"],
    },
    roulette: {
      summary:
        "Bet on a roulette pocket, color, range, number parity, or dozen. See past spins with `.r history`.",
      usage: [".roulette <amount> <number or bet>", ".r 10 red"],
      aliases: ["r"],
      dm: (args) => args[0] === "history",
    },
    roulettegroup: {
      summary: "Open or join a 20-second single-zero roulette lobby. Regular `.r` bets join it too.",
      usage: [".rg [amount] [number or bet]", ".rg 10 0"],
      aliases: ["rg"],
    },
    betmode: {
      summary: "Choose fast or slow reveals for games that support pacing.",
      usage: [".bm [fast|slow]", ".bm fast"],
      aliases: ["bm"],
    },
    slots: {
      summary:
        "Play slots or use `.slots style classic|emotes|players` to choose reel art. Styles share payouts.",
      usage: [".slots <amount>", ".slots 10"],
      aliases: ["slot"],
    },
    betflip: {
      summary: "Bet on heads or tails. Winning calls pay 1.96× before rounding.",
      usage: [".betflip <amount> <heads|tails>", ".bf 10 heads"],
      aliases: ["bf"],
      dm: (args) => args[0] === "style",
      details: [
        "A win pays 1.96×, rounded up to a whole coin. The theoretical return before rounding is 98%.",
        "Change the coin art with `.bf style <classic|modern|letter|emotes|emotes2>`.",
      ],
    },
    flipgroup: {
      summary: "Open or join a shared coin flip.",
      usage: [".fg [amount] [heads|tails]", ".bfg 10 heads"],
      aliases: ["fg", "bfg", "betflipgroup"],
    },
    betdraw: {
      summary: "Bet on a card’s color or range. Sevens lose and a Joker pays 2×.",
      usage: [".betdraw <amount> <red|black|high|low> [second guess]", ".bd 10 red high"],
      aliases: ["bd"],
      details: ["A single match pays 2.075×. Matching both guesses pays 4.15×."],
    },
    duel: {
      summary: "Decline an equal-stake coin duel. Use `.join` to accept.",
      usage: [".duel decline"],
      details: [
        "Start with `.bf duel [@member] 10 heads`, `.r duel [@member] 10 red`, `.bac duel [@member] 10 player`, or `.bd duel [@member] 10 high`.",
      ],
    },
    betstats: {
      summary: "See settled wagers and ROI for everyone, yourself, or a member.",
      usage: [".betstats [me|@member] [game]", ".betstats me roulette"],
      aliases: ["bs", "betstates"],
      dm: (args) => args[0] === "me",
    },
    glb: {
      summary: "Rank players by net profit or loss from settled Discord casino games.",
      usage: [".glb [page]", ".glb 2"],
    },
    last: {
      summary: "Show your last game result.",
      usage: [".last"],
      aliases: ["l"],
    },
  },
};
