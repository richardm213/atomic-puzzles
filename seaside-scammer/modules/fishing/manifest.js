export default {
  id: "fishing",
  title: "Fishing",
  description: "Catches, conditions, and the fishing log",
  commands: {
    fish: {
      summary:
        "Catch fish, salvage, and rare treasure. Each new fishing level pays its level in coins.",
      usage: [".fish [spot|level|odds|catalog]", ".fi spot"],
      aliases: ["fi"],
      details: [
        "You can cast up to 1,000 times per day. The limit resets at midnight UTC.",
        "After 30 minutes, your next cast requires a short verification check.",
      ],
      dm: true,
    },
    fishspot: {
      summary:
        "Check the spot, weather, time, and forecast. Manage Channels is needed to change the spot.",
      usage: [".fishspot [ocean|lake|river|swamp|reef|auto]", ".fisp"],
      aliases: ["fisp"],
      dm: true,
    },
    fishlevel: {
      summary: "Show your fishing level and XP bar.",
      usage: [".filvl", ".fishlevel"],
      aliases: ["filvl"],
      dm: true,
    },
    fishlist: {
      summary: "Browse your illustrated fishing log.",
      usage: [".fishlist [page]", ".fili"],
      aliases: ["fili"],
      dm: true,
    },
    fipreview: {
      summary: "Preview a catch and its coin reward using its full name.",
      usage: [".fipreview <exact catch name>"],
      aliases: ["fip"],
      dm: true,
    },
    fishlb: {
      summary: "Rank anglers by unique catches and total catches.",
      usage: [".fishlb [page]", ".filb"],
      aliases: ["filb"],
      dm: true,
    },
  },
};
