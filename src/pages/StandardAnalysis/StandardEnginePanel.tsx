import { faAlignLeft, faArrowsRotate } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { Dispatch, SetStateAction } from "react";

import { AnalysisEngineHeader } from "../../components/AtomicDbEngine/AnalysisEngineHeader";
import { AnalysisEvaluationLine } from "../../components/AtomicDbEngine/AnalysisEvaluation";
import { useKeyboardShortcutSettings } from "../../context/AppSettings";
import { keyboardShortcutHint } from "../../lib/keyboardShortcuts";
import type { EngineCandidate } from "../../lib/practice/fairyStockfish";
import {
  type StandardAnalysisState,
  type StandardNetwork,
  standardNetworks,
} from "../../lib/standardAnalysis/stockfish";
import {
  type StandardEngineSettings,
  standardMaxThreads,
} from "../../lib/standardAnalysis/useStandardStockfish";
import { numberedSanLineFromUci } from "../../utils/chessNotation";
import { formatMateScore } from "../../utils/formatters";

export const standardEvaluation = (candidate: EngineCandidate | undefined, fen: string) => {
  if (!candidate) return { label: "", percent: 50 };
  const value = candidate.score * (fen.split(" ")[1] === "b" ? -1 : 1);
  if (candidate.scoreType === "mate") {
    return { label: formatMateScore(value), percent: value > 0 ? 100 : 0 };
  }
  const tenths = Math.round(Math.abs(value) / 10);
  const sign = tenths === 0 ? "" : value > 0 ? "+" : "-";
  return {
    label: `${sign}${(tenths / 10).toFixed(1)}`,
    percent: 100 / (1 + Math.exp(-0.00368208 * value)),
  };
};

type Props = {
  fen: string;
  evaluation: string;
  finished: boolean;
  threatMode: boolean;
  threatAvailable: boolean;
  onThreatModeChange: (enabled: boolean) => void;
  settings: StandardEngineSettings;
  setSettings: Dispatch<SetStateAction<StandardEngineSettings>>;
  analysis: StandardAnalysisState | null;
  retry: () => void;
  onFlip: () => void;
  notationInline: boolean;
  onToggleNotation: () => void;
  onPlayLine: (moves: string[]) => void;
  onHoverMove: (uci: string | null) => void;
};

export const StandardEnginePanel = ({
  fen,
  evaluation,
  finished,
  threatMode,
  threatAvailable,
  onThreatModeChange,
  settings,
  setSettings,
  analysis,
  retry,
  onFlip,
  notationInline,
  onToggleNotation,
  onPlayLine,
  onHoverMove,
}: Props) => {
  const keyboardShortcuts = useKeyboardShortcutSettings();
  const network = standardNetworks[settings.network];
  const candidates = analysis?.candidates ?? [];
  const change = (patch: Partial<StandardEngineSettings>) =>
    setSettings((current) => ({ ...current, ...patch }));
  return (
    <div className="analysisEngineBlock">
      <AnalysisEngineHeader
        enabled={settings.enabled}
        lineCount={settings.lineCount}
        onToggle={() => change({ enabled: !settings.enabled })}
        onLineCountChange={(lineCount) => change({ lineCount })}
        evaluation={settings.enabled ? evaluation : ""}
        source={
          finished
            ? "Game over"
            : `${threatMode ? "Threat · " : ""}${network.engine} · ${network.name} NNUE`
        }
      >
        {(closeSettings) => (
          <>
            <label className="standardEngineSelect">
              <span>Neural network</span>
              <select
                value={settings.network}
                onChange={(event) => change({ network: event.target.value as StandardNetwork })}
              >
                {Object.entries(standardNetworks).map(([value, option]) => (
                  <option key={value} value={value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="atomicDbLinesSetting">
              <span>Threads</span>
              <output>{settings.threads}</output>
              <input
                type="range"
                min={1}
                max={standardMaxThreads()}
                value={settings.threads}
                aria-label="Threads"
                onChange={(event) => change({ threads: event.target.valueAsNumber })}
              />
            </label>
            <label className="standardEngineSelect">
              <span>Hash memory</span>
              <select
                value={settings.hashMiB}
                onChange={(event) => change({ hashMiB: Number(event.target.value) })}
              >
                {[16, 32, 64, 128, 256, 512].map((size) => (
                  <option key={size} value={size}>
                    {size} MB
                  </option>
                ))}
              </select>
            </label>
            <label className="standardEngineSelect">
              <span>Search time</span>
              <select
                value={settings.seconds}
                onChange={(event) => change({ seconds: Number(event.target.value) })}
              >
                {[5, 15, 30, 60, 120, 0].map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {seconds ? `${seconds} seconds` : "Unlimited"}
                  </option>
                ))}
              </select>
            </label>
            <label className="atomicDbFollowUpSetting">
              <span>Threat mode</span>
              <span className="atomicDbSettingShortcut" aria-hidden="true">
                {keyboardShortcutHint(keyboardShortcuts, "toggleThreat")}
              </span>
              <input
                type="checkbox"
                checked={threatMode}
                disabled={!threatAvailable}
                onChange={(event) => onThreatModeChange(event.target.checked)}
              />
            </label>
            <button type="button" className="atomicDbSettingsAction" onClick={onToggleNotation}>
              <FontAwesomeIcon icon={faAlignLeft} aria-hidden="true" />
              <span>Move notation</span>
              <span className="atomicDbSettingsActionValue">
                {notationInline ? "Inline" : "Rows"}
              </span>
            </button>
            <button
              type="button"
              className="atomicDbSettingsAction"
              onClick={() => {
                onFlip();
                closeSettings();
              }}
            >
              <FontAwesomeIcon icon={faArrowsRotate} aria-hidden="true" />
              <span>Flip board</span>
            </button>
          </>
        )}
      </AnalysisEngineHeader>
      {settings.enabled && !finished ? (
        <section
          className="atomicDbEngine"
          aria-label="Position analysis lines"
          onPointerLeave={() => onHoverMove(null)}
        >
          <div
            className="atomicDbEngineBody"
            aria-busy={analysis?.status !== "ready" && analysis?.status !== "error"}
          >
            {analysis?.status === "error" ? (
              <div className="standardEngineError" role="alert">
                <span>{analysis.error}</span>
                <button type="button" onClick={retry}>
                  Retry
                </button>
              </div>
            ) : (
              <ol className="atomicDbEngineLines">
                {Array.from({ length: settings.lineCount }, (_, index) => {
                  const candidate = candidates[index];
                  if (!candidate)
                    return (
                      <li key={index} className="atomicDbEngineLine">
                        {index === 0 ? (
                          <span className="atomicDbEngineState">Loading analysis…</span>
                        ) : null}
                      </li>
                    );
                  const moves = candidate.principalVariation ?? [candidate.move];
                  const tokens = numberedSanLineFromUci(fen, moves.slice(0, 12), "chess");
                  const { label } = standardEvaluation(candidate, fen);
                  return (
                    <AnalysisEvaluationLine
                      key={candidate.move}
                      evaluation={label}
                      mate={candidate.scoreType === "mate"}
                      label={`Evaluation ${label}, depth ${candidate.depth}, line ${tokens.map((token) => token.value).join(" ")}`}
                      depth={`depth ${candidate.depth ?? 0}`}
                    >
                      {tokens.map((token, tokenIndex) =>
                        token.type === "moveNumber" ? (
                          <span className="atomicDbEngineMoveNumber" key={tokenIndex}>
                            {token.value}
                          </span>
                        ) : (
                          <button
                            key={tokenIndex}
                            type="button"
                            className={`atomicDbEngineMoveButton ${token.ply === 0 ? "first" : ""}`}
                            disabled={threatMode}
                            aria-label={`Play variation through ${token.value}`}
                            onPointerEnter={() =>
                              onHoverMove(!threatMode && token.ply === 0 ? candidate.move : null)
                            }
                            onPointerLeave={() => onHoverMove(null)}
                            onClick={() => onPlayLine(moves.slice(0, token.ply + 1))}
                          >
                            {token.value}
                          </button>
                        ),
                      )}
                    </AnalysisEvaluationLine>
                  );
                })}
              </ol>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
};
