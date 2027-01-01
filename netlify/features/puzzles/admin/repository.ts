import type { SupabaseClient } from "@supabase/supabase-js";

import {
  puzzleTagVoteEventsPageSchema,
  puzzleTagVoteReviewSchema,
} from "../../../../shared/domain/puzzles/puzzleTagVotes";
import { HttpError } from "../../../platform/errors";

const PUZZLE_COLUMNS =
  "id,fen,solution,author,event,event_name,event_date,players,white_player,black_player," +
  "explanation,opa_style,tags,created_at,deleted_at,deleted_by,opening_intro_set_id,complete_on_any_move";

type AdminPuzzleRow = {
  id: number;
  fen: string;
  solution: string;
  author: string | null;
  opening_intro_set_id: number | null;
  complete_on_any_move: boolean;
  event: string | null;
  event_name: string | null;
  event_date: string | null;
  players: string[] | null;
  white_player: string | null;
  black_player: string | null;
  explanation: string | null;
  opa_style: boolean | null;
  tags: string[] | null;
  created_at: string;
  deleted_at: string | null;
  deleted_by: string | null;
};

export type AdminPuzzleUpdate = {
  fen: string;
  solution: string;
  author: string;
  event: string;
  whitePlayer: string;
  blackPlayer: string;
  explanation: string;
  opaStyle: boolean;
  tags: string[];
};

export class PuzzleAdminRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  private async loadPuzzle(
    puzzleId?: number,
    direction: "latest" | "exact" | "older" | "newer" = "latest",
  ): Promise<AdminPuzzleRow | null> {
    let query = this.supabase.from("puzzles").select(PUZZLE_COLUMNS);

    if (direction === "exact" && puzzleId !== undefined) {
      query = query.eq("id", puzzleId);
    } else if (direction === "older" && puzzleId !== undefined) {
      query = query.lt("id", puzzleId).order("id", { ascending: false });
    } else if (direction === "newer" && puzzleId !== undefined) {
      query = query.gt("id", puzzleId).order("id", { ascending: true });
    } else {
      query = query.order("id", { ascending: false });
    }

    const { data, error } = await query.limit(1).maybeSingle();
    if (error) throw new Error(`Unable to load puzzle: ${error.message}`);
    return (data as unknown as AdminPuzzleRow | null) ?? null;
  }

  async get(puzzleId?: number, direction?: "latest" | "exact" | "older" | "newer") {
    const puzzle = await this.loadPuzzle(puzzleId, direction);
    if (!puzzle) return { puzzle: null, olderPuzzleId: null, newerPuzzleId: null, attempts: [] };

    const id = Number(puzzle.id);
    const [olderResult, newerResult, attemptsResult] = await Promise.all([
      this.supabase
        .from("puzzles")
        .select("id")
        .lt("id", id)
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle(),
      this.supabase
        .from("puzzles")
        .select("id")
        .gt("id", id)
        .order("id", { ascending: true })
        .limit(1)
        .maybeSingle(),
      this.supabase
        .from("puzzle_progress")
        .select(
          "username,puzzle_id,first_attempt_at,first_attempt_duration_ms,puzzle_correct,rated,incorrect_move,correct_move,has_solved,solved_move,attempt_color",
        )
        .eq("puzzle_id", String(id))
        .order("first_attempt_at", { ascending: false })
        .limit(100),
    ]);

    if (olderResult.error) {
      throw new Error(`Unable to find the previous puzzle: ${olderResult.error.message}`);
    }
    if (newerResult.error) {
      throw new Error(`Unable to find the next puzzle: ${newerResult.error.message}`);
    }
    if (attemptsResult.error) {
      throw new Error(`Unable to load puzzle attempts: ${attemptsResult.error.message}`);
    }

    return {
      puzzle,
      olderPuzzleId: olderResult.data ? Number(olderResult.data.id) : null,
      newerPuzzleId: newerResult.data ? Number(newerResult.data.id) : null,
      attempts: attemptsResult.data ?? [],
    };
  }

  async listTagVoteEvents(puzzleId: number, beforeId?: number) {
    const pageSize = 25;
    let query = this.supabase
      .from("puzzle_tag_vote_events")
      .select("id,tag,voter,direction,occurred_at,reviewed_at")
      .eq("puzzle_id", puzzleId);
    if (beforeId !== undefined) query = query.lt("id", beforeId);
    const { data, error } = await query.order("id", { ascending: false }).limit(pageSize + 1);
    if (error) throw new Error(`Unable to load tag vote history: ${error.message}`);
    const rows = data ?? [];
    return puzzleTagVoteEventsPageSchema.parse({
      events: rows.slice(0, pageSize),
      nextBeforeId: rows.length > pageSize ? rows[pageSize - 1]?.id : null,
    });
  }

  async markTagVoteIncorrect(puzzleId: number, voteId: number, reviewer: string) {
    const { data, error } = await this.supabase.rpc("mark_puzzle_tag_vote_incorrect", {
      p_puzzle_id: puzzleId,
      p_vote_id: voteId,
      p_reviewer: reviewer,
    });
    if (error) throw new Error(`Unable to mark tag vote incorrect: ${error.message}`);
    if (data === null) throw new HttpError(404, "Tag vote not found.");
    return puzzleTagVoteReviewSchema.parse({ reviewedAt: data });
  }

  async update(current: AdminPuzzleRow, puzzle: AdminPuzzleUpdate) {
    // Writing players triggers set reassignment, even when the values are unchanged.
    // Catalog participants can differ from the two optional player fields.
    const playersChanged =
      (current.white_player ?? "").trim() !== puzzle.whitePlayer ||
      (current.black_player ?? "").trim() !== puzzle.blackPlayer;
    let query = this.supabase
      .from("puzzles")
      .update({
        fen: puzzle.fen,
        solution: puzzle.solution,
        ...(puzzle.author && { author: puzzle.author }),
        event: puzzle.event,
        ...(playersChanged && {
          players: [puzzle.whitePlayer, puzzle.blackPlayer].filter(Boolean),
          white_player: puzzle.whitePlayer,
          black_player: puzzle.blackPlayer,
        }),
        explanation: puzzle.explanation,
        opa_style: puzzle.opaStyle,
        tags: puzzle.tags,
      })
      .eq("id", current.id)
      .is("deleted_at", null);
    for (const field of ["white_player", "black_player"] as const) {
      const value = current[field];
      query = value === null ? query.is(field, null) : query.eq(field, value);
    }
    const { data, error } = await query.select(PUZZLE_COLUMNS).maybeSingle();
    if (playersChanged && error?.code === "23514" && error.message.includes('"puzzles_check"')) {
      throw new HttpError(
        409,
        "Changing these players would move the opening introduction out of its set.",
      );
    }
    if (error) throw new Error(`Unable to update puzzle: ${error.message}`);
    if (!data)
      throw new HttpError(409, "The puzzle changed while saving. Reload it and try again.");
    return data as unknown as AdminPuzzleRow;
  }

  async delete(puzzleId: number, username: string): Promise<void> {
    const { error } = await this.supabase.rpc("soft_delete_puzzle", {
      p_puzzle_id: puzzleId,
      p_deleted_by: username,
    });
    if (error) throw new Error(`Unable to delete puzzle: ${error.message}`);
  }

  async restore(puzzleId: number, username: string): Promise<void> {
    const { error } = await this.supabase.rpc("restore_deleted_puzzle", {
      p_puzzle_id: puzzleId,
      p_restored_by: username,
    });
    if (error) throw new Error(`Unable to restore puzzle: ${error.message}`);
  }
}
