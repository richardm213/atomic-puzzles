export default {
  id: "fishing",
  title: "Fishing",
  description: "Catches, conditions, and the fishing log",
  commands: {
    fish: {
      summary:
        "Cast for fish and salvage. Options include `.fi level`, `.fi catalog`, and `.fi odds`.",
      usage: [".fish [spot|level|odds|catalog]", ".fi spot"],
      aliases: ["fi"],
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
    fishlb: {
      summary: "Rank anglers by unique catches and total catches.",
      usage: [".fishlb [page]", ".filb"],
      aliases: ["filb"],
      dm: true,
    },
  },
};
