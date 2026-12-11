export default {
  id: "quests",
  title: "Quests",
  description: "Global chess challenges and rewards",
  commands: {
    quests: {
      summary: "See global chess quests, rewards, and remaining spots.",
      usage: [".quests"],
      aliases: ["quest"],
      dm: true,
      preserveCase: true,
    },
    claim: {
      summary: "Submit Lichess game links or IDs for a quest.",
      usage: [".claim <quest> <game-1-id> [game-2-id]", ".claim rapid TJxUmbWK 4OtIh2oh"],
      dm: true,
      preserveCase: true,
    },
  },
};
