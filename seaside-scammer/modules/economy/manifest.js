export const isBankBalanceRequest = (args) =>
  args.length === 0 || (args.length === 1 && ["b", "balance"].includes(args[0]));

export default {
  id: "economy",
  title: "Economy",
  description: "Balances, account links, the shop, and site markets",
  commands: {
    $: {
      summary: "Coin balance.",
      usage: [".$"],
      aliases: ["cur"],
      dm: true,
    },
    curtrs: {
      summary: "See the latest transactions on your linked coin balance.",
      usage: [".curtrs"],
      dm: true,
    },
    timely: {
      summary: "Claim 2 coins every two hours.",
      usage: [".timely"],
      dm: true,
    },
    daily: {
      summary: "Claim the site’s daily bonus once across Discord and the site.",
      usage: [".daily"],
      dm: true,
    },
    bank: {
      summary: "Check the bank balance or transfer between wallet and bank on an unlinked account.",
      usage: [".bank d <amount> · .bank w <amount> · .bank b", ".bank d 50"],
      aliases: ["bk"],
      dm: isBankBalanceRequest,
    },
    give: {
      summary: "Send coins to another server member.",
      usage: [".give <amount> @member [note]", ".give 25 @member Thanks!"],
      preserveCase: true,
    },
    award: {
      summary: "Award new coins to a server member. Moderators only.",
      usage: [".award <amount> @member", ".award 25 @member"],
    },
    leaderboard: {
      summary: "Rank players by net worth.",
      usage: [".lb [page]", ".lb 2"],
      aliases: ["lb"],
      dm: true,
    },
    plb: {
      summary: "Rank bettors by realized profit or loss on Atomic Puzzles prediction markets.",
      usage: [".plb [page]", ".plb 2"],
      dm: true,
    },
    shop: {
      summary: "Browse the Atomic Puzzles shop.",
      usage: [".shop [themes|discord|lichess|openings]", ".shop"],
      dm: true,
    },
    buy: {
      summary: "Confirm a site shop purchase in a server channel.",
      usage: [".buy <number>", ".buy 3"],
    },
    bets: {
      summary: "See your open Atomic Puzzles bets and potential payouts.",
      usage: [".bets"],
      dm: true,
    },
    markets: {
      summary: "Open the Atomic Puzzles markets.",
      usage: [".markets"],
      aliases: ["m"],
      dm: true,
    },
    alias: {
      summary: "Look up archived aliases and Discord nicknames.",
      usage: [".alias <name or @member>", ".alias max"],
      dm: true,
    },
    account: {
      summary: "Link, unlink, or look up a member’s site account. Server owner only.",
      usage: [
        ".account <link|unlink|suggest> @member [username]",
        ".account link @member username",
      ],
      aliases: ["acc"],
    },
  },
};
