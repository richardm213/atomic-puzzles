import { referralClaimsResponse } from "../../../shared/domain/referrals";
import { postApi } from "../api/postApi";

export const referralApi = (input: Record<string, unknown>, signal?: AbortSignal) =>
  postApi("/api/referrals", input, {
    schema: referralClaimsResponse,
    errorMessage: "Unable to process the referral.",
    ...(signal ? { signal } : {}),
  });
