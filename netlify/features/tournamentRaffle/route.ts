import { tournamentRaffle, tournamentRaffleRequest } from "../../../shared/domain/tournamentRaffle";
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

export const tournamentRaffleRoute = async (event: FunctionEvent) => {
  const input = parseJsonBody(event, tournamentRaffleRequest, "Invalid raffle request.");
  const identity = await authenticateRequest(event.headers, input.action === "status");
  const supabase = createServerSupabase("Tournament raffle");

  if (input.action === "enter") {
    requireSameOrigin(event.headers, "Cross-site raffle requests are not allowed.");
    const username = requireUsername(identity, "Log in with Lichess to enter the raffle.");
    if (Date.now() >= Date.parse(tournamentRaffle.drawAt)) {
      throw new HttpError(409, "The raffle is closed.");
    }
    const { error } = await supabase.rpc("enter_site_raffle", {
      p_raffle: tournamentRaffle.id,
      p_username: username,
      p_registered: input.registered,
    });
    if (error) {
      if (error.code === "22023") throw new HttpError(409, error.message);
      throw new Error(error.message);
    }
  }

  const { data, error } = await supabase.rpc("site_raffle_status", {
    p_raffle: tournamentRaffle.id,
    p_username: identity.username,
  });
  if (error) throw new Error(error.message);
  return identityResponse(identity, 200, { result: data });
};
