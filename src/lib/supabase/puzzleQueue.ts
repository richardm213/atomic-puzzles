import { normalizePuzzlePlayers } from "../../../shared/domain/puzzles/puzzleSetMetadata";
import { createPostApi, postApi } from "../api/postApi";
import {
  compactPuzzleSolution,
  type PuzzlePositionHistory,
  type PuzzleSubmissionValue,
} from "../puzzles/puzzleSubmission";
import type { PuzzleQueueRow, PuzzleReviewQueueRow } from "./types";

const reviewRequest = createPostApi("/api/puzzles/review", {
  errorMessage: "Unable to review puzzle.",
  invalidMessage: "Unable to review puzzle: the server returned no data.",
});

export type PuzzleSubmissionResult =
  | { destination: "review"; puzzle: PuzzleQueueRow }
  | { destination: "published"; puzzleId: number; coinAward?: number };

type PuzzleSubmissionOptions = {
  author?: string | undefined;
  lichessGameUrl?: string | undefined;
};

const submissionPlayers = (input: Pick<PuzzleSubmissionValue, "whitePlayer" | "blackPlayer">) =>
  normalizePuzzlePlayers([input.whitePlayer, input.blackPlayer]);

export const submitPuzzle = async (
  input: PuzzleSubmissionValue,
  options: PuzzleSubmissionOptions & { positionHistory?: PuzzlePositionHistory } = {},
): Promise<PuzzleSubmissionResult> => {
  const body = await postApi<Partial<PuzzleSubmissionResult>>(
    "/api/puzzles/submit",
    {
      fen: input.fen.trim(),
      solution: compactPuzzleSolution(input.solution),
      event: input.event.trim(),
      eventName: "",
      eventDate: "",
      players: submissionPlayers(input),
      whitePlayer: input.whitePlayer?.trim() ?? "",
      blackPlayer: input.blackPlayer?.trim() ?? "",
      explanation: input.explanation.trim(),
      opaStyle: input.opaStyle === true,
      author: options.author?.trim() ?? "",
      tags: input.tags ?? [],
      ...(options.lichessGameUrl?.trim() ? { lichessGameUrl: options.lichessGameUrl.trim() } : {}),
      ...options.positionHistory,
    },
    {
      errorMessage: (response) =>
        `Unable to submit puzzle: submission service returned HTTP ${response.status}.`,
      invalidMessage: "Unable to submit puzzle: the submission service returned no data.",
    },
  );
  if (body.destination === "published" && Number.isSafeInteger(body.puzzleId)) {
    return {
      destination: "published",
      puzzleId: body.puzzleId as number,
      ...(typeof body.coinAward === "number" && Number.isFinite(body.coinAward)
        ? { coinAward: body.coinAward }
        : {}),
    };
  }
  if (body.destination === "review" && body.puzzle) {
    return { destination: "review", puzzle: body.puzzle };
  }
  throw new Error("Unable to submit puzzle: the submission service returned no puzzle data.");
};

export const fetchPendingPuzzleQueue = async (): Promise<PuzzleReviewQueueRow[]> => {
  const result = await reviewRequest<{ puzzles: PuzzleReviewQueueRow[] }>({
    action: "list",
  });
  if (!Array.isArray(result.puzzles)) {
    throw new Error("Unable to load puzzle queue: no puzzle list was returned.");
  }
  return result.puzzles;
};

export type PuzzleQueuePreview = Pick<PuzzleQueueRow, "id" | "fen">;

export const fetchPuzzleQueuePreviews = async (): Promise<PuzzleQueuePreview[]> => {
  const result = await reviewRequest<{ puzzles: PuzzleQueuePreview[] }>({ action: "preview" });
  if (!Array.isArray(result.puzzles)) {
    throw new Error("Unable to load puzzle queue: no puzzle list was returned.");
  }
  return result.puzzles;
};

export type PuzzleReviewChanges = PuzzleSubmissionValue & { author: string; tags?: string[] };

const reviewFields = (input: PuzzleReviewChanges) => ({
  fen: input.fen.trim(),
  solution: compactPuzzleSolution(input.solution),
  event: input.event.trim(),
  whitePlayer: input.whitePlayer?.trim() ?? "",
  blackPlayer: input.blackPlayer?.trim() ?? "",
  explanation: input.explanation.trim(),
  opaStyle: input.opaStyle === true,
  author: input.author.trim(),
  tags: input.tags ?? [],
});

export const updateQueuedPuzzle = async (
  id: number,
  input: PuzzleReviewChanges,
  revision?: number,
): Promise<PuzzleQueueRow> => {
  const result = await reviewRequest<{ puzzle: PuzzleQueueRow }>({
    action: "update",
    id,
    revision,
    ...reviewFields(input),
  });
  if (!result.puzzle) {
    throw new Error("Unable to save queued puzzle: no queue row was returned.");
  }
  return result.puzzle;
};

export const approveQueuedPuzzle = async (
  id: number,
  puzzleId: number,
  bonuses: { complexity: boolean; explanation: boolean; greatExplanation: boolean },
  options?: { revision: number; changes: PuzzleReviewChanges },
): Promise<number> => {
  const result = await reviewRequest<{ puzzleId: number }>({
    action: "approve",
    id,
    puzzleId,
    complexityBonus: bonuses.complexity,
    explanationBonus: bonuses.explanation,
    greatExplanationBonus: bonuses.greatExplanation,
    ...(options ? { revision: options.revision, changes: reviewFields(options.changes) } : {}),
  });
  if (!Number.isFinite(result.puzzleId)) {
    throw new Error("Unable to approve puzzle: no puzzle id was returned.");
  }
  return result.puzzleId;
};

export const rejectQueuedPuzzle = async (
  id: number,
  comment: string,
  revision?: number,
): Promise<void> => {
  const result = await reviewRequest<{ rejected: boolean }>({
    action: "reject",
    id,
    comment,
    revision,
  });
  if (result.rejected !== true) {
    throw new Error("Unable to reject puzzle: the queue row was not removed.");
  }
};

export type PuzzleReviewEvent = {
  id: number;
  queue_id: number;
  reviewer: string;
  action: "edit" | "approve" | "reject";
  before_data: Record<string, unknown>;
  after_data: Record<string, unknown> | null;
  puzzle_id: number | null;
  comment: string | null;
  bonuses: Record<string, boolean> | null;
  created_at: string;
  original: {
    original: Record<string, unknown>;
    existing_submission: boolean;
    captured_at: string;
  };
};

export type PuzzleReviewer = { username: string; granted_at: string };

export const fetchPuzzleReviewAccess = () =>
  reviewRequest<{ canReview: boolean }>({ action: "access" });
export const fetchPuzzleReviewHistory = (beforeId?: number) =>
  reviewRequest<{ events: PuzzleReviewEvent[]; nextCursor: number | null }>({
    action: "history",
    beforeId,
  });
export const fetchPuzzleReviewers = () =>
  reviewRequest<{ reviewers: PuzzleReviewer[] }>({ action: "reviewers" });
export const setPuzzleReviewer = (username: string, enabled: boolean) =>
  reviewRequest<{ reviewers: PuzzleReviewer[] }>({ action: "set-reviewer", username, enabled });
