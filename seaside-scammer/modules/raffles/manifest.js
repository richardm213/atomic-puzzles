export default {
  id: "raffles",
  title: "Raffles",
  description: "Coin giveaways and winner-takes-all raffles",
  commands: {
    raffle: {
      summary: "Fund a raffle and choose how long it runs.",
      usage: [".raffle <amount> <time>", ".raffle 100 5m"],
      aliases: ["rf"],
    },
    rafflecur: {
      summary: "Start or join a 30-second currency raffle. The winner takes the pot.",
      usage: [".rafflecur [mixed] [amount]", ".rafflecur mixed 100"],
      aliases: ["rc"],
      details: [
        "Use `.rafflecur` to check the pot. Fixed raffles require the same stake from each entrant. Mixed raffles allow different stakes and weight the draw by each entrant’s share of the pot.",
      ],
    },
  },
};
