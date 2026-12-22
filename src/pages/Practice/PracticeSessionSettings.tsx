import { normalizeClockValue, type OpponentMode } from "./usePracticeSettings";

type Props = {
  opponentMode: OpponentMode;
  clockEnabled: boolean;
  clockMinutes: number;
  clockIncrementSeconds: number;
  onModeChange: (mode: OpponentMode) => void;
  onClockEnabledChange: (enabled: boolean) => void;
  onMinutesChange: (minutes: number) => void;
  onIncrementChange: (seconds: number) => void;
};

export const PracticeSessionSettings = ({
  opponentMode,
  clockEnabled,
  clockMinutes,
  clockIncrementSeconds,
  onModeChange,
  onClockEnabledChange,
  onMinutesChange,
  onIncrementChange,
}: Props) => (
  <>
    <div className="practiceSettingGroup">
      <span>Move choice</span>
      <div className="practiceModeGrid" role="group" aria-label="Database move selection">
        <button
          type="button"
          className={opponentMode === "frequency" ? "active" : ""}
          aria-pressed={opponentMode === "frequency"}
          onClick={() => onModeChange("frequency")}
        >
          Frequency
        </button>
        <button
          type="button"
          className={opponentMode === "random" ? "active" : ""}
          aria-pressed={opponentMode === "random"}
          onClick={() => onModeChange("random")}
        >
          Random
        </button>
        <button
          type="button"
          className={opponentMode === "popular" ? "active" : ""}
          aria-pressed={opponentMode === "popular"}
          onClick={() => onModeChange("popular")}
        >
          Popular
        </button>
      </div>
    </div>

    <label className="practiceCheckbox">
      <span>Enable clock</span>
      <input
        type="checkbox"
        checked={clockEnabled}
        onChange={(event) => onClockEnabledChange(event.target.checked)}
      />
    </label>

    {clockEnabled ? (
      <div className="practiceSettingGroup">
        <div className="practiceTimeControl" aria-label="Practice time control">
          <label>
            <span>Minutes</span>
            <input
              type="number"
              min="0"
              max="180"
              step="1"
              value={clockMinutes}
              onChange={(event) => {
                const nextMinutes = normalizeClockValue(event.target.value, 0, 180);
                onMinutesChange(nextMinutes);
              }}
            />
          </label>
          <span aria-hidden="true">+</span>
          <label>
            <span>Increment</span>
            <input
              type="number"
              min="0"
              max="60"
              step="1"
              value={clockIncrementSeconds}
              onChange={(event) =>
                onIncrementChange(normalizeClockValue(event.target.value, 0, 60))
              }
            />
          </label>
        </div>
      </div>
    ) : null}
  </>
);
