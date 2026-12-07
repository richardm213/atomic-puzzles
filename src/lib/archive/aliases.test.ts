import { describe, expect, it } from "vitest";

import { buildAliasIdentityRowsFromArchiveRows, getAliasIdentityUsernames } from "./aliases";

describe("buildAliasIdentityRowsFromArchiveRows", () => {
  it("groups archive alias rows by canonical user", () => {
    const rows = buildAliasIdentityRowsFromArchiveRows([
      {
        alias: "Grevozin",
        username: "wolfram_ep",
        banned: false,
        count_games: "c",
        openings: "{variety}",
      },
      {
        alias: "wolfram_ep",
        username: "wolfram_ep",
        banned: false,
        count_games: "o",
        account_status: "dead",
        chesscom_account_status: "open",
        openings: '{"nh3 d4","Nf3 E4"}',
      },
      {
        alias: "drunk_ep",
        username: "wolfram_ep",
        banned: false,
        count_games: "n",
        openings: "{}",
      },
      {
        alias: "banned_ep",
        username: "wolfram_ep",
        banned: true,
        count_games: "y",
        openings: "{ignored}",
      },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      username: "wolfram_ep",
      aliases: ["grevozin", "drunk_ep"],
      openings: ["variety", "nh3 d4", "nf3 e4"],
      banned: false,
      bot: false,
    });
    expect(rows[0]?.accounts).toEqual([
      {
        alias: "grevozin",
        displayAlias: "grevozin",
        source: "chesscom",
        isCounted: true,
        banned: false,
        bot: false,
      },
      {
        alias: "wolfram_ep",
        displayAlias: "wolfram_ep",
        source: "lichess",
        isCounted: true,
        banned: false,
        bot: false,
        closed: true,
      },
      {
        alias: "wolfram_ep",
        displayAlias: "wolfram_ep",
        source: "chesscom",
        isCounted: true,
        banned: false,
        bot: false,
      },
      {
        alias: "drunk_ep",
        displayAlias: "drunk_ep",
        source: "lichess",
        isCounted: false,
        banned: false,
        bot: false,
      },
      {
        alias: "banned_ep",
        displayAlias: "banned_ep",
        source: "lichess",
        isCounted: true,
        banned: true,
        bot: false,
      },
    ]);
  });

  it("marks an identity banned when the canonical account is banned", () => {
    const rows = buildAliasIdentityRowsFromArchiveRows([
      {
        alias: "densef0g",
        username: "densef0g",
        banned: true,
        count_games: "n",
        openings: "{}",
      },
      {
        alias: "dense_alt",
        username: "densef0g",
        banned: false,
        count_games: "y",
        openings: "{}",
      },
    ]);

    expect(rows[0]?.banned).toBe(true);
    expect(rows[0]?.aliases).toEqual(["dense_alt"]);
    expect(rows[0]?.accounts.find((account) => account.alias === "densef0g")?.banned).toBe(true);
  });

  it("marks a bot identity separately from a banned identity", () => {
    const rows = buildAliasIdentityRowsFromArchiveRows([
      {
        alias: "variantsbot",
        username: "variantsbot",
        banned: false,
        bot: 1,
        count_games: "y",
        openings: "{}",
      },
    ]);

    expect(rows[0]).toMatchObject({
      username: "variantsbot",
      banned: false,
      bot: true,
    });
    expect(rows[0]?.accounts[0]).toMatchObject({ banned: false, bot: true });
  });

  it("lowercases PyChess display names while preserving case-sensitive account identifiers", () => {
    const rows = buildAliasIdentityRowsFromArchiveRows([
      {
        alias: "ExactCase960",
        username: "atomic_player",
        banned: false,
        count_games: "p",
        openings: "{}",
      },
    ]);

    expect(rows[0]?.aliases).toEqual(["ExactCase960"]);
    expect(rows[0]?.accounts).toEqual([
      expect.objectContaining({
        alias: "ExactCase960",
        displayAlias: "exactcase960",
        source: "pychess",
      }),
    ]);
  });
});

describe("getAliasIdentityUsernames", () => {
  it("includes the main username and every linked profile alias once", () => {
    expect(
      getAliasIdentityUsernames("Main_Player", {
        username: "main_player",
        aliases: ["lichess_alt"],
        openings: [],
        banned: false,
        bot: false,
        accounts: [
          {
            alias: "lichess_alt",
            displayAlias: "Lichess_Alt",
            source: "lichess",
            isCounted: true,
            banned: false,
            bot: false,
          },
          {
            alias: "chesscom-alt",
            displayAlias: "ChessCom-Alt",
            source: "chesscom",
            isCounted: true,
            banned: false,
            bot: false,
          },
          {
            alias: "ExactCase960",
            displayAlias: "exactcase960",
            source: "pychess",
            isCounted: true,
            banned: false,
            bot: false,
          },
        ],
      }),
    ).toEqual(["main_player", "lichess_alt", "chesscom-alt", "ExactCase960"]);
  });
});
