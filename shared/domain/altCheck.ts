import { z } from "zod";

export const ALT_CHECK_FINDINGS_MAX_LENGTH = 1000;

const accountName = z
  .string()
  .trim()
  .regex(/^[a-z0-9_-]{1,50}$/i, "Use letters, numbers, hyphens, or underscores in account names.");

export const altCheckNamesSchema = z
  .array(accountName)
  .min(1, "Enter at least one account name.")
  .max(50, "Enter up to 50 account names per request.")
  .refine((names) => new Set(names).size === names.length, "Enter each account name only once.");

export const altCheckKindSchema = z.enum(["alts", "alias_group", "link_alt"]);

export const altCheckRequestSchema = z
  .object({
    action: z.literal("requestAltCheck"),
    requestId: z.uuid(),
    kind: altCheckKindSchema,
    accounts: altCheckNamesSchema,
    aliasGroup: z
      .union([accountName, z.literal("")])
      .optional()
      .default(""),
    reasoning: z.string().trim().max(1000).optional().default(""),
  })
  .superRefine(({ kind, accounts, aliasGroup, reasoning }, context) => {
    if (kind !== "link_alt") return;
    if (!aliasGroup || accounts.includes(aliasGroup)) {
      context.addIssue({
        code: "custom",
        path: ["aliasGroup"],
        message: "Enter a different main account.",
      });
    }
    if (!reasoning) {
      context.addIssue({
        code: "custom",
        path: ["reasoning"],
        message: "Explain why the accounts should be linked.",
      });
    }
  });
