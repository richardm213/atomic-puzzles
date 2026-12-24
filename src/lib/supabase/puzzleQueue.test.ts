import { afterEach, describe, expect, it, vi } from "vitest";

import {
  approveQueuedPuzzle,
  rejectQueuedPuzzle,
  submitPuzzle,
  updateQueuedPuzzle,
} from "./puzzleQueue";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("puzzle queue review client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends queue edits to the verified review endpoint", async () => {
    const puzzle = {
      id: 4,
      fen: "fen",
      solution: "1. e4",
      explanation: "idea",
    };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ puzzle }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      updateQueuedPuzzle(4, {
        fen: " fen ",
        solution: " 1. e4\n  e5\\n2. Nf3 ",
        event: " match ",
        whitePlayer: " White ",
        blackPlayer: " Black ",
        explanation: " idea ",
        author: " edited_author ",
        tags: ["fork"],
      }),
    ).resolves.toEqual(puzzle);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [, request] = fetchMock.mock.calls[0] ?? [];
    expect(JSON.parse(String(request?.body))).toEqual({
      action: "update",
      id: 4,
      fen: "fen",
      solution: "1. e4 e5 2. Nf3",
      event: "match",
      whitePlayer: "White",
      blackPlayer: "Black",
      explanation: "idea",
      opaStyle: false,
      author: "edited_author",
      tags: ["fork"],
    });
    expect(request?.credentials).toBe("same-origin");
    expect(request?.headers).not.toHaveProperty("Authorization");
  });

  it("reports the submission service status when it returns a non-JSON error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Not found", { status: 404 })),
    );

    await expect(
      submitPuzzle({
        fen: "fen",
        solution: "1. e4",
        event: "",
        explanation: "",
      }),
    ).rejects.toThrow(/HTTP 404/);
  });

  it("returns the directly published puzzle id and confirmed reward", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ destination: "published", puzzleId: 1801, coinAward: 8.2 }, 201),
      ),
    );

    await expect(
      submitPuzzle({ fen: "fen", solution: "1. e4", event: "", explanation: "" }),
    ).resolves.toEqual({ destination: "published", puzzleId: 1801, coinAward: 8.2 });
  });

  it("returns the approved puzzle id from the review endpoint", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ puzzleId: 42 })),
    );
    const fetchMock = vi.mocked(fetch);
    await expect(
      approveQueuedPuzzle(4, 42, { complexity: false, explanation: true, greatExplanation: true }),
    ).resolves.toBe(42);
    const [, request] = fetchMock.mock.calls[0] ?? [];
    expect(JSON.parse(String(request?.body))).toEqual({
      action: "approve",
      id: 4,
      puzzleId: 42,
      complexityBonus: false,
      explanationBonus: true,
      greatExplanationBonus: true,
    });
  });

  it("sends rejection to the verified review endpoint", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ rejected: true }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(rejectQueuedPuzzle(4, "Needs a complete solution", 2)).resolves.toBeUndefined();
    const [, request] = fetchMock.mock.calls[0] ?? [];
    expect(JSON.parse(String(request?.body))).toEqual({
      action: "reject",
      id: 4,
      comment: "Needs a complete solution",
      revision: 2,
    });
  });
});
