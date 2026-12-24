import { z } from "zod";

export const REFERRAL_REWARD = 100;
export const HOUSE_DISCORD_INVITE = "https://discord.gg/RhWgzcC";

export const referralKind = z.enum(["site", "discord"]);
export const referralStatus = z.enum(["pending", "approved", "rejected"]);
export const referralRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("adminList") }),
  z.object({
    action: z.literal("submit"),
    kind: referralKind,
    referred: z.string().trim().min(1).max(100),
    details: z.string().trim().max(1000).default(""),
  }),
  z.object({
    action: z.literal("review"),
    id: z.number().int().positive(),
    approved: z.boolean(),
  }),
]);

const referralClaim = z.object({
  id: z.number().int(),
  referrer: z.string(),
  kind: referralKind,
  referred: z.string(),
  details: z.string(),
  status: referralStatus,
  created_at: z.string(),
  attempted_puzzles: z.number().int().nullable(),
  submitted_puzzle: z.boolean().nullable(),
  via_link: z.boolean().default(false),
});

export type ReferralClaim = z.infer<typeof referralClaim>;
export type ReferralKind = z.infer<typeof referralKind>;
export const referralClaimsResponse = z.object({ claims: z.array(referralClaim) });
export const referralKindLabel = (kind: ReferralKind) =>
  kind === "site" ? "Atomic Puzzles" : "The House Discord";
