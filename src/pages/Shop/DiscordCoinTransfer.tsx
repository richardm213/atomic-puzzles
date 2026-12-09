import { faDiscord } from "@fortawesome/free-brands-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState, type FormEvent } from "react";
import { z } from "zod";

import { ApiError, postApi } from "../../lib/api/postApi";
import { coinQueryKeys, updateCachedCoinBalance } from "../../lib/coins/coinQueries";
import { formatCoinBalance } from "../../lib/coins/coinDisplay";
import { getErrorMessage } from "../../utils/errors";

const endpoint = "/api/discord-coins";
const statusSchema = z.object({ linked: z.boolean(), available: z.boolean() });
const receiptSchema = z.object({ balance: z.number(), delivered: z.boolean() });
const requestSchema = z.object({
  id: z.string().uuid(),
  amount: z.number().int().min(1).max(2_147_483_647),
});
type TransferRequest = z.infer<typeof requestSchema>;

function recoverRequest(key: string): TransferRequest | null {
  try {
    const result = requestSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null"));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function DiscordCoinTransfer({
  username,
  balance,
  disabled,
}: {
  username: string;
  balance: number;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const queryClient = useQueryClient();
  const recoveryKey = `discord-coin-transfer:${username}`;
  const [opened, setOpened] = useState(false);
  const [request, setRequest] = useState(() => recoverRequest(recoveryKey));
  const [amount, setAmount] = useState(() => request?.amount.toString() ?? "");
  const [confirmation, setConfirmation] = useState("");
  const locked = useRef(false);
  const status = useQuery({
    queryKey: ["discord-coin-status", username],
    queryFn: () =>
      postApi(
        endpoint,
        { action: "status" },
        {
          schema: statusSchema,
          errorMessage: "Unable to check your Discord link.",
        },
      ),
    enabled: opened,
    retry: false,
  });
  function remember(next: TransferRequest | null) {
    setRequest(next);
    try {
      if (next) sessionStorage.setItem(recoveryKey, JSON.stringify(next));
      else sessionStorage.removeItem(recoveryKey);
    } catch {
      // The open page still keeps the request ID when storage is unavailable.
    }
  }
  const transfer = useMutation({
    mutationFn: (input: TransferRequest) =>
      postApi(
        endpoint,
        { action: "convert", ...input },
        {
          schema: receiptSchema,
          errorMessage: "Unable to send coins to Discord.",
        },
      ),
    onSuccess: (result, input) => {
      remember(null);
      setAmount("");
      const count = input.amount.toLocaleString();
      setConfirmation(
        result.delivered ? `Sent ${count} coins to Discord.` : `Queued ${count} coins for Discord.`,
      );
      updateCachedCoinBalance(queryClient, username, result.balance);
      void queryClient.invalidateQueries({ queryKey: coinQueryKeys.rankings });
      void queryClient.invalidateQueries({ queryKey: ["coins", "transactions"] });
      dialog.current?.close();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) remember(null);
    },
    onSettled: () => {
      locked.current = false;
    },
  });
  const limit = Math.min(Math.floor(balance), 2_147_483_647);
  const validAmount = /^\d+$/.test(amount) && Number(amount) > 0 && Number(amount) <= limit;
  const canSend = Boolean(request || (status.data?.available && validAmount));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || !canSend || locked.current) return;
    locked.current = true;
    const next = request ?? { id: crypto.randomUUID(), amount: Number(amount) };
    remember(next);
    transfer.mutate(next);
  }

  return (
    <>
      <article className="shopItem">
        <div className="shopItemTopRow">
          <div className="shopItemArt" aria-hidden="true">
            <FontAwesomeIcon icon={faDiscord} />
          </div>
          <span className="shopItemPrice">1:1</span>
        </div>
        <div className="shopItemCopy">
          <h3>Send coins to Discord</h3>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setConfirmation("");
            setOpened(true);
            dialog.current?.showModal();
          }}
        >
          Choose amount
        </button>
        {confirmation && (
          <p className="discordTransferNotice" role="status">
            {confirmation}
          </p>
        )}
      </article>
      <dialog
        ref={dialog}
        className="redeemDialog"
        aria-labelledby={headingId}
        onClose={() => setOpened(false)}
        onCancel={(event) => {
          if (locked.current) event.preventDefault();
        }}
      >
        <form className="redeemDialogContent" onSubmit={submit}>
          <div className="redeemDialogCopy">
            <h2 id={headingId}>Send coins to Discord</h2>
            <p>Each site coin becomes one Discord game coin.</p>
            {status.isPending && opened && <p role="status">Checking your Discord link…</p>}
            {status.isError && (
              <p role="alert">
                {getErrorMessage(status.error, "Unable to check your Discord link.")}
              </p>
            )}
            {status.data && !status.data.linked && (
              <p>Ask an admin to link your Discord account first.</p>
            )}
            {status.data?.linked && !status.data.available && (
              <p>The bot is offline. Try again when it’s back.</p>
            )}
            {request && !transfer.isPending && (
              <p>Retrying a pending transfer won’t charge you twice.</p>
            )}
            {transfer.isError && (
              <p className="redeemDialogError" role="alert">
                {getErrorMessage(transfer.error, "Unable to send coins.")}
              </p>
            )}
          </div>
          <label className="discordTransferAmount">
            Coins to send
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={Math.max(1, limit)}
              step={1}
              value={amount}
              disabled={Boolean(request) || !status.data?.available}
              onChange={(event) => setAmount(event.target.value)}
            />
            <small>{formatCoinBalance(balance)} site coins available</small>
          </label>
          <div className="redeemDialogActions">
            <button
              type="button"
              className="redeemDialogCancel"
              disabled={transfer.isPending}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="redeemDialogConfirm"
              disabled={!canSend || transfer.isPending || disabled}
            >
              {transfer.isPending ? "Sending…" : request ? "Retry transfer" : "Send coins"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
