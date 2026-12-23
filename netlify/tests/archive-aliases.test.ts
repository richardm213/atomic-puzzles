import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock("../archive/client", () => ({
  getArchiveClient: () => ({ execute: mocks.execute }),
}));

import { resolveCanonicalArchiveUsername } from "../archive/aliases";

describe("canonical archive usernames", () => {
  beforeEach(() => {
    mocks.execute.mockReset();
  });

  it("resolves a counted Lichess alias to its main user", async () => {
    mocks.execute.mockResolvedValue({
      rows: [{ username: "gannet", count_games: "y" }],
    });

    await expect(resolveCanonicalArchiveUsername(" Xeransis ")).resolves.toBe("gannet");
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.objectContaining({ args: ["Xeransis", "xeransis", "Xeransis"] }),
    );
  });

  it("uses the main player for an uncounted Lichess account in game metadata", async () => {
    mocks.execute.mockResolvedValue({ rows: [{ username: "main_player", count_games: "n" }] });
    await expect(resolveCanonicalArchiveUsername("Separate_Account", true)).resolves.toBe(
      "main_player",
    );
    expect(mocks.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        sql: expect.stringContaining("and a.count_games not in ('c', 'p')"),
      }),
    );
  });

  it.each(["n", "c", "p"])("keeps a %s account separate", async (countGames) => {
    mocks.execute.mockResolvedValue({
      rows: [{ username: "main_player", count_games: countGames }],
    });

    await expect(resolveCanonicalArchiveUsername("Separate_Account")).resolves.toBe(
      "separate_account",
    );
  });
});
