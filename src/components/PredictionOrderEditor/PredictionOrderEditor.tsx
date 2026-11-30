import "./PredictionOrderEditor.css";

import { faTrash, faXmark } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { useAuth } from "../../context/AuthContext";
import { coinNetWorth } from "../../lib/coins/coinDisplay";
import { coinSummaryQueryOptions } from "../../lib/coins/coinQueries";
import {
  amendPredictionOrder,
  cancelPredictionOrder,
  isPredictionOrderQuantity,
  isPredictionPrice,
  MAX_PREDICTION_ORDER_QUANTITY,
  PREDICTION_ORDER_NET_WORTH_MESSAGE,
  predictionDisplayedOrderPrice,
  type PredictionOrder,
  predictionOrderExceedsNetWorth,
  type PredictionOrderMutationResult,
  type PredictionOutcome,
} from "../../lib/predictionMarkets/predictionMarkets";
import { getErrorMessage } from "../../utils/errors";

export const PredictionOrderEditor = ({
  marketId,
  outcome,
  orders,
  onClose,
  onUpdated,
}: {
  marketId: string;
  outcome: PredictionOutcome;
  orders: PredictionOrder[];
  onClose: () => void;
  onUpdated: (result: PredictionOrderMutationResult) => Promise<unknown> | unknown;
}) => {
  const { isAuthenticated, user } = useAuth();
  const { data: coinSummary } = useQuery({
    ...coinSummaryQueryOptions(user?.username ?? "anonymous"),
    enabled: isAuthenticated,
  });
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedOrderId, setSelectedOrderId] = useState(orders[0]?.id ?? 0);
  const selectedOrder = useMemo(
    () => orders.find((order) => order.id === selectedOrderId) ?? orders[0],
    [orders, selectedOrderId],
  );
  const [quantityInput, setQuantityInput] = useState("");
  const [priceInput, setPriceInput] = useState("");

  useEffect(() => {
    if (!selectedOrder) return;
    setQuantityInput(String(selectedOrder.remainingQuantity));
    setPriceInput(String(predictionDisplayedOrderPrice(selectedOrder, outcome)));
  }, [outcome, selectedOrder]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const finish = (result: PredictionOrderMutationResult) => {
    onClose();
    void onUpdated(result);
  };
  const amendMutation = useMutation({
    mutationFn: amendPredictionOrder,
    onSuccess: finish,
  });
  const cancelMutation = useMutation({
    mutationFn: (orderId: number) => cancelPredictionOrder(marketId, orderId),
    onSuccess: finish,
  });
  const pending = amendMutation.isPending || cancelMutation.isPending;
  const quantity = Number(quantityInput);
  const displayedPrice = Number(priceInput);
  const valid = isPredictionOrderQuantity(quantity) && isPredictionPrice(displayedPrice);
  const priceCents = selectedOrder?.outcome === outcome ? displayedPrice : 100 - displayedPrice;
  const exceedsNetWorth =
    valid && predictionOrderExceedsNetWorth(priceCents, quantity, coinNetWorth(coinSummary));
  const mutationError = amendMutation.error ?? cancelMutation.error;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedOrder || !valid || exceedsNetWorth || pending) return;
    amendMutation.mutate({
      marketId,
      orderId: selectedOrder.id,
      quantity,
      priceCents,
    });
  };

  if (!selectedOrder) return null;

  return (
    <dialog
      ref={dialogRef}
      className="predictionOrderEditorBackdrop"
      data-dialog-backdrop
      aria-labelledby="prediction-order-editor-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <section className="predictionOrderEditor">
        <div className="predictionOrderEditorHeader">
          <h2 id="prediction-order-editor-title">Edit order</h2>
          <button type="button" aria-label="Close order editor" onClick={onClose}>
            <FontAwesomeIcon icon={faXmark} />
          </button>
        </div>
        <form onSubmit={submit}>
          {orders.length > 1 ? (
            <label>
              Order
              <select
                value={selectedOrder.id}
                onChange={(event) => setSelectedOrderId(Number(event.target.value))}
                disabled={pending}
              >
                {orders.map((order) => (
                  <option value={order.id} key={order.id}>
                    {order.remainingQuantity.toLocaleString()} contracts · {order.side}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            Contracts
            <input
              type="number"
              min="1"
              max={MAX_PREDICTION_ORDER_QUANTITY}
              step="1"
              inputMode="numeric"
              value={quantityInput}
              onChange={(event) => setQuantityInput(event.target.value)}
              disabled={pending}
              autoFocus
            />
          </label>
          <label>
            Limit price
            <span className="predictionOrderEditorPrice">
              <input
                type="number"
                min="1"
                max="99"
                step="1"
                inputMode="numeric"
                value={priceInput}
                onChange={(event) => setPriceInput(event.target.value)}
                disabled={pending}
              />
              <span aria-hidden="true">¢</span>
            </span>
          </label>
          {exceedsNetWorth || mutationError ? (
            <p className="predictionOrderEditorError" role="alert">
              {exceedsNetWorth
                ? PREDICTION_ORDER_NET_WORTH_MESSAGE
                : getErrorMessage(mutationError, "Unable to update order.")}
            </p>
          ) : null}
          <div className="predictionOrderEditorActions">
            <button
              type="button"
              className="predictionOrderEditorDelete"
              disabled={pending}
              onClick={() => cancelMutation.mutate(selectedOrder.id)}
            >
              <FontAwesomeIcon icon={faTrash} />
              Delete order
            </button>
            <button
              type="submit"
              className="predictionOrderEditorSave"
              disabled={!valid || exceedsNetWorth || pending}
            >
              {amendMutation.isPending ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </section>
    </dialog>
  );
};
