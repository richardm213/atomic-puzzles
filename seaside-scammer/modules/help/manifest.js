export default {
  id: "help",
  title: "Utility",
  description: "Help, language tools, free draws, and game controls",
  commands: {
    help: {
      summary: "Browse modules or get usage and examples for one command.",
      usage: [".help [module or command]", ".help .buy"],
      aliases: ["h"],
      dm: true,
    },
    modules: {
      summary: "List command modules.",
      usage: [".modules"],
      aliases: ["mdls"],
      dm: true,
    },
    commands: {
      summary: "List commands in a module.",
      usage: [".commands <module>", ".commands fishing"],
      aliases: ["cmds"],
      dm: true,
    },
    ud: {
      summary: "Look up a term on Urban Dictionary and page through definitions.",
      usage: [".ud <term>", ".ud touch grass"],
      dm: true,
      preserveCase: true,
    },
    trans: {
      summary: "Translate text using source and target language codes.",
      usage: [".trans <from> <to> <text>", ".trans en es Where is the station?"],
      aliases: ["translate"],
      dm: true,
      preserveCase: true,
      details: ["MyMemory translations accept up to 500 bytes of text."],
    },
    join: {
      summary: "Enter the current lobby, accept a duel, or join a raffle.",
      usage: [".join [game] [amount] [bet]", ".join 10 red"],
      details: ["Use `.join` for a listed stake. Group roulette, baccarat, and coin flip need an amount and a bet. Mixed raffles need an amount."],
    },
    start: {
      summary: "Start the current group game early when enough players have joined.",
      usage: [".start [game]"],
    },
    stop: {
      summary: "End the current game you’re allowed to stop.",
      usage: [".stop [game]"],
      aliases: ["end"],
      dm: true,
    },
    flip: {
      summary: "Flip up to 20 coins for free.",
      usage: [".flip [count]", ".flip 10"],
      aliases: ["f"],
      dm: true,
      details: [
        "Use `.bf style` to preview your coin or `.bf style <classic|modern|letter|emotes|emotes2>` to switch.",
        "Change one face with `.flip set <heads|tails> <kekw|cmonbrug|weirdchamp|kreygasm>`. Use `default` to restore that face from the current style.",
        "Emotes: KEKW heads, CmonBrug tails. Emotes2: WeirdChamp heads, Kreygasm tails.",
      ],
    },
    draw: {
      summary: "Draw a free card, or replace all cards in your active solo poker hand.",
      usage: [".draw"],
      aliases: ["d"],
      dm: true,
    },
    shuffle: {
      summary: "Reset the free deck for your server or DM.",
      usage: [".shuffle"],
      aliases: ["sh"],
      dm: true,
    },
  },
};
