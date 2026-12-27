import { z } from "zod";

export const antiSpamOpen = {
  id: "aso2026",
  rulesUrl: "https://lichess.org/@/seaside_tiramisu/blog/2026-atomic-anti-spam-open-rules/1rOrJ1fl",
};

export const tournamentRaffle = {
  id: "anti-spam-open-2026",
  title: "Atomic Anti-Spam Open raffle",
  rulesUrl: antiSpamOpen.rulesUrl,
  registrationUrl:
    "https://lichess.org/forum/team-atomic-chess-tour/registration-for-anti-spam-open",
  drawAt: "2026-12-27T00:00:00Z",
  reward: 500,
  winnerCount: 2,
};

export const tournamentRaffleRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("enter"), liked: z.literal(true), registered: z.boolean() }),
]);

export const tournamentRaffleStatus = z.object({
  result: z.object({
    open: z.boolean(),
    drawn: z.boolean(),
    entries: z.number().int().min(0).max(2),
    winners: z.array(z.string()),
  }),
});
