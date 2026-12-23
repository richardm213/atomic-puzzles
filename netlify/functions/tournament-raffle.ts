import { tournamentRaffleRoute } from "../features/tournamentRaffle/route";
import { defineFunction } from "../platform/defineFunction";

export const handler = defineFunction(tournamentRaffleRoute, {
  methods: ["POST"],
  fallbackMessage: "Unable to load the raffle. Please try again.",
});
