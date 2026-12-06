import "../../components/GameAnalysisBatchControl/GameAnalysisBatchControl.css";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";

import {
  altCheckKindSchema,
  altCheckNamesSchema,
  altCheckRequestSchema,
} from "../../../shared/domain/altCheck";
import { ALT_CHECK_PRICE } from "../../../shared/domain/coins";
import { useAuth } from "../../context/AuthContext";
import { updateCachedCoinBalance } from "../../lib/coins/coinQueries";
import { requestAltCheck } from "../../lib/coins/coins";
import { appAssetPath } from "../../utils/appAssetPath";
import { getErrorMessage } from "../../utils/errors";
import { normalizeUsername } from "../../utils/playerNames";

export const HomeAltCheck = () => {
  const { isAuthenticated, isLoading, login, user } = useAuth();
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [names, setNames] = useState("");
  const [kind, setKind] = useState<(typeof altCheckKindSchema.options)[number]>("alts");
  const [aliasGroup, setAliasGroup] = useState("");
  const [reasoning, setReasoning] = useState("");
  const [validationError, setValidationError] = useState("");
  const [sent, setSent] = useState(0);
  const lastRequest = useRef<{ input: string; id: string } | null>(null);
  const accounts = names
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter(Boolean);
  const freeLink = kind === "link_alt";
  const total = ALT_CHECK_PRICE * accounts.length;
  const submit = useMutation({
    mutationFn: requestAltCheck,
    onSuccess: ({ balance }, request) => {
      if (request.kind !== "link_alt") {
        updateCachedCoinBalance(client, normalizeUsername(user?.username), balance);
      }
      lastRequest.current = null;
      setNames("");
      setAliasGroup("");
      setReasoning("");
      setSent(request.accounts.length);
      dialog.current?.close();
    },
  });

  const submitRequest = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submit.isPending || !isAuthenticated) return;
    setSent(0);
    submit.reset();
    const parsedNames = altCheckNamesSchema.safeParse(accounts);
    if (!parsedNames.success) {
      setValidationError(parsedNames.error.issues[0]?.message ?? "Check the account names.");
      return;
    }
    const group = kind === "alts" ? "" : aliasGroup.trim();
    const explanation = freeLink ? reasoning.trim() : "";
    const input = JSON.stringify([
      normalizeUsername(user?.username),
      kind,
      parsedNames.data,
      group,
      explanation,
    ]);
    const previous = lastRequest.current;
    const requestId = previous?.input === input ? previous.id : window.crypto.randomUUID();
    const request = altCheckRequestSchema.safeParse({
      action: "requestAltCheck",
      accounts: parsedNames.data,
      requestId,
      kind,
      aliasGroup: group,
      reasoning: explanation,
    });
    if (!request.success) {
      setValidationError(request.error.issues[0]?.message ?? "Check the request details.");
      return;
    }
    setValidationError("");
    lastRequest.current = { input, id: requestId };
    submit.mutate(request.data);
  };

  return (
    <div className="homeAltCheck">
      <button
        className="homeSecondaryCta"
        type="button"
        onClick={() => {
          setValidationError("");
          setSent(0);
          submit.reset();
          dialog.current?.showModal();
        }}
      >
        Request an alt check
      </button>
      {sent ? (
        <p role="status">
          Request sent for {sent} {sent === 1 ? "account" : "accounts"}.
        </p>
      ) : null}
      <dialog
        ref={dialog}
        className="gameAnalysisPurchaseDialog homeAltCheckDialog"
        aria-labelledby="home-alt-check-title"
        onCancel={(event) => {
          if (submit.isPending) event.preventDefault();
        }}
      >
        <form onSubmit={submitRequest}>
          <div>
            <h2 id="home-alt-check-title">Request an alt check?</h2>
            <p aria-live="polite">
              <img
                className="gameAnalysisCoinIcon"
                src={appAssetPath("/images/coins/gold-coin-stack-v2.png")}
                alt=""
              />
              {freeLink ? "Free" : `${total} Atomic ${total === 1 ? "Coin" : "Coins"}`}
            </p>
          </div>
          <label className="gameAnalysisSelectionField">
            Request type
            <select
              className="gameAnalysisSelectionInput"
              value={kind}
              disabled={submit.isPending}
              onChange={(event) => setKind(altCheckKindSchema.parse(event.target.value))}
            >
              <option value="alts">Alt accounts</option>
              <option value="alias_group">Membership in an alias group</option>
              <option value="link_alt">Link an alt (free)</option>
            </select>
          </label>
          <label className="gameAnalysisSelectionField">
            {freeLink ? "Alt account names" : "Account names"}
            <textarea
              className="gameAnalysisSelectionInput"
              rows={4}
              maxLength={2550}
              autoCapitalize="off"
              spellCheck={false}
              value={names}
              disabled={submit.isPending}
              aria-describedby="home-alt-check-instructions"
              onChange={(event) => setNames(event.target.value)}
            />
            <span className="gameAnalysisSelectionHint" id="home-alt-check-instructions">
              One account name per line.{freeLink ? "" : ` ${ALT_CHECK_PRICE} coins per name.`}
            </span>
          </label>
          {kind !== "alts" ? (
            <label className="gameAnalysisSelectionField">
              {freeLink ? "Main account" : "Suggested alias group (optional)"}
              <input
                className="gameAnalysisSelectionInput"
                maxLength={50}
                autoCapitalize="off"
                spellCheck={false}
                required={freeLink}
                value={aliasGroup}
                disabled={submit.isPending}
                onChange={(event) => setAliasGroup(event.target.value)}
              />
            </label>
          ) : null}
          {freeLink ? (
            <label className="gameAnalysisSelectionField">
              Why should these accounts be linked?
              <textarea
                className="gameAnalysisSelectionInput"
                rows={3}
                maxLength={1000}
                required
                disabled={submit.isPending}
                value={reasoning}
                onChange={(event) => setReasoning(event.target.value)}
              />
            </label>
          ) : null}
          {validationError || submit.error ? (
            <p className="gameAnalysisBatchError" role="alert">
              {validationError || getErrorMessage(submit.error, "Unable to submit the request.")}
            </p>
          ) : null}
          <div className="gameAnalysisPurchaseActions">
            <button
              type="button"
              disabled={submit.isPending}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            {isAuthenticated ? (
              <button type="submit" disabled={!accounts.length || submit.isPending}>
                {submit.isPending ? "Requesting…" : "Confirm"}
              </button>
            ) : (
              <button type="button" disabled={isLoading} onClick={() => void login("/")}>
                Sign in to submit
              </button>
            )}
          </div>
        </form>
      </dialog>
    </div>
  );
};
