import "./HomeTournamentRaffle.css";
import "../../components/GameAnalysisBatchControl/GameAnalysisBatchControl.css";

import { faArrowUpRightFromSquare, faCheck, faTicket } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useRef, useState } from "react";

import {
  antiSpamOpen,
  tournamentRaffle as raffle,
  tournamentRaffleStatus,
} from "../../../shared/domain/tournamentRaffle";
import { useAuth } from "../../context/AuthContext";
import { postApi } from "../../lib/api/postApi";
import { appAssetPath } from "../../utils/appAssetPath";
import { getErrorMessage } from "../../utils/errors";

const coinArt = appAssetPath("/images/coins/gold-coin-stack-v2.png");
const request = (body: Record<string, unknown>, signal?: AbortSignal) =>
  postApi("/api/tournament-raffle", body, {
    schema: tournamentRaffleStatus,
    errorMessage: "Unable to load the raffle. Please try again.",
    ...(signal ? { signal } : {}),
  });

export const HomeTournamentRaffle = () => {
  const { isAuthenticated, isLoading, login, user } = useAuth();
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [liked, setLiked] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const queryKey = ["tournament-raffle", raffle.id, user?.username ?? "anonymous"];
  const status = useQuery({
    queryKey,
    queryFn: ({ signal }) => request({ action: "status" }, signal),
    enabled: !isLoading,
    staleTime: 30_000,
  });
  const entry = status.data?.result;
  const entries = entry?.entries ?? 0;
  const open = entry?.open ?? Date.now() < Date.parse(raffle.drawAt);
  const winners = entry?.winners ?? [];
  const submit = useMutation({
    mutationFn: () => request({ action: "enter", liked: true, registered }),
    onSuccess: (result) => {
      client.setQueryData(queryKey, result);
      setConfirmed(true);
    },
  });

  const showDialog = () => {
    setLiked(entries > 0);
    setRegistered(entries === 2);
    setConfirmed(false);
    submit.reset();
    dialog.current?.showModal();
  };

  const enter = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (liked && isAuthenticated && open && !submit.isPending) submit.mutate();
  };

  return (
    <section className="homeRaffle" aria-labelledby="home-raffle-title">
      <div className="homeRafflePrize">
        <img src={coinArt} alt="" />
        <div>
          <strong>{raffle.reward.toLocaleString()}</strong>
          <span>coins per winner</span>
        </div>
      </div>
      <div className="homeRaffleCopy" aria-live="polite">
        <h2 id="home-raffle-title">{raffle.title}</h2>
        {winners.length ? (
          <p className="homeRaffleWinners">
            <span>Winners</span>
            {winners.map((username) => (
              <Link key={username} to="/@/$username" params={{ username }}>
                {username}
              </Link>
            ))}
          </p>
        ) : !open ? (
          <p>
            {entry?.drawn
              ? "The raffle ended without any entries."
              : "Entries are closed. Winners will be announced here."}
          </p>
        ) : null}
        {open ? (
          <span className="homeRaffleDate">
            {raffle.winnerCount} winners &middot; December 27 (UTC)
          </span>
        ) : null}
      </div>
      {open ? (
        <div className="homeRaffleAction">
          <button
            className="homePrimaryCta"
            type="button"
            onClick={showDialog}
            disabled={isLoading || status.isLoading}
          >
            <FontAwesomeIcon icon={entries ? faCheck : faTicket} aria-hidden="true" />
            {entries ? `${entries} ${entries === 1 ? "entry" : "entries"}` : "Enter raffle"}
          </button>
          {entries ? <span>View or update entry</span> : <span>Free to enter</span>}
        </div>
      ) : (
        <Link
          className="homePrimaryCta homeRaffleBracket"
          to="/tournaments/$tournamentId"
          params={{ tournamentId: antiSpamOpen.id }}
        >
          View bracket
        </Link>
      )}
      <dialog
        className="gameAnalysisPurchaseDialog homeRaffleDialog"
        ref={dialog}
        aria-labelledby="raffle-dialog-title"
        onCancel={(event) => {
          if (submit.isPending) event.preventDefault();
        }}
      >
        <form onSubmit={enter}>
          <div>
            <h2 id="raffle-dialog-title">{confirmed ? "You're entered!" : "Enter the raffle"}</h2>
            <p>
              <img src={coinArt} className="gameAnalysisCoinIcon" alt="" />
              {raffle.reward} coins each · {raffle.winnerCount} winners · Dec 27 UTC
            </p>
          </div>
          {confirmed ? (
            <div className="homeRaffleConfirmation" role="status">
              <FontAwesomeIcon icon={faCheck} aria-hidden="true" />
              <strong>
                You have {entries} {entries === 1 ? "entry" : "entries"} in the draw.
              </strong>
            </div>
          ) : (
            <>
              <div className="homeRaffleSteps">
                <div className="homeRaffleStep">
                  <a href={raffle.rulesUrl} target="_blank" rel="noreferrer">
                    Like the tournament post <FontAwesomeIcon icon={faArrowUpRightFromSquare} />
                  </a>
                  <label>
                    <input
                      type="checkbox"
                      checked={liked}
                      required
                      disabled={submit.isPending}
                      onChange={(event) => setLiked(event.target.checked)}
                    />
                    I liked the post
                    <span>+1 entry</span>
                  </label>
                </div>
                <div className="homeRaffleStep">
                  <a href={raffle.registrationUrl} target="_blank" rel="noreferrer">
                    Register for the tournament <FontAwesomeIcon icon={faArrowUpRightFromSquare} />
                  </a>
                  <label>
                    <input
                      type="checkbox"
                      checked={registered}
                      disabled={submit.isPending}
                      onChange={(event) => setRegistered(event.target.checked)}
                    />
                    I registered for the tournament
                    <span>+1 entry</span>
                  </label>
                </div>
              </div>
              <div className="homeRaffleEntryCount" aria-live="polite">
                <FontAwesomeIcon icon={faTicket} aria-hidden="true" />
                <strong>{liked ? (registered ? 2 : 1) : 0} entries</strong>
              </div>
              {submit.error || status.error ? (
                <p className="gameAnalysisBatchError" role="alert">
                  {getErrorMessage(submit.error ?? status.error, "Unable to load the raffle.")}
                </p>
              ) : null}
            </>
          )}
          {confirmed ? (
            <button
              className="homePrimaryCta"
              type="button"
              onClick={() => dialog.current?.close()}
            >
              Done
            </button>
          ) : (
            <div className="gameAnalysisPurchaseActions">
              <button
                type="button"
                disabled={submit.isPending}
                onClick={() => dialog.current?.close()}
              >
                Cancel
              </button>
              {isAuthenticated ? (
                <button type="submit" disabled={!liked || submit.isPending || !open}>
                  {submit.isPending ? "Entering…" : entries ? "Confirm update" : "Confirm entry"}
                </button>
              ) : (
                <button type="button" onClick={() => void login("/")}>
                  Log in to enter
                </button>
              )}
            </div>
          )}
        </form>
      </dialog>
    </section>
  );
};
