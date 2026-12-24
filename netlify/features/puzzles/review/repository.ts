import type { SupabaseClient } from "@supabase/supabase-js";

import { normalizePuzzlePlayers } from "../../../../shared/domain/puzzles/puzzleSetMetadata";
import type { PuzzleSubmissionValue } from "../../../../shared/domain/puzzles/puzzleSubmission";
import { HttpError } from "../../../platform/errors";

export type QueuedPuzzleUpdate = PuzzleSubmissionValue & { author: string; tags: string[] };

export class PuzzleReviewRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async listQueuePreviews() {
    const { data, error } = await this.supabase
      .from("puzzles_queue")
      .select("id, fen")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });
    if (error) throw new Error(`Unable to load puzzle queue: ${error.message}`);
    return (data ?? []).map(({ id, fen }) => ({ id, fen }));
  }

  async listQueue() {
    const { data, error } = await this.supabase
      .from("puzzles_queue")
      .select("*")
      .order("created_at", { ascending: true });
    if (error) throw new Error(`Unable to load puzzle queue: ${error.message}`);
    return data ?? [];
  }

  async nextPuzzleId(): Promise<number> {
    const { data, error } = await this.supabase
      .from("puzzles")
      .select("id")
      .order("id", { ascending: false })
      .limit(1);
    if (error) throw new Error(`Unable to determine the next puzzle id: ${error.message}`);
    const highest = Number(data?.[0]?.id ?? 0);
    if (!Number.isSafeInteger(highest) || highest < 0) {
      throw new Error("Unable to determine the next puzzle id.");
    }
    return highest + 1;
  }

  async canReview(username: string): Promise<boolean> {
    const { data, error } = await this.supabase.rpc("can_review_puzzles", { p_username: username });
    if (error) throw new Error(`Unable to check reviewer access: ${error.message}`);
    return data === true;
  }

  async history(beforeId?: number) {
    let query = this.supabase
      .from("puzzle_queue_review_events")
      .select("*,original:puzzle_queue_originals(original,existing_submission,captured_at)")
      .order("id", { ascending: false })
      .limit(31);
    if (beforeId !== undefined) query = query.lt("id", beforeId);
    const { data, error } = await query;
    if (error) throw new Error(`Unable to load review history: ${error.message}`);
    const events = (data ?? []).slice(0, 30);
    return { events, nextCursor: (data?.length ?? 0) > 30 ? events.at(-1)?.id : null };
  }

  async reviewers() {
    const { data, error } = await this.supabase
      .from("puzzle_reviewers")
      .select("*")
      .order("username");
    if (error) throw new Error(`Unable to load reviewers: ${error.message}`);
    return data ?? [];
  }

  async setReviewer(owner: string, username: string, enabled: boolean) {
    const { error } = await this.supabase.rpc("set_puzzle_reviewer", {
      p_owner: owner,
      p_username: username,
      p_enabled: enabled,
    });
    if (error) throw new HttpError(error.code === "PT400" ? 400 : 500, error.message);
  }

  async review(input: {
    id: number;
    reviewer: string;
    action: "edit" | "approve" | "reject";
    revision?: number | undefined;
    puzzle?: QueuedPuzzleUpdate | undefined;
    puzzleId?: number | undefined;
    bonuses?: { complexity: boolean; explanation: boolean; greatExplanation: boolean };
    comment?: string;
  }) {
    const puzzle = input.puzzle;
    const { data, error } = await this.supabase.rpc("review_queued_puzzle", {
      p_queue_id: input.id,
      p_reviewer: input.reviewer,
      p_action: input.action,
      p_revision: input.revision ?? null,
      p_patch: puzzle
        ? {
            fen: puzzle.fen,
            solution: puzzle.solution,
            event: puzzle.event,
            players: normalizePuzzlePlayers([puzzle.whitePlayer, puzzle.blackPlayer]),
            white_player: puzzle.whitePlayer ?? "",
            black_player: puzzle.blackPlayer ?? "",
            explanation: puzzle.explanation,
            opa_style: puzzle.opaStyle,
            author: puzzle.author,
            tags: puzzle.tags,
          }
        : null,
      p_puzzle_id: input.puzzleId ?? null,
      p_bonuses: input.bonuses ?? null,
      p_comment: input.comment ?? null,
    });
    if (error) {
      if (error.code === "PT400") throw new HttpError(400, error.message);
      if (error.code === "PT403") throw new HttpError(403, error.message);
      if (error.code === "PT409" || /puzzle id .* already exists/i.test(error.message)) {
        throw new HttpError(409, error.message);
      }
      if (error.code === "PGRST202" || error.code === "PGRST203") {
        throw new HttpError(
          503,
          "Puzzle review is not configured. Apply the latest review migration.",
        );
      }
      throw new Error(`Unable to review puzzle: ${error.message}`);
    }
    if (!data) throw new Error("Unable to review puzzle: no result was returned.");
    return data;
  }
}
