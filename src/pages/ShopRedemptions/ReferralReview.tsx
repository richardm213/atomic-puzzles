import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  REFERRAL_REWARD,
  type ReferralClaim,
  referralKindLabel,
} from "../../../shared/domain/referrals";
import { PlayerLink } from "../../components/PlayerLink/PlayerLink";
import { referralApi } from "../../lib/coins/referrals";
import { getErrorMessage } from "../../utils/errors";
import { formatLocalDateTime } from "../../utils/formatters";

const queryKey = ["admin-referrals"];

const eligible = (claim: ReferralClaim) =>
  claim.kind === "discord" ||
  ((claim.attempted_puzzles ?? 0) >= 10 && claim.submitted_puzzle === true);

export const ReferralReview = () => {
  const client = useQueryClient();
  const [showReviewed, setShowReviewed] = useState(false);
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => referralApi({ action: "adminList" }, signal),
  });
  const review = useMutation({
    mutationFn: ({ id, approved }: { id: number; approved: boolean }) =>
      referralApi({ action: "review", id, approved }),
    onSuccess: (data) => client.setQueryData(queryKey, data),
  });
  const claims = query.data?.claims ?? [];
  const pending = claims.filter((claim) => claim.status === "pending" && !claim.via_link);
  const visible = showReviewed ? claims : pending;
  const process = (claim: ReferralClaim, approved: boolean) => {
    if (
      approved &&
      claim.kind === "discord" &&
      !window.confirm(
        `Confirm ${claim.referred} joined through this referral and actively chatted on several different days.`,
      )
    )
      return;
    review.mutate({ id: claim.id, approved });
  };
  return (
    <section className="panel shopRedemptionsPanel">
      <header className="shopRedemptionsHeader">
        <h2 style={{ margin: 0 }}>Referral claims</h2>
        <span>{pending.length} pending</span>
      </header>
      <div className="shopRedemptionFilters">
        <button
          type="button"
          className={!showReviewed ? "active" : ""}
          aria-pressed={!showReviewed}
          onClick={() => setShowReviewed(false)}
        >
          Pending
        </button>
        <button
          type="button"
          className={showReviewed ? "active" : ""}
          aria-pressed={showReviewed}
          onClick={() => setShowReviewed(true)}
        >
          All
        </button>
      </div>
      {query.error || review.error ? (
        <p className="shopRedemptionsError" role="alert">
          {getErrorMessage(query.error ?? review.error, "Unable to review referrals.")}
        </p>
      ) : null}
      {query.isLoading ? (
        <p className="shopRedemptionsState">Loading referrals…</p>
      ) : visible.length === 0 ? (
        <p className="shopRedemptionsState">No {showReviewed ? "" : "pending "}referrals.</p>
      ) : (
        <ol className="shopRedemptionList">
          {visible.map((claim) => (
            <li key={claim.id}>
              <div className="shopRedemptionTopline">
                <div>
                  <strong>{referralKindLabel(claim.kind)} referral</strong>
                  <PlayerLink username={claim.referrer}>{claim.referrer}</PlayerLink>
                </div>
                <span className="shopRedemptionStatus">
                  {claim.status === "pending" && claim.via_link ? "In progress" : claim.status}
                </span>
              </div>
              <dl className="shopRedemptionDetails">
                <div>
                  <dt>Referred</dt>
                  <dd>
                    {claim.kind === "site" ? (
                      <PlayerLink username={claim.referred}>{claim.referred}</PlayerLink>
                    ) : (
                      claim.referred
                    )}
                  </dd>
                </div>
                {claim.kind === "site" ? (
                  <div>
                    <dt>Progress</dt>
                    <dd>
                      {claim.attempted_puzzles ?? 0}/10 puzzles ·
                      {claim.submitted_puzzle ? "Submission found" : "No submission yet"}
                    </dd>
                  </div>
                ) : (
                  <div>
                    <dt>Verify</dt>
                    <dd>New member, active chat on several different days</dd>
                  </div>
                )}
                {claim.details ? (
                  <div>
                    <dt>Details</dt>
                    <dd>{claim.details}</dd>
                  </div>
                ) : null}
              </dl>
              <div className="shopRedemptionMeta">
                <span>{REFERRAL_REWARD} coins</span>
                <time dateTime={claim.created_at}>{formatLocalDateTime(claim.created_at)}</time>
              </div>
              {claim.status === "pending" && !claim.via_link ? (
                <div className="shopRedemptionActions">
                  <button
                    type="button"
                    disabled={review.isPending}
                    onClick={() => process(claim, false)}
                  >
                    Reject
                  </button>
                  <button
                    className="fulfill"
                    type="button"
                    disabled={review.isPending || !eligible(claim)}
                    onClick={() => process(claim, true)}
                  >
                    Approve &amp; pay {REFERRAL_REWARD}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
