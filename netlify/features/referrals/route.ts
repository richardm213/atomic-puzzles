import { referralRequest } from "../../../shared/domain/referrals";
import {
  authenticateRequest,
  identityResponse,
  requireSameOrigin,
  requireUsername,
} from "../../platform/authentication";
import type { FunctionEvent } from "../../platform/defineFunction";
import { createServerSupabase } from "../../platform/environment";
import { HttpError } from "../../platform/errors";
import { parseJsonBody } from "../../platform/validation";

export const referralsRoute = async (event: FunctionEvent) => {
  const input = parseJsonBody(event, referralRequest, "Invalid referral request.");
  const identity = await authenticateRequest(event.headers);
  const username = requireUsername(identity, "Log in with Lichess to claim a referral.");
  const admin = input.action === "adminList" || input.action === "review";
  if (admin && username !== "seaside_tiramisu")
    throw new HttpError(403, "Referral review is restricted.");
  const supabase = createServerSupabase("Referral service");

  if (input.action === "submit" && input.kind === "site") {
    throw new HttpError(400, "Share your referral link to refer a new Atomic Puzzles player.");
  }
  if (input.action === "submit" || input.action === "review") {
    requireSameOrigin(event.headers, "Cross-site referral requests are not allowed.");
    const result =
      input.action === "submit"
        ? await supabase.rpc("submit_referral", {
            p_referrer: username,
            p_kind: input.kind,
            p_referred: input.referred.replace(/^@/, ""),
            p_details: input.details,
          })
        : await supabase.rpc("review_referral", { p_id: input.id, p_approved: input.approved });
    if (result.error) {
      if (result.error.code === "22023") throw new HttpError(409, result.error.message);
      throw new Error(result.error.message);
    }
  }
  if (!admin) {
    requireSameOrigin(event.headers, "Cross-site referral requests are not allowed.");
    const { error } = await supabase.rpc("retry_site_referral_rewards", { p_referrer: username });
    if (error) throw new Error(error.message);
  }
  const { data, error } = await supabase.rpc("list_referrals", {
    p_referrer: admin ? null : username,
  });
  if (error) throw new Error(error.message);
  return identityResponse(identity, 200, { claims: data });
};
