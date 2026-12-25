import { z } from "zod";

import {
  type PuzzleGradingState,
  puzzleGradingStateSchema,
} from "../../../shared/domain/puzzles/puzzleGrading";
import { normalizeUsername } from "../../utils/playerNames";
import { ApiError, postApi } from "../api/postApi";
import { announceCoinChange } from "../coins/coinEvents";
import { getSupabaseClient } from "./client";
import { type PuzzleRatingEvent, puzzleRatingEventResponseSchema } from "./puzzleUserRatings";
import { fetchAllSupabaseRows, loadSupabasePage, loadSupabaseRows } from "./rows";
import type {
  AttemptedPuzzleIdRow,
  Database,
  PuzzleProgressRow,
  PuzzleProgressRpcRow,
  PuzzleProgressWithUsernameRow,
} from "./types";

export type { PuzzleProgressRow } from "./types";
export type { PuzzleProgressWithUsernameRow } from "./types";

export const fetchPuzzleRatingExclusions = (username: string) =>
  fetchAllSupabaseRows("puzzle_rating_exclusions", () =>
    getSupabaseClient()
      .rpc("get_puzzle_rating_exclusions_v2", { p_username: normalizeUsername(username) })
      .order("puzzle_id"),
  );

export const fetchPuzzleGradingState = (puzzleId: string) =>
  postApi(
    "/api/puzzles/progress",
    { action: "gradingState", puzzleId },
    {
      schema: puzzleGradingStateSchema,
      errorMessage: "Unable to check grading eligibility.",
    },
  );

export const fetchPuzzleMoveStats = (puzzleId: string) =>
  postApi(
    "/api/puzzles/progress",
    { action: "moveStats", puzzleId },
    {
      schema: z.record(
        z.string(),
        z.array(z.object({ move: z.string(), count: z.number().int().positive() })),
      ),
      errorMessage: "Unable to load move statistics.",
    },
  );

export const refreshOwnPuzzleCooldown = (puzzleId: string) =>
  postApi(
    "/api/puzzles/progress",
    { action: "revisitOwnPuzzle", puzzleId },
    {
      schema: z.object({ unratedUntil: z.string().nullable() }),
      errorMessage: "Unable to refresh puzzle cooldown.",
    },
  );

export const setOwnPuzzlePermanentlyUnrated = async (
  puzzleId: string,
  permanentlyUnrated: boolean,
) => {
  await postApi(
    "/api/puzzles/progress",
    { action: "markUnrated", puzzleId, permanentlyUnrated },
    {
      schema: z.object({ permanentlyUnrated: z.boolean() }),
      errorMessage: "Unable to mark puzzle unrated.",
    },
  );
};

type SupabaseClient = ReturnType<typeof getSupabaseClient>;

const PUZZLE_PROGRESS_TABLE =
  import.meta.env.VITE_SUPABASE_PUZZLE_PROGRESS_TABLE?.trim() ?? "puzzle_progress";
const PUZZLE_PROGRESS_PAGE_RPC = (import.meta.env.VITE_SUPABASE_PUZZLE_PROGRESS_PAGE_RPC?.trim() ??
  "get_puzzle_progress_page_v3") as keyof Database["public"]["Functions"];
const ATTEMPTED_PUZZLE_IDS_RPC = (import.meta.env.VITE_SUPABASE_ATTEMPTED_PUZZLE_IDS_RPC?.trim() ??
  "get_rated_puzzle_ids") as keyof Database["public"]["Functions"];
// Limits for a single attempt in supabase/puzzle_grading_runs.sql.
const MAX_PUZZLE_REWARD = 10;
const MAX_PUZZLE_PENALTY = 5;
const announcedAttempts = new Set<string>();
const puzzleProgressWriteRequests = new Map<string, Promise<RecordPuzzleProgressResult>>();
const puzzleProgressResponseSchema = z.object({
  coinAward: z.number().nonnegative().optional().default(0),
  coinDelta: z.number().optional(),
  duplicate: z.boolean().optional(),
  graded: z.boolean().optional(),
  grading: puzzleGradingStateSchema.optional(),
  rated: z.boolean().optional().default(true),
  unratedUntil: z.string().nullable().optional(),
  ratingEvent: puzzleRatingEventResponseSchema.nullable().optional(),
});

const normalizePuzzleId = (puzzleId: unknown): string => {
  if (puzzleId === undefined || puzzleId === null) return "";
  return String(puzzleId).trim();
};

const normalizePuzzleProgressRows = (rows: PuzzleProgressRow[]): PuzzleProgressRow[] => {
  const rowsByPuzzleId = new Map<string, PuzzleProgressRow>();

  rows.forEach((row) => {
    const puzzleId = normalizePuzzleId(row?.puzzle_id);
    const firstAttemptAt = typeof row?.first_attempt_at === "string" ? row.first_attempt_at : "";
    if (!puzzleId || !firstAttemptAt) return;

    const normalizedRow: PuzzleProgressRow = {
      puzzle_id: puzzleId,
      first_attempt_at: firstAttemptAt,
      first_attempt_duration_ms:
        typeof row?.first_attempt_duration_ms === "number" &&
        Number.isFinite(row.first_attempt_duration_ms)
          ? Math.max(0, Math.round(row.first_attempt_duration_ms))
          : null,
      puzzle_correct: Boolean(row?.puzzle_correct),
      rated: row?.rated !== false,
      has_solved: row?.has_solved ?? row?.puzzle_correct,
      grading_available_at: row?.grading_available_at ?? null,
      attempt_color: row?.attempt_color ?? null,
      incorrect_move:
        typeof row?.incorrect_move === "string" && row.incorrect_move.trim()
          ? row.incorrect_move.trim()
          : null,
      correct_move:
        typeof row?.correct_move === "string" && row.correct_move.trim()
          ? row.correct_move.trim()
          : null,
    };
    const existingRow = rowsByPuzzleId.get(puzzleId);

    if (!existingRow) {
      rowsByPuzzleId.set(puzzleId, normalizedRow);
      return;
    }

    const existingTime = new Date(existingRow.first_attempt_at).getTime();
    const nextTime = new Date(normalizedRow.first_attempt_at).getTime();
    const useNextRow =
      Number.isNaN(existingTime) || (!Number.isNaN(nextTime) && nextTime < existingTime);

    if (useNextRow) {
      rowsByPuzzleId.set(puzzleId, normalizedRow);
    }
  });

  return Array.from(rowsByPuzzleId.values()).sort((left, right) => {
    const leftTime = new Date(left.first_attempt_at).getTime();
    const rightTime = new Date(right.first_attempt_at).getTime();
    return rightTime - leftTime;
  });
};

const getSinceTimestamp = (sinceDate: string | null | undefined): number | null => {
  const value = String(sinceDate ?? "").trim();
  if (!value) return null;

  const dateValue = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value;
  const timestamp = new Date(dateValue).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
};

const filterPuzzleProgressRowsSince = (
  rows: PuzzleProgressRow[],
  sinceDate: string | null | undefined,
): PuzzleProgressRow[] => {
  const sinceTimestamp = getSinceTimestamp(sinceDate);
  if (sinceTimestamp === null) return rows;

  return rows.filter((row) => {
    const attemptTimestamp = new Date(row?.first_attempt_at ?? "").getTime();
    return !Number.isNaN(attemptTimestamp) && attemptTimestamp >= sinceTimestamp;
  });
};

const loadPuzzleProgressPageFromRpc = async (
  supabase: SupabaseClient,
  username: string,
  page: number,
  pageSize: number,
): Promise<{ rows: PuzzleProgressRow[]; total: number }> => {
  const { data, error } = await supabase.rpc(PUZZLE_PROGRESS_PAGE_RPC, {
    p_username: username,
    p_page: page,
    p_page_size: pageSize,
  });

  if (error) {
    throw error;
  }

  const rows: PuzzleProgressRpcRow[] = Array.isArray(data) ? data : [];
  const normalizedRows = rows
    .map((row) => ({
      puzzle_id: normalizePuzzleId(row?.puzzle_id),
      first_attempt_at: typeof row?.first_attempt_at === "string" ? row.first_attempt_at : "",
      first_attempt_duration_ms:
        typeof row?.first_attempt_duration_ms === "number" &&
        Number.isFinite(row.first_attempt_duration_ms)
          ? Math.max(0, Math.round(row.first_attempt_duration_ms))
          : null,
      puzzle_correct: Boolean(row?.puzzle_correct),
      rated: row?.rated !== false,
      incorrect_move:
        typeof row?.incorrect_move === "string" && row.incorrect_move.trim()
          ? row.incorrect_move.trim()
          : null,
      correct_move:
        typeof row?.correct_move === "string" && row.correct_move.trim()
          ? row.correct_move.trim()
          : null,
      total_count: Number.isFinite(Number(row?.total_count)) ? Number(row.total_count) : null,
    }))
    .filter((row) => row.puzzle_id && row.first_attempt_at);

  const firstRow = normalizedRows[0];
  const firstTotal = firstRow ? Number(firstRow.total_count) : Number.NaN;
  const total =
    normalizedRows.length > 0 && Number.isFinite(firstTotal) ? firstTotal : normalizedRows.length;

  return {
    rows: normalizedRows.map(({ total_count: _t, ...rest }) => rest),
    total,
  };
};

const loadAllPuzzleProgressRowsFromRpc = async (
  supabase: SupabaseClient,
  username: string,
  pageSize = 1000,
): Promise<PuzzleProgressRow[]> => {
  const normalizedPageSize = Math.max(1, Math.floor(Number(pageSize)) || 1000);
  const allRows: PuzzleProgressRow[] = [];
  let currentPage = 1;
  let total = 0;

  for (;;) {
    const { rows, total: pageTotal } = await loadPuzzleProgressPageFromRpc(
      supabase,
      username,
      currentPage,
      normalizedPageSize,
    );

    allRows.push(...rows);
    total = pageTotal;

    if (allRows.length >= total || rows.length < normalizedPageSize) {
      return allRows;
    }

    currentPage += 1;
  }
};

const loadAttemptedPuzzleIdsFromRpc = async (
  supabase: SupabaseClient,
  username: string,
): Promise<string[]> => {
  const { data, error } = await supabase.rpc(ATTEMPTED_PUZZLE_IDS_RPC, {
    p_username: username,
  });

  if (error) {
    throw error;
  }

  const rows: AttemptedPuzzleIdRow[] = Array.isArray(data) ? data : [];
  return rows.map((row) => normalizePuzzleId(row?.puzzle_id)).filter(Boolean);
};

export type RecordPuzzleProgressInput = {
  username: string;
  puzzleId: string | number;
  puzzleCorrect: boolean;
  attemptDurationMs: number | null;
  incorrectMove: string | null;
  correctMove: string | null;
  attempt?: {
    id: string;
    pgn: string;
    recordProgress?: boolean;
    runId?: string | null;
    resigned?: boolean;
  };
};

export type FetchPuzzleAttemptsForPuzzleOptions = {
  correctOnly?: boolean;
  excludeUsername?: string;
  limit?: number;
};

export type RecordPuzzleProgressResult = {
  graded?: boolean;
  grading?: PuzzleGradingState;
  rated: boolean;
  unratedUntil?: string | null;
  ratingEvent: PuzzleRatingEvent | null;
};

export const recordPuzzleProgress = async ({
  username,
  puzzleId,
  puzzleCorrect,
  attemptDurationMs,
  incorrectMove,
  correctMove,
  attempt,
}: RecordPuzzleProgressInput): Promise<RecordPuzzleProgressResult | null> => {
  const normalizedUsername = normalizeUsername(username);
  const normalizedPuzzleId = normalizePuzzleId(puzzleId);
  const normalizedIncorrectMove = puzzleCorrect ? null : String(incorrectMove ?? "").trim() || null;
  const normalizedCorrectMove = puzzleCorrect ? String(correctMove ?? "").trim() || null : null;
  const normalizedAttemptDurationMs =
    attemptDurationMs === null
      ? null
      : Math.min(3_600_000, Math.max(0, Math.round(Number(attemptDurationMs) || 0)));

  if (!normalizedUsername || !normalizedPuzzleId) return null;

  const attemptId = attempt?.id;
  const requestKey = attemptId ?? `${normalizedUsername}:${normalizedPuzzleId}`;
  const existingRequest = puzzleProgressWriteRequests.get(requestKey);
  if (existingRequest) {
    return existingRequest;
  }

  const request = (async (): Promise<RecordPuzzleProgressResult> => {
    const write = () =>
      postApi(
        "/api/puzzles/progress",
        {
          puzzleId: normalizedPuzzleId,
          puzzleCorrect: Boolean(puzzleCorrect),
          attemptDurationMs: normalizedAttemptDurationMs,
          incorrectMove: normalizedIncorrectMove,
          correctMove: normalizedCorrectMove,
          ...(attempt ? { attempt } : {}),
        },
        {
          schema: puzzleProgressResponseSchema,
          errorMessage: "Unable to record puzzle progress.",
          invalidMessage: "Unable to record puzzle progress: the server returned invalid data.",
        },
      );
    let result;
    try {
      result = await write();
    } catch (error) {
      if (!attempt || !(error instanceof ApiError) || (error.status !== 0 && error.status < 500))
        throw error;
      // Reuse the attempt UUID if the first response was lost after the transaction committed.
      result = await write();
    }
    const coinDelta = result.coinDelta ?? result.coinAward;
    const validCoinChange = puzzleCorrect
      ? coinDelta > 0 && coinDelta <= MAX_PUZZLE_REWARD
      : coinDelta < 0 && coinDelta >= -MAX_PUZZLE_PENALTY;
    if (
      validCoinChange &&
      result.graded !== false &&
      !attempt?.resigned &&
      !(attemptId && announcedAttempts.has(attemptId))
    ) {
      if (attemptId) announcedAttempts.add(attemptId);
      announceCoinChange(coinDelta, puzzleCorrect ? "Puzzle solved" : "Incorrect attempt");
    }
    return {
      rated: result.rated,
      ...(result.graded === undefined ? {} : { graded: result.graded }),
      ...(result.grading ? { grading: result.grading } : {}),
      unratedUntil: result.unratedUntil ?? null,
      ratingEvent: result.ratingEvent
        ? {
            ...result.ratingEvent,
            userRatingChange:
              result.ratingEvent.userRatingAfter - result.ratingEvent.userRatingBefore,
            puzzleRatingChange:
              result.ratingEvent.puzzleRatingAfter - result.ratingEvent.puzzleRatingBefore,
          }
        : null,
    };
  })().finally(() => {
    if (puzzleProgressWriteRequests.get(requestKey) === request) {
      puzzleProgressWriteRequests.delete(requestKey);
    }
  });

  puzzleProgressWriteRequests.set(requestKey, request);
  return request;
};

export const fetchPuzzleProgressPage = async (
  username: string,
  options: { page?: number; pageSize?: number; sinceDate?: string } = {},
): Promise<{ rows: PuzzleProgressRow[]; total: number }> => {
  const { page = 1, pageSize = 20, sinceDate = "" } = options;
  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername) {
    return { rows: [], total: 0 };
  }

  const boundedPage = Math.max(1, Math.floor(Number(page)) || 1);
  const boundedPageSize = Math.max(1, Math.floor(Number(pageSize)) || 20);
  const from = (boundedPage - 1) * boundedPageSize;
  const hasSinceFilter = getSinceTimestamp(sinceDate) !== null;
  let serverRows: PuzzleProgressRow[] = [];
  let serverCount = 0;
  let serverRowsArePaged = false;

  try {
    const supabase = getSupabaseClient();
    try {
      if (hasSinceFilter) {
        serverRows = await loadAllPuzzleProgressRowsFromRpc(supabase, normalizedUsername);
        serverCount = serverRows.length;
      } else {
        const { rows, total } = await loadPuzzleProgressPageFromRpc(
          supabase,
          normalizedUsername,
          boundedPage,
          boundedPageSize,
        );
        serverRows = rows;
        serverCount = total;
        serverRowsArePaged = true;
      }
    } catch {
      if (hasSinceFilter) {
        serverRows = await fetchAllSupabaseRows<PuzzleProgressRow>(PUZZLE_PROGRESS_TABLE, () =>
          supabase
            .from(PUZZLE_PROGRESS_TABLE)
            .select("puzzle_id,first_attempt_at,puzzle_correct,rated,incorrect_move,correct_move")
            .eq("username", normalizedUsername)
            .order("first_attempt_at", { ascending: false }),
        );
        serverCount = serverRows.length;
      } else {
        const { rows, count } = await loadSupabasePage<PuzzleProgressRow>(
          PUZZLE_PROGRESS_TABLE,
          supabase
            .from(PUZZLE_PROGRESS_TABLE)
            .select("puzzle_id,first_attempt_at,puzzle_correct,rated,incorrect_move,correct_move", {
              count: "exact",
            })
            .eq("username", normalizedUsername)
            .order("first_attempt_at", { ascending: false })
            .range(0, Math.max(from + boundedPageSize - 1, boundedPageSize - 1)),
        );

        serverRows = Array.isArray(rows) ? rows : [];
        serverCount = count ?? serverRows.length;
      }
    }
  } catch {
    serverRows = [];
    serverCount = 0;
  }

  if (serverRowsArePaged) {
    return {
      rows: serverRows,
      total: Math.max(serverCount, serverRows.length),
    };
  }

  const filteredRows = filterPuzzleProgressRowsSince(serverRows, sinceDate);
  const pagedRows = filteredRows.slice(from, from + boundedPageSize);

  return {
    rows: pagedRows,
    total: hasSinceFilter ? filteredRows.length : Math.max(serverCount, filteredRows.length),
  };
};

export const fetchPuzzleProgressRowsForUsername = async (
  username: string,
  { throwOnError = false }: { throwOnError?: boolean } = {},
): Promise<PuzzleProgressRow[]> => {
  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername) return [];

  let serverRows: PuzzleProgressRow[] = [];

  try {
    const supabase = getSupabaseClient();
    serverRows = await fetchAllSupabaseRows<PuzzleProgressRow>(PUZZLE_PROGRESS_TABLE, () =>
      supabase
        .from(PUZZLE_PROGRESS_TABLE)
        .select(
          "puzzle_id,first_attempt_at,first_attempt_duration_ms,puzzle_correct,rated,incorrect_move,correct_move,has_solved,attempt_color,grading_available_at",
        )
        .eq("username", normalizedUsername)
        .order("first_attempt_at", { ascending: false }),
    );
  } catch (error) {
    if (throwOnError) throw error;
  }

  return normalizePuzzleProgressRows(serverRows);
};

export const fetchPuzzleAttemptsForPuzzle = async (
  puzzleId: string | number | null | undefined,
  options: FetchPuzzleAttemptsForPuzzleOptions = {},
): Promise<PuzzleProgressWithUsernameRow[]> => {
  const normalizedPuzzleId = normalizePuzzleId(puzzleId);
  if (!normalizedPuzzleId) return [];

  const normalizedExcludeUsername = normalizeUsername(options.excludeUsername);
  const boundedLimit = Math.min(100, Math.max(1, Math.floor(Number(options.limit)) || 30));
  const supabase = getSupabaseClient();
  let query = supabase
    .from(PUZZLE_PROGRESS_TABLE)
    .select(
      "username,puzzle_id,first_attempt_at,first_attempt_duration_ms,puzzle_correct,rated,incorrect_move,correct_move,has_solved,solved_move,attempt_color,grading_available_at",
    )
    .eq("puzzle_id", normalizedPuzzleId)
    .order("first_attempt_at", { ascending: false })
    .limit(boundedLimit);

  if (options.correctOnly) query = query.eq("has_solved", true);

  if (normalizedExcludeUsername) {
    query = query.neq("username", normalizedExcludeUsername);
  }

  const rows = await loadSupabaseRows<PuzzleProgressWithUsernameRow>(PUZZLE_PROGRESS_TABLE, query);

  return rows
    .map((row) => ({
      username: normalizeUsername(row?.username),
      puzzle_id: normalizePuzzleId(row?.puzzle_id),
      first_attempt_at: typeof row?.first_attempt_at === "string" ? row.first_attempt_at : "",
      first_attempt_duration_ms:
        typeof row?.first_attempt_duration_ms === "number" &&
        Number.isFinite(row.first_attempt_duration_ms)
          ? Math.max(0, Math.round(row.first_attempt_duration_ms))
          : null,
      puzzle_correct: Boolean(row?.puzzle_correct),
      rated: row?.rated !== false,
      has_solved: row?.has_solved ?? row?.puzzle_correct,
      solved_move: row?.solved_move?.trim() || null,
      grading_available_at: row?.grading_available_at ?? null,
      attempt_color: row?.attempt_color ?? null,
      incorrect_move:
        typeof row?.incorrect_move === "string" && row.incorrect_move.trim()
          ? row.incorrect_move.trim()
          : null,
      correct_move:
        typeof row?.correct_move === "string" && row.correct_move.trim()
          ? row.correct_move.trim()
          : null,
    }))
    .filter((row) => row.username && row.puzzle_id && row.first_attempt_at);
};

export const fetchAttemptedPuzzleIds = async (username: string): Promise<Set<string>> => {
  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername) return new Set();
  let serverRows: Array<{ puzzle_id?: unknown }> = [];

  try {
    const supabase = getSupabaseClient();
    try {
      const ids = await loadAttemptedPuzzleIdsFromRpc(supabase, normalizedUsername);
      serverRows = ids.map((id) => ({ puzzle_id: id }));
    } catch {
      serverRows = await fetchAllSupabaseRows<{ puzzle_id: string }>(PUZZLE_PROGRESS_TABLE, () =>
        supabase.from(PUZZLE_PROGRESS_TABLE).select("puzzle_id").eq("username", normalizedUsername),
      );
    }
  } catch {
    serverRows = [];
  }

  return new Set(serverRows.map((row) => normalizePuzzleId(row?.puzzle_id)).filter(Boolean));
};
