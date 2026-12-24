import { z } from "zod";

import { isPuzzleMotifTag } from "../../../../shared/domain/puzzles/puzzleMotifs";
import {
  authenticateRequest,
  requireSameOrigin,
  requireUsername,
} from "../../../platform/authentication";
import type { FunctionEvent } from "../../../platform/defineFunction";
import { createServerSupabase } from "../../../platform/environment";
import { HttpError } from "../../../platform/errors";
import { jsonResponse } from "../../../platform/response";
import { parseJsonBody } from "../../../platform/validation";
import { PuzzleReviewRepository } from "./repository";
import { PuzzleReviewService } from "./service";

const REVIEWER = "seaside_tiramisu";
const puzzleFieldsSchema = z.object({
  fen: z.string().trim().min(1).max(200),
  solution: z.string().trim().min(1).max(10_000),
  event: z.string().trim().max(200).default(""),
  whitePlayer: z.string().trim().max(200).default(""),
  blackPlayer: z.string().trim().max(200).default(""),
  explanation: z.string().trim().max(5_000),
  opaStyle: z.boolean().default(false),
  author: z.string().trim().min(1).max(200),
  tags: z
    .array(z.string())
    .max(30)
    .refine((tags) => tags.every(isPuzzleMotifTag), {
      message: "Unknown puzzle motif.",
    })
    .default([]),
});
const revision = z.number().int().nonnegative().optional();
const reviewBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview") }),
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("access") }),
  z.object({ action: z.literal("history"), beforeId: z.number().int().positive().optional() }),
  z.object({ action: z.literal("reviewers") }),
  z.object({
    action: z.literal("set-reviewer"),
    username: z.string().trim().min(1).max(100),
    enabled: z.boolean(),
  }),
  z.object({
    action: z.literal("reject"),
    id: z.number().int().positive(),
    revision,
    comment: z.string().trim().min(1).max(2000),
  }),
  z.object({
    action: z.literal("approve"),
    id: z.number().int().positive(),
    puzzleId: z.number().int().positive(),
    revision,
    changes: puzzleFieldsSchema.optional(),
    complexityBonus: z.boolean().default(true),
    explanationBonus: z.boolean().default(false),
    greatExplanationBonus: z.boolean().default(false),
  }),
  puzzleFieldsSchema.extend({
    action: z.literal("update"),
    id: z.number().int().positive(),
    revision,
  }),
]);

export const puzzleReviewRoute = async (event: FunctionEvent) => {
  requireSameOrigin(event.headers, "Cross-site puzzle reviews are not allowed.");
  const input = parseJsonBody(event, reviewBodySchema, "Invalid review action.");
  const identity = await authenticateRequest(event.headers);
  const username = requireUsername(identity, "Log in with Lichess to view the puzzle queue.");
  const repository = () =>
    new PuzzleReviewRepository(createServerSupabase("Puzzle review service"));
  if (input.action === "preview") {
    return jsonResponse(200, { puzzles: await repository().listQueuePreviews() });
  }
  const owner = username === REVIEWER;
  if (input.action === "access") {
    return jsonResponse(200, { canReview: owner || (await repository().canReview(username)) });
  }
  if (
    input.action === "history" ||
    input.action === "reviewers" ||
    input.action === "set-reviewer"
  ) {
    if (!owner) throw new HttpError(403, "Only the owner can manage puzzle reviews.");
    const repo = repository();
    if (input.action === "history") return jsonResponse(200, await repo.history(input.beforeId));
    if (input.action === "set-reviewer")
      await repo.setReviewer(username, input.username, input.enabled);
    return jsonResponse(200, { reviewers: await repo.reviewers() });
  }
  if (!owner && !(await repository().canReview(username))) {
    throw new HttpError(403, "This review queue is restricted.");
  }
  const service = new PuzzleReviewService(repository, username);
  return jsonResponse(200, await service.execute(input));
};
