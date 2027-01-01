import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: mocks.createClient,
}));

import { attachAttemptedPuzzleCommentBodies } from "../features/notifications/repository";
import { handler } from "../functions/notifications";
import { createSiteSessionCookie } from "../lib/siteSession";

describe("notifications function", () => {
  it("exposes comment bodies only when the recipient had already attempted the puzzle", () => {
    expect(
      attachAttemptedPuzzleCommentBodies(
        [
          { id: 1, comment_id: 10, notification_type: "puzzle_attempt_comment" },
          { id: 2, comment_id: 20, notification_type: "puzzle_author_comment" },
          { id: 3, comment_id: 30, notification_type: "puzzle_author_comment" },
          { id: 4, comment_id: 40, notification_type: "comment_mention" },
          { id: 5, comment_id: 50, notification_type: "puzzle_attempt_comment" },
          { id: 6, comment_id: 60, notification_type: "profile_comment" },
        ],
        [
          {
            id: 60,
            target_type: "profile",
            target_id: "alice",
            body: "Public profile comment",
            created_at: "2026-10-27T12:00:00.000Z",
          },
          {
            id: 10,
            target_type: "puzzle",
            target_id: "100",
            body: "Visible attempt comment",
            created_at: "2026-10-27T12:00:00.000Z",
          },
          {
            id: 20,
            target_type: "puzzle",
            target_id: "200",
            body: "Hidden creator comment",
            created_at: "2026-10-27T12:00:00.000Z",
          },
          {
            id: 30,
            target_type: "puzzle",
            target_id: "300",
            body: "Attempt happened too late",
            created_at: "2026-10-27T12:00:00.000Z",
          },
          {
            id: 50,
            target_type: "puzzle",
            target_id: "500",
            body: "Hidden before a newly eligible run",
            created_at: "2026-10-27T12:00:00.000Z",
          },
          {
            id: 40,
            target_type: "puzzle",
            target_id: "400",
            body: "Solution hidden during retry",
            created_at: "2026-10-27T12:00:00.000Z",
          },
        ],
        [
          {
            puzzle_id: "500",
            first_attempt_at: "2026-01-01T12:00:00Z",
            grading_available_at: "2026-03-01T12:00:00Z",
          },
          {
            puzzle_id: "400",
            first_attempt_at: "2026-10-26T12:00:00.000Z",
            grading_available_at: "2099-01-01T00:00:00Z",
          },
          {
            puzzle_id: "100",
            first_attempt_at: "2026-10-26T12:00:00.000Z",
            grading_available_at: "2099-01-01T00:00:00Z",
          },
          {
            puzzle_id: "300",
            first_attempt_at: "2026-10-27T13:00:00.000Z",
            grading_available_at: "2099-01-01T00:00:00Z",
          },
        ],
        new Set(["400"]),
      ),
    ).toEqual([
      expect.objectContaining({ id: 1, comment_body: "Visible attempt comment" }),
      expect.objectContaining({ id: 2, comment_body: null }),
      expect.objectContaining({ id: 3, comment_body: null }),
      expect.objectContaining({ id: 4, comment_body: null }),
      expect.objectContaining({ id: 5, comment_body: null }),
      expect.objectContaining({ id: 6, comment_body: "Public profile comment" }),
    ]);
  });

  beforeEach(() => {
    mocks.createClient.mockReset();
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    vi.stubEnv(
      "SITE_SESSION_SECRET",
      "test-session-secret-that-is-longer-than-thirty-two-characters",
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("requires a signed site session", async () => {
    const response = await handler({
      httpMethod: "POST",
      body: JSON.stringify({ action: "list" }),
    });
    expect(response.statusCode).toBe(401);
  });

  it("rejects malformed notification ids before reading the session", async () => {
    const response = await handler({
      httpMethod: "POST",
      body: JSON.stringify({ action: "markRead", ids: [1, "2"] }),
    });

    expect(response.statusCode).toBe(400);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("loads private data from the signed session without contacting Lichess", async () => {
    const is = vi.fn(async () => ({ count: 3, error: null }));
    const eq = vi.fn(() => ({ is }));
    const select = vi.fn(() => ({ eq }));
    mocks.createClient.mockReturnValue({ from: vi.fn(() => ({ select })) });
    const cookie = createSiteSessionCookie("NotificationViewer", {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await handler({
      httpMethod: "POST",
      headers: { cookie: cookie.split(";")[0] },
      body: JSON.stringify({ action: "count" }),
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ unreadCount: 3 });
    expect(eq).toHaveBeenCalledWith("recipient_username", "notificationviewer");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("includes older unread notifications beyond the visible list in the count", async () => {
    const rows = Array.from({ length: 100 }, (_, id) => ({
      id,
      notification_type: "coin_gift",
      read_at: "2026-10-27T12:00:00Z",
    }));
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      limit: async () => ({ data: rows, error: null }),
      is: async () => ({ count: 1, error: null }),
    };
    mocks.createClient.mockReturnValue({ from: () => query });
    const response = await handler({
      httpMethod: "POST",
      headers: { cookie: createSiteSessionCookie("NotificationViewer", {}).split(";")[0] },
      body: JSON.stringify({ action: "list" }),
    });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body).unreadCount).toBe(1);
  });

  it("restores missing approval amounts from the recipient's creation and submission tag receipts", async () => {
    const approval = { notification_type: "puzzle_approved", comment_id: null };
    const order = vi.fn(() => ({
      order: () => ({
        limit: async () => ({
          data: [
            { ...approval, puzzle_id: 42, coin_amount: null },
            { ...approval, puzzle_id: 43, coin_amount: 5.2 },
            { ...approval, puzzle_id: 44, coin_amount: null },
            { ...approval, notification_type: "coin_gift", puzzle_id: 42, coin_amount: null },
          ],
          error: null,
        }),
      }),
    }));
    const or = vi.fn(async () => ({
      data: [
        { reason: "puzzle_created", source_key: "puzzle:42", amount: 8 },
        { reason: "puzzle_tagging", metadata: { puzzleId: 42 }, amount: 0.2 },
      ],
      error: null,
    }));
    const receiptOwner = vi.fn(() => ({ or }));
    mocks.createClient.mockReturnValue({
      from: (table: string) => ({
        select: () => ({ eq: table === "coin_transactions" ? receiptOwner : () => ({ order }) }),
      }),
    });

    const response = await handler({
      httpMethod: "POST",
      headers: { cookie: createSiteSessionCookie("NotificationViewer", {}).split(";")[0] },
      body: JSON.stringify({ action: "list" }),
    });
    expect(response.statusCode).toBe(200);
    expect(receiptOwner).toHaveBeenCalledWith("username", "notificationviewer");
    expect(or).toHaveBeenCalledWith(expect.stringContaining("source_key.in.(puzzle:42,puzzle:44)"));
    expect(
      JSON.parse(response.body).notifications.map(
        (row: { coin_amount: number | null }) => row.coin_amount,
      ),
    ).toEqual([8.2, 5.2, null, null]);
  });

  it("rejects cross-site notification mutations", async () => {
    const response = await handler({
      httpMethod: "POST",
      headers: { host: "atomic.example", origin: "https://evil.example" },
      body: JSON.stringify({ action: "markRead", ids: [1] }),
    });

    expect(response.statusCode).toBe(403);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});
