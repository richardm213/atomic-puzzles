import { expect, it, vi } from "vitest";

import { searchUsernameSuggestions } from "./usernameSearch";

const lookupRegisteredAccounts = vi.hoisted(() => vi.fn().mockResolvedValue({ data: [] }));

vi.mock("../archive/client", () => ({
  appendArchiveParam: (params: URLSearchParams, key: string, value: string) =>
    params.set(key, value),
  fetchArchiveJson: async (params: URLSearchParams) => {
    const query = params.get("query");
    if (params.get("resource") === "usernames") {
      if (query === "needlealt") return [{ username: "needlealt" }, { username: "needlealtfan" }];
      return [{ username: query === "needleal" ? "needlealt" : "needle960" }];
    }
    return [
      { username: "needleplayer", alias: "Needle960", count_games: "p" },
      { username: "needleplayer", alias: "NeedleShared", count_games: "p" },
      { username: "needleplayer", alias: "needleshared", count_games: "y" },
      { username: "needleplayer", alias: "needleside", count_games: "y" },
      { username: "needleplayer", alias: "needlealt", count_games: "y", banned: true },
      ...(query === "needlealt"
        ? [
            { username: "needleplayer", alias: "needlealt2", count_games: "y" },
            { username: "needleplayer", alias: "needlet", count_games: "y" },
            { username: "needleplayer", alias: "aaa", count_games: "y" },
          ]
        : []),
    ];
  },
}));

vi.mock("../supabase/client", () => ({
  getSupabaseClient: () => ({
    from: () => ({
      select: () => ({
        ilike: () => ({
          limit: async () => ({ data: [{ username: "needle960" }, { username: "needlefan" }] }),
        }),
        in: lookupRegisteredAccounts,
        order: () => ({ limit: async () => ({ data: [] }) }),
      }),
    }),
  }),
}));

it("excludes PyChess-only aliases even when the username sources also return them", async () => {
  const results = await searchUsernameSuggestions("needle", undefined, {
    excludePyChessAliases: true,
  });

  expect(results.map(({ matchedName }) => matchedName).sort()).toEqual([
    "needlefan",
    "needleplayer",
    "needleshared",
    "needleside",
  ]);
});

it("finds banned alternate accounts through their archive identity when enabled", async () => {
  const results = await searchUsernameSuggestions("needleal", undefined, {
    excludePyChessAliases: true,
    includeBannedAliases: true,
  });

  expect(results).toEqual([
    expect.objectContaining({
      username: "needleplayer",
      matchedName: "needlealt",
      matchType: "alias",
      banned: true,
      accountUsername: null,
    }),
  ]);
});

it("groups related aliases under their closest match without using separate result slots", async () => {
  const results = await searchUsernameSuggestions("needlealt", 2, {
    excludePyChessAliases: true,
    includeBannedAliases: true,
    includeRelatedAliases: true,
  });

  expect(results.map(({ matchedName }) => matchedName)).toEqual(["needlealt", "needlealtfan"]);
  expect(results[0]).toMatchObject({
    username: "needleplayer",
    banned: true,
    aliases: [
      { name: "needleplayer" },
      { name: "needlealt2" },
      { name: "needlet" },
      { name: "needleside" },
      { name: "needleshared" },
      { name: "aaa" },
    ],
  });
});

it("publishes profile matches while puzzle dashboard links are still loading", async () => {
  let finishLookup: (result: { data: { username: string }[] }) => void = () => {};
  lookupRegisteredAccounts.mockReturnValueOnce(
    new Promise((resolve) => {
      finishLookup = resolve;
    }),
  );
  let publishMatches: (
    suggestions: Awaited<ReturnType<typeof searchUsernameSuggestions>>,
  ) => void = () => {};
  const firstResults = new Promise<Awaited<ReturnType<typeof searchUsernameSuggestions>>>(
    (resolve) => {
      publishMatches = resolve;
    },
  );
  const complete = searchUsernameSuggestions(
    "needle",
    2,
    { excludePyChessAliases: true, includeRelatedAliases: true },
    publishMatches,
  );

  expect((await firstResults)[0]).toMatchObject({
    matchedName: "needlefan",
    accountUsername: null,
  });
  finishLookup({ data: [{ username: "needlefan" }] });
  expect((await complete)[0]).toMatchObject({
    matchedName: "needlefan",
    accountUsername: "needlefan",
  });
});
