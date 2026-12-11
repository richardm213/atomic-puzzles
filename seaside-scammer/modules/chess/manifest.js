export default {
  id: "chess",
  title: "Chess",
  description: "Guess the Elo, Guess the Move, and Guess the Theory",
  commands: {
    gte: {
      summary:
        "Guess the ratings and players from an atomic game replay. Use `.end` to close your round.",
      usage: [
        ".gte [mode] [player] [-y year] [-o opening] [-t tournament year] [--time duration]",
        ".gte -t awc 2026",
      ],
      dm: (args) => args[0] !== "duel",
      details: [
        "Try `.gte blitz playername`, `.gte -y 2023`, or `.gte -o nh3d4 -tc hyper`. Add `--time 90s` to set the timer.",
        "With at least 3 guesses, first place earns 1 coin per player if both ratings are within 100 Elo, or 2 coins per player if both are within 25 Elo. Other players earn 2 coins within 25 Elo on both ratings or 3 within 10, capped below any first-place prize.",
        "Use `.gte duel [@member] <stake>` for an equal-stake duel. The challenger accepts with `.join`.",
      ],
    },
    gteg: {
      summary: "Open an equal-stake Guess the Elo lobby. The best guess takes the pot.",
      usage: [".gteg <stake> [replay filters]", ".gteg 10"],
      details: ["Players enter with `.join`. The host begins with `.start`."],
    },
    gtm: {
      summary: "Guess the move played in an archived game.",
      usage: [".gtm [filters|move|stop]", ".gtm nf3"],
      dm: true,
      preserveCase: true,
    },
    gtt: {
      summary: "Guess the best move. You can add a White-perspective eval, such as `.g Nf3 1.5`.",
      usage: [".gtt [filters|move|stop]", ".gtt nf3"],
      dm: true,
      preserveCase: true,
    },
    gttg: {
      summary: "Run a group theory round. A best move ends the round. Use `-t` to set the timer.",
      usage: [".gttg [filters] [-t seconds]", ".gttg -t 45"],
      dm: true,
    },
    guess: {
      summary: "Submit a rating or move guess for the current quiz.",
      usage: [".guess <white Elo> <black Elo> [White player] [Black player]", ".guess 1800 1900"],
      aliases: ["g"],
      dm: true,
      preserveCase: true,
      details: [
        "Use `.g 2k 19 - maxwell` for a rating guess, or type a move by itself in a move quiz.",
      ],
    },
    gc: {
      summary: "Continue a move or theory quiz.",
      usage: [".gc"],
      dm: true,
    },
  },
};
