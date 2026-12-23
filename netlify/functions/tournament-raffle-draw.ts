import { tournamentRaffle } from "../../shared/domain/tournamentRaffle";
import { createServerSupabase } from "../platform/environment";

export default async () => {
  if (Date.now() >= Date.parse(tournamentRaffle.drawAt)) {
    const { error } = await createServerSupabase("Tournament raffle").rpc("draw_site_raffle", {
      p_raffle: tournamentRaffle.id,
    });
    if (error) throw new Error(error.message);
  }
  return new Response(null, { status: 204 });
};

export const config = { schedule: "@daily" };
