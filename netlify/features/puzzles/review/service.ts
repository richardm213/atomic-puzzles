import { normalizePuzzleMotifTags } from "../../../../shared/domain/puzzles/puzzleMotifs";
import {
  compactPuzzleSolution,
  validatePuzzleSubmission,
} from "../../../../shared/domain/puzzles/puzzleSubmission";
import { HttpError } from "../../../platform/errors";
import type { PuzzleReviewRepository } from "./repository";

type PuzzleFields = {
  fen: string;
  solution: string;
  event: string;
  whitePlayer: string;
  blackPlayer: string;
  explanation: string;
  opaStyle: boolean;
  author: string;
  tags: string[];
};

export type PuzzleReviewAction =
  | { action: "list" }
  | { action: "reject"; id: number; revision?: number | undefined; comment: string }
  | {
      action: "approve";
      id: number;
      revision?: number | undefined;
      puzzleId: number;
      complexityBonus: boolean;
      explanationBonus: boolean;
      greatExplanationBonus: boolean;
      changes?: PuzzleFields | undefined;
    }
  | ({ action: "update"; id: number; revision?: number | undefined } & PuzzleFields);

const PUBLIC_DOMAIN_ERROR = /^(Invalid (FEN|atomic position|PGN)|Enter PGN|The PGN|The moves)/;

export class PuzzleReviewService {
  private repositoryInstance: PuzzleReviewRepository | null = null;

  constructor(
    private readonly createRepository: () => PuzzleReviewRepository,
    private readonly reviewer: string,
  ) {}

  private repository(): PuzzleReviewRepository {
    this.repositoryInstance ??= this.createRepository();
    return this.repositoryInstance;
  }

  async execute(input: PuzzleReviewAction) {
    if (input.action === "list") {
      const puzzles = await this.repository().listQueue();
      if (puzzles.length === 0) return { puzzles: [] };
      const nextPuzzleId = await this.repository().nextPuzzleId();
      return { puzzles: puzzles.map((puzzle) => ({ ...puzzle, next_puzzle_id: nextPuzzleId })) };
    }

    try {
      const base = { id: input.id, reviewer: this.reviewer, revision: input.revision };
      if (input.action === "reject") {
        return await this.repository().review({
          ...base,
          action: "reject",
          comment: input.comment,
        });
      }
      const fields = input.action === "update" ? input : input.changes;
      const puzzle = fields
        ? {
            ...validatePuzzleSubmission({
              ...fields,
              solution: compactPuzzleSolution(fields.solution),
            }),
            author: fields.author,
            tags: normalizePuzzleMotifTags(fields.tags),
          }
        : undefined;
      if (puzzle) puzzle.solution = compactPuzzleSolution(puzzle.solution);
      if (input.action === "approve") {
        return await this.repository().review({
          ...base,
          action: "approve",
          puzzle,
          puzzleId: input.puzzleId,
          bonuses: {
            complexity: input.complexityBonus,
            explanation: input.explanationBonus,
            greatExplanation: input.greatExplanationBonus,
          },
        });
      }
      return await this.repository().review({ ...base, action: "edit", puzzle });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error instanceof Error && PUBLIC_DOMAIN_ERROR.test(error.message)) {
        throw new HttpError(400, error.message);
      }
      throw error;
    }
  }
}
