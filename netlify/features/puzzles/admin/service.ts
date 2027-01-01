import {
  isPuzzleMotifTag,
  normalizePuzzleMotifTags,
} from "../../../../shared/domain/puzzles/puzzleMotifs";
import {
  compactPuzzleSolution,
  validatePuzzleSubmission,
} from "../../../../shared/domain/puzzles/puzzleSubmission";
import { HttpError } from "../../../platform/errors";
import type { PuzzleAdminRepository } from "./repository";

export type PuzzleAdminAction =
  | { action: "get"; puzzleId?: number; direction: "latest" | "exact" | "older" | "newer" }
  | {
      action: "update";
      puzzleId: number;
      fen: string;
      solution: string;
      author: string;
      event: string;
      whitePlayer: string;
      blackPlayer: string;
      explanation: string;
      opaStyle: boolean;
      tags: string[];
    }
  | { action: "tag-votes"; puzzleId: number; beforeId?: number }
  | { action: "mark-tag-vote-incorrect"; puzzleId: number; voteId: number }
  | { action: "delete"; puzzleId: number }
  | { action: "restore"; puzzleId: number };

export class PuzzleAdminService {
  constructor(
    private readonly repository: PuzzleAdminRepository,
    private readonly username: string,
  ) {}

  async execute(input: PuzzleAdminAction) {
    if (input.action === "get") {
      return this.repository.get(input.puzzleId, input.direction);
    }

    if (input.action === "tag-votes") {
      return this.repository.listTagVoteEvents(input.puzzleId, input.beforeId);
    }

    if (input.action === "mark-tag-vote-incorrect") {
      return this.repository.markTagVoteIncorrect(input.puzzleId, input.voteId, this.username);
    }

    if (input.action === "delete") {
      await this.repository.delete(input.puzzleId, this.username);
      return this.repository.get(input.puzzleId, "exact");
    }

    if (input.action === "restore") {
      await this.repository.restore(input.puzzleId, this.username);
      return this.repository.get(input.puzzleId, "exact");
    }

    if (!input.tags.every(isPuzzleMotifTag)) throw new HttpError(400, "Unknown puzzle motif.");

    let normalized;
    try {
      // Parse headers before compacting the movetext for storage.
      normalized = input.solution ? validatePuzzleSubmission(input) : input;
    } catch (error) {
      if (
        error instanceof Error &&
        /^(Invalid (FEN|atomic position|PGN)|Enter |The PGN|The moves|Add an accepted move)/.test(
          error.message,
        )
      ) {
        throw new HttpError(400, error.message);
      }
      throw error;
    }
    const current = await this.repository.get(input.puzzleId, "exact");
    if (!current.puzzle || current.puzzle.deleted_at) {
      throw new HttpError(404, "Active puzzle not found.");
    }
    const intro = typeof current.puzzle.opening_intro_set_id === "number";
    if (!input.author.trim() && (!intro || current.puzzle.author?.trim())) {
      throw new HttpError(400, "Enter an author.");
    }
    if (
      !input.solution &&
      (!intro || !current.puzzle.complete_on_any_move || current.puzzle.solution)
    ) {
      throw new HttpError(400, "Enter at least one move.");
    }
    // Some study intros use illustrated boards without kings. Only reuse the saved board.
    if (!input.solution && current.puzzle.fen !== input.fen) {
      throw new HttpError(400, "Keep the original position for a study without a solution.");
    }
    const puzzle = await this.repository.update(current.puzzle, {
      ...normalized,
      solution: compactPuzzleSolution(normalized.solution),
      author: input.author.trim().toLowerCase(),
      whitePlayer: normalized.whitePlayer ?? "",
      blackPlayer: normalized.blackPlayer ?? "",
      opaStyle: normalized.opaStyle === true,
      tags: normalizePuzzleMotifTags(input.tags),
    });
    return { ...current, puzzle };
  }
}
