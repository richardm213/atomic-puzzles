import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { SHOP_REOPENS_AT } from "../../shared/domain/coins";
import {
  authenticateRequest,
  identityResponse,
  requireSameOrigin,
  requireUsername,
} from "../platform/authentication";
import { defineFunction } from "../platform/defineFunction";
import { createServerSupabase } from "../platform/environment";
import { HttpError } from "../platform/errors";
import { jsonResponse } from "../platform/response";
import { parseJsonBody } from "../platform/validation";

const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({
    action: z.literal("convert"),
    id: z.string().uuid(),
    amount: z.number().int().min(1).max(2_147_483_647),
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
    const input = parseJsonBody(event, inputSchema, "Invalid Discord coin request.");
    if (input.action === "sync") {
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
      const { data, error } = await db.rpc("sync_discord_coins", {
        p_links: input.links,
        p_delivered: input.delivered,
      });
      if (error) throw error;
      return jsonResponse(200, { transfers: data });
    }

    requireSameOrigin(event.headers, "Cross-site coin requests are not allowed.");
    const identity = await authenticateRequest(event.headers);
    const username = requireUsername(identity, "Log in with Lichess to send coins.").toLowerCase();
    const db = createServerSupabase("Discord coins");
    if (input.action === "status") {
      const { data, error } = await db
        .from("discord_coin_links")
        .select("refreshed_at")
        .eq("username", username)
        .maybeSingle();
      if (error) throw error;
      return identityResponse(identity, 200, {
        linked: Boolean(data),
        available: Boolean(data && Date.parse(data.refreshed_at) > Date.now() - 120_000),
      });
    }

    if (Date.now() < Date.parse(SHOP_REOPENS_AT)) throw new HttpError(503, "The shop is closed.");
    const { data, error } = await db.rpc("convert_discord_coins", {
      p_username: username,
      p_id: input.id,
      p_amount: input.amount,
    });
    if (error) {
      const messages = [
        "Not enough coins",
        "Your Discord link is unavailable",
        "Transfer ID already used",
      ];
      if (messages.includes(error.message)) throw new HttpError(409, `${error.message}.`);
      throw error;
    }
    return identityResponse(identity, 200, data);
  },
  { methods: ["POST"], fallbackMessage: "Unable to send coins to Discord." },
);
