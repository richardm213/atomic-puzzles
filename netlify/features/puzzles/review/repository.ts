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

  async update(id: number, puzzle: QueuedPuzzleUpdate) {
    const { data, error } = await this.supabase
      .from("puzzles_queue")
      .update({
        fen: puzzle.fen,
        solution: puzzle.solution,
        event: puzzle.event,
        event_name: "",
        event_date: "",
        players: normalizePuzzlePlayers([puzzle.whitePlayer, puzzle.blackPlayer]),
        white_player: puzzle.whitePlayer ?? "",
        black_player: puzzle.blackPlayer ?? "",
        explanation: puzzle.explanation,
        opa_style: puzzle.opaStyle,
        author: puzzle.author,
        tags: puzzle.tags,
      })
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw new Error(`Unable to save queued puzzle: ${error.message}`);
    if (!data) throw new Error("Unable to save queued puzzle: no queue row was returned.");
    return data;
  }

  async reject(id: number): Promise<void> {
    const { error } = await this.supabase.from("puzzles_queue").delete().eq("id", id);
    if (error) throw new Error(`Unable to reject queued puzzle: ${error.message}`);
  }

  async approve(
    id: number,
    reviewer: string,
    puzzleId: number,
    complexityBonus: boolean,
    explanationBonus: boolean,
    greatExplanationBonus: boolean,
  ): Promise<number> {
    const { data, error } = await this.supabase.rpc("approve_queued_puzzle", {
      p_queue_id: id,
      p_reviewer: reviewer,
      p_puzzle_id: puzzleId,
      p_complexity_bonus: complexityBonus,
      p_explanation_bonus: explanationBonus,
      p_great_explanation_bonus: greatExplanationBonus,
    });
    if (error) {
      if (
        error.code === "PGRST203" ||
        /could not choose the best candidate function.*approve_queued_puzzle/i.test(error.message)
      ) {
        throw new HttpError(
          503,
          "Puzzle approval has a conflicting database function. Run the latest puzzles_queue.sql in Supabase.",
        );
      }
      if (/could not find the function.*approve_queued_puzzle/i.test(error.message)) {
        throw new HttpError(
          503,
          "Puzzle approval is not configured yet. Apply the latest puzzle approval migration.",
        );
      }
      if (/puzzle id .* already exists/i.test(error.message)) {
        throw new HttpError(409, error.message);
      }
      if (error.code === "PT400") throw new HttpError(400, error.message);
      throw new Error(`Unable to approve puzzle: ${error.message}`);
    }
    const approvedPuzzleId = Number(data);
    if (!Number.isFinite(approvedPuzzleId)) {
      throw new Error("Unable to approve puzzle: no puzzle id was returned.");
    }
    return approvedPuzzleId;
  }
}
