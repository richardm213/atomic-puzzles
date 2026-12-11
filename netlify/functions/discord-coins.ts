import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { defineFunction } from "../platform/defineFunction";
import { createServerSupabase } from "../platform/environment";
import { HttpError } from "../platform/errors";
import { jsonResponse } from "../platform/response";
import { parseJsonBody } from "../platform/validation";

const usernameSchema = z.string().regex(/^[a-z0-9_-]{1,50}$/);
const discordIdSchema = z.string().regex(/^\d{17,20}$/);

const coinAmountSchema = z
  .number()
  .refine(
    (amount) =>
      Number.isSafeInteger(Math.round(amount * 100)) && Math.round(amount * 100) / 100 === amount,
    "Use coin amounts with up to two decimal places.",
  );

const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("balances"), precision: z.literal(2).optional() }),
  z.object({
    action: z.literal("apply"),
    id: z.string().uuid(),
    precision: z.literal(2).optional(),
    operation: z.string().regex(/^[a-zA-Z.]{1,40}$/),
    entries: z
      .array(
        z.object({
          username: usernameSchema,
          discordId: discordIdSchema,
          expected: coinAmountSchema.nullable(),
          delta: coinAmountSchema,
        }),
      )
      .min(1)
      .max(800),
  }),
  z.object({
    action: z.literal("sync"),
    links: z
      .array(
        z.object({
          username: z.string().regex(/^[a-z0-9_-]{1,50}$/),
          discordId: z.string().regex(/^\d{17,20}$/),
          balance: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
        }),
      )
      .max(800),
    delivered: z.array(z.string().uuid()).max(50),
  }),
]);

export const handler = defineFunction(
  async (event) => {
    const input = parseJsonBody(event, inputSchema, "Invalid Discord coin request.", 128 * 1024);
    const token = process.env.DISCORD_COIN_SYNC_TOKEN?.trim();
    if (!token) throw new HttpError(503, "Discord coin sync is not configured.");
    const expected = Buffer.from(`Bearer ${token}`);
    const provided = Buffer.from(
      event.headers?.authorization ?? event.headers?.Authorization ?? "",
    );
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      throw new HttpError(401, "Invalid bot credentials.");
    }
    const db = createServerSupabase("Discord coins");
    if (input.action === "balances") {
      const { data, error } = await db.rpc(
        "discord_wallet_balances",
        input.precision ? { p_precision: input.precision } : undefined,
      );
      if (error) throw error;
      return jsonResponse(200, {
        balances: data,
        ...(input.precision && { precision: input.precision }),
      });
    }
    if (input.action === "apply") {
      if (
        !input.precision &&
        input.entries.some(
          ({ delta, expected }) =>
            !Number.isSafeInteger(delta) || (expected !== null && !Number.isSafeInteger(expected)),
        )
      )
        throw new HttpError(400, "Fractional requests require hundredths precision.");
      const { data, error } = await db.rpc("apply_discord_wallet_operation", {
        p_id: input.id,
        p_operation: input.operation,
        p_entries: input.entries,
        ...(input.precision && { p_precision: input.precision }),
      });
      if (error) throw error;
      return jsonResponse(200, { status: data });
    }
    const { data, error } = await db.rpc("sync_discord_coins", {
      p_links: input.links,
      p_delivered: input.delivered,
    });
    if (error) throw error;
    return jsonResponse(200, { transfers: data });
  },
  { methods: ["POST"], fallbackMessage: "Unable to complete Discord coin request." },
);
