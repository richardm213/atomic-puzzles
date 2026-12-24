import { faArrowUpRightFromSquare, faCopy, faUserPlus } from "@fortawesome/free-solid-svg-icons";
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
  const [copied, setCopied] = useState(false);
  const referralUrl = new URL(appAssetPath("/"), window.location.origin);
  if (user?.username) referralUrl.searchParams.set("ref", user.username);
  const copyReferralLink = async () => {
    try {
      await navigator.clipboard.writeText(referralUrl.toString());
      setCopied(true);
    } catch {
      setCopied(false);
      dialog.current?.querySelector<HTMLInputElement>("#personal-referral-link")?.select();
    }
  };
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
    setCopied(false);
    dialog.current?.showModal();
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (kind === "discord" && isAuthenticated && referred.trim() && !submit.isPending)
      submit.mutate();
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
          <FontAwesomeIcon icon={faUserPlus} aria-hidden="true" /> Refer a player
        </button>
        <span>Share your referral link</span>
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
            <h2 id="referral-dialog-title">Referral rewards</h2>
            <p>{REFERRAL_REWARD} coins for each completed referral</p>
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
                  setCopied(false);
                }}
              >
                <option value="site">Atomic Puzzles</option>
                <option value="discord">The House Discord</option>
              </select>
            </label>
            <div className="homeReferralRequirement">
              {kind === "site" ? (
                <span>
                  Share your link with a new player. You'll automatically receive 100 coins when
                  they sign in, attempt 10 different puzzles and submit one puzzle.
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
            {kind === "site" ? (
              isAuthenticated ? (
                <div className="homeReferralLink">
                  <label className="gameAnalysisSelectionField" htmlFor="personal-referral-link">
                    Your referral link
                    <input
                      id="personal-referral-link"
                      className="gameAnalysisSelectionInput"
                      value={referralUrl.toString()}
                      readOnly
                      onFocus={(event) => event.target.select()}
                    />
                  </label>
                  <button
                    type="button"
                    className="homePrimaryCta"
                    onClick={() => void copyReferralLink()}
                  >
                    <FontAwesomeIcon icon={faCopy} aria-hidden="true" />{" "}
                    {copied ? "Copied" : "Copy link"}
                  </button>
                </div>
              ) : null
            ) : (
              <>
                <label className="gameAnalysisSelectionField">
                  Referred member's Discord username or ID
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
              </>
            )}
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
            {isAuthenticated && kind === "discord" ? (
              <button type="submit" disabled={!referred.trim() || submit.isPending}>
                {submit.isPending ? "Submitting…" : "Submit referral"}
              </button>
            ) : !isAuthenticated ? (
              <button type="button" onClick={() => void login("/")}>
                Log in
              </button>
            ) : null}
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
                      {claim.kind === "site" && (
                        <small>
                          {Math.min(10, claim.attempted_puzzles ?? 0)}/10 puzzles ·{" "}
                          {claim.submitted_puzzle ? "Puzzle submitted" : "Submission pending"}
                        </small>
                      )}
                    </span>
                    <span className={`homeReferralStatus ${claim.status}`}>
                      {claim.status === "approved"
                        ? "100 coins earned"
                        : claim.status === "pending" && claim.via_link
                          ? "In progress"
                          : claim.status}
                    </span>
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
