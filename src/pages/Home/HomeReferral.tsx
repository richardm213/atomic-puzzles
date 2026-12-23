import { faArrowUpRightFromSquare, faUserPlus } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";

import {
  HOUSE_DISCORD_INVITE,
  REFERRAL_REWARD,
  type ReferralKind,
  referralKind,
  referralKindLabel,
} from "../../../shared/domain/referrals";
import { useAuth } from "../../context/AuthContext";
import { referralApi } from "../../lib/coins/referrals";
import { appAssetPath } from "../../utils/appAssetPath";
import { getErrorMessage } from "../../utils/errors";

export const HomeReferral = () => {
  const { isLoading, isAuthenticated, user, login } = useAuth();
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible, setVisible] = useState(false);
  const [kind, setKind] = useState<ReferralKind>("site");
  const [referred, setReferred] = useState("");
  const [details, setDetails] = useState("");
  const queryKey = ["referrals", user?.username];
  const claims = useQuery({
    queryKey,
    queryFn: ({ signal }) => referralApi({ action: "list" }, signal),
    enabled: visible && isAuthenticated,
  });
  const submit = useMutation({
    mutationFn: () =>
      referralApi({ action: "submit", kind, referred: referred.trim(), details: details.trim() }),
    onSuccess: (data) => {
      client.setQueryData(queryKey, data);
      setReferred("");
      setDetails("");
    },
  });
  const showDialog = () => {
    setVisible(true);
    submit.reset();
    dialog.current?.showModal();
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isAuthenticated && referred.trim() && !submit.isPending) submit.mutate();
  };

  return (
    <section className="homeRaffle homeReferral" aria-labelledby="home-referral-title">
      <div className="homeRaffleCopy">
        <h2 id="home-referral-title">Referral rewards</h2>
        <span className="homeRaffleDate">Atomic Puzzles or The House Discord</span>
      </div>
      <div className="homeRafflePrize">
        <img src={appAssetPath("/images/coins/gold-coin-stack-v2.png")} alt="" />
        <div>
          <strong>{REFERRAL_REWARD}</strong>
          <span>coins per referral</span>
        </div>
      </div>
      <div className="homeRaffleAction">
        <button className="homePrimaryCta" type="button" disabled={isLoading} onClick={showDialog}>
          <FontAwesomeIcon icon={faUserPlus} aria-hidden="true" /> Claim referral
        </button>
        <span>Manual approval</span>
      </div>
      <dialog
        ref={dialog}
        className="gameAnalysisPurchaseDialog homeRaffleDialog homeReferralDialog"
        aria-labelledby="referral-dialog-title"
        onClose={() => setVisible(false)}
        onCancel={(event) => {
          if (submit.isPending) event.preventDefault();
        }}
      >
        <form onSubmit={onSubmit}>
          <div>
            <h2 id="referral-dialog-title">Claim referral rewards</h2>
            <p>{REFERRAL_REWARD} coins for each approved referral</p>
          </div>
          <div className="homeRaffleSteps">
            <label className="gameAnalysisSelectionField">
              Referral type
              <select
                className="gameAnalysisSelectionInput"
                value={kind}
                disabled={submit.isPending}
                onChange={(event) => {
                  setKind(referralKind.parse(event.target.value));
                  setReferred("");
                  submit.reset();
                }}
              >
                <option value="site">Atomic Puzzles</option>
                <option value="discord">The House Discord</option>
              </select>
            </label>
            <div className="homeReferralRequirement">
              {kind === "site" ? (
                <span>
                  Refer a new player who attempts at least 10 different puzzles and submits at least
                  one puzzle.
                </span>
              ) : (
                <>
                  <a href={HOUSE_DISCORD_INVITE} target="_blank" rel="noreferrer">
                    The House Discord <FontAwesomeIcon icon={faArrowUpRightFromSquare} />
                  </a>
                  <span>Refer a new member who actively chats on several different days.</span>
                </>
              )}
            </div>
            <label className="gameAnalysisSelectionField">
              {kind === "site"
                ? "Referred player's Lichess username"
                : "Referred member's Discord username or ID"}
              <input
                className="gameAnalysisSelectionInput"
                value={referred}
                required
                maxLength={100}
                disabled={submit.isPending}
                autoCapitalize="off"
                spellCheck={false}
                onChange={(event) => setReferred(event.target.value)}
              />
            </label>
            <label className="gameAnalysisSelectionField">
              Additional details (optional)
              <textarea
                rows={2}
                className="gameAnalysisSelectionInput"
                value={details}
                maxLength={1000}
                disabled={submit.isPending}
                onChange={(event) => setDetails(event.target.value)}
              />
            </label>
          </div>
          {submit.isSuccess ? (
            <div className="homeRaffleConfirmation" role="status">
              Referral submitted for review.
            </div>
          ) : null}
          {submit.error || claims.error ? (
            <p className="gameAnalysisBatchError" role="alert">
              {getErrorMessage(submit.error ?? claims.error, "Unable to load referrals.")}
            </p>
          ) : null}
          <div className="gameAnalysisPurchaseActions">
            <button
              type="button"
              disabled={submit.isPending}
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
            {isAuthenticated ? (
              <button type="submit" disabled={!referred.trim() || submit.isPending}>
                {submit.isPending ? "Submitting…" : "Submit referral"}
              </button>
            ) : (
              <button type="button" onClick={() => void login("/")}>
                Log in to claim
              </button>
            )}
          </div>
          {claims.data?.claims.length ? (
            <div className="homeReferralHistory">
              <h3>Your referrals</h3>
              <ul>
                {claims.data.claims.map((claim) => (
                  <li key={claim.id}>
                    <span>
                      <strong>{claim.referred}</strong>
                      <small>{referralKindLabel(claim.kind)}</small>
                    </span>
                    <span className={`homeReferralStatus ${claim.status}`}>{claim.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </form>
      </dialog>
    </section>
  );
};
