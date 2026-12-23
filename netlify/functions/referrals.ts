import { referralsRoute } from "../features/referrals/route";
import { defineFunction } from "../platform/defineFunction";

export const handler = defineFunction(referralsRoute, {
  methods: ["POST"],
  fallbackMessage: "Unable to process the referral. Please try again.",
});
