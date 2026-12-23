import { PredictionMarketExplainer } from "../PredictionMarketExplainer/PredictionMarketExplainer";

export const PredictionFeeInfo = ({ feeCoins }: { feeCoins: number }) => (
  <PredictionMarketExplainer
    compact
    label="Estimated trading fee"
    text={`Estimated fee: ${feeCoins.toLocaleString(undefined, { maximumFractionDigits: 6 })} coins. Only immediately filled contracts incur a fee.`}
  />
);
