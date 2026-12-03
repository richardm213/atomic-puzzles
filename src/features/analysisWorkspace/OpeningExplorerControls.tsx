import { faArrowsRotate, faBookOpen, faXmark } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useId } from "react";

import { OpeningExplorerCompactHeader } from "./OpeningExplorerPanel";

export type ExplorerScope = "general" | "player";
export type ExplorerSpeed = "bullet" | "blitz" | "hyperbullet";
export type ExplorerNameTarget = "player" | "opponent";
export const SPEED_FILTERS = [
  { key: "hyperbullet", label: "Hyper", value: 2 },
  { key: "bullet", label: "Bullet", value: 0 },
  { key: "blitz", label: "Blitz", value: 1 },
] as const;
export const DEFAULT_PLAYER_START_DATE = "2025-01";
export const PLAYER_MIN_RATING = 1700;
export const MAX_EXPLORER_RATING = 2200;
const PLAYER_RATING_STEP = 50;

export const DEFAULT_EXPLORER_FILTERS = {
  explorerScope: "general" as ExplorerScope,
  playerColor: "white" as "white" | "black",
  selectedSpeeds: ["bullet", "blitz", "hyperbullet"] as ExplorerSpeed[],
  minRating: PLAYER_MIN_RATING,
  generalStartDate: "",
  playerStartDate: DEFAULT_PLAYER_START_DATE,
  endDate: "",
  username: "",
  opponent: "",
  showPerformance: false,
};

export type ExplorerFilters = typeof DEFAULT_EXPLORER_FILTERS;

const SpeedFilterIcon = ({ speed }: { speed: ExplorerSpeed }) => {
  if (speed === "bullet") {
    return (
      <svg
        className="analysisSpeedIcon bullet"
        viewBox="0 0 44 28"
        aria-hidden="true"
        focusable="false"
      >
        <path className="speedLines" d="M4 8.2h8M1.5 14h9.5M4 19.8h8" />
        <path
          className="bulletBody"
          d="M15.1 6.2c3.5-1.7 8.9-1.8 14.4.4 5.2 2.1 9.2 5.7 11.1 7.4-1.9 1.7-5.9 5.3-11.1 7.4-5.5 2.2-10.9 2.1-14.4.4-1.1-4.8-1.1-10.8 0-15.6Z"
        />
        <path
          className="bulletDetail"
          d="M16.7 7.7c5.2-1.1 12.9.4 20.1 6.3-7.2 5.9-14.9 7.4-20.1 6.3"
        />
      </svg>
    );
  }

  if (speed === "blitz") {
    return (
      <svg
        className="analysisSpeedIcon blitz"
        viewBox="0 0 32 32"
        aria-hidden="true"
        focusable="false"
      >
        <path
          className="flameBody"
          d="M18.1 2.4c2.8 5.1 1 8.1-1.5 10.4 3.7-1.1 5.7-4 5.4-8.4 4.2 3.5 6.3 7.8 6.3 12.4 0 7.1-5.1 12.4-12.3 12.4-7.1 0-12.3-4.8-12.3-11.4 0-4.9 2.7-8.3 6.2-11.1 2.7-2.1 5.8-3.7 8.2-4.3Z"
        />
        <path
          className="cutout"
          d="M16.4 17.3c2.2 1.6 3.4 3.5 3.4 5.5 0 3-2.1 5.1-5.2 5.1-2.9 0-5.1-2-5.1-4.9 0-2 1.2-3.5 3-4.8.5 1.7 1.7 2.9 3.4 3.4-.2-1.6 0-2.9.5-4.3Z"
        />
      </svg>
    );
  }

  return (
    <svg
      className="analysisSpeedIcon hyper"
      viewBox="0 0 36 28"
      aria-hidden="true"
      focusable="false"
    >
      <path
        className="hyperBoltSecondary"
        d="M7.8 2.8h11.4l-6.1 8.4h7.4L5.7 25.2l3.5-10.5H2.8L7.8 2.8Z"
      />
      <path
        className="hyperBoltPrimary"
        d="M20 1.7h12.8l-7 9.5h8.4L16.8 26.5l4.1-11.8h-7.2L20 1.7Z"
      />
    </svg>
  );
};

export const OpeningExplorerControls = ({
  settings,
  filtersOpen,
  setFiltersOpen,
  updateExplorerSettings,
  openUsernamePicker,
  showPlayerExplorer,
  switchPlayerColor,
}: {
  settings: ExplorerFilters;
  filtersOpen: boolean;
  setFiltersOpen: (open: boolean) => void;
  updateExplorerSettings: (patch: Partial<ExplorerFilters>) => void;
  openUsernamePicker: (target: ExplorerNameTarget) => void;
  showPlayerExplorer: () => void;
  switchPlayerColor: () => void;
}) => {
  const controlsId = useId();
  const {
    explorerScope,
    playerColor,
    selectedSpeeds,
    minRating: playerRatingValue,
    generalStartDate,
    playerStartDate,
    endDate,
    username,
    opponent,
    showPerformance,
  } = settings;
  const activeStartDate = explorerScope === "player" ? playerStartDate : generalStartDate;
  const toggleSpeed = (speed: ExplorerSpeed) => {
    const speeds = selectedSpeeds.includes(speed)
      ? selectedSpeeds.filter((value) => value !== speed)
      : [...selectedSpeeds, speed];
    if (speeds.length) updateExplorerSettings({ selectedSpeeds: speeds });
  };
  return (
    <>
      <OpeningExplorerCompactHeader
        controlsId={controlsId}
        settingsOpen={filtersOpen}
        onSettingsToggle={() => setFiltersOpen(!filtersOpen)}
      >
        <button
          type="button"
          role="tab"
          className={explorerScope === "general" ? "active" : ""}
          aria-selected={explorerScope === "general"}
          onClick={() => {
            updateExplorerSettings({ explorerScope: "general" });
            setFiltersOpen(false);
          }}
        >
          <FontAwesomeIcon icon={faBookOpen} />
          <span>General</span>
        </button>
        <button
          type="button"
          role="tab"
          className={explorerScope === "player" ? "active" : ""}
          aria-selected={explorerScope === "player"}
          onClick={showPlayerExplorer}
        >
          <span className="analysisExplorerPlayerLabel">
            <span>
              {username.trim() || "Player"}
              {opponent.trim() ? ` vs ${opponent.trim()}` : ""}
            </span>
            <small>as {playerColor}</small>
          </span>
        </button>
      </OpeningExplorerCompactHeader>
      {filtersOpen ? (
        <div className="analysisFilterPanel" id={controlsId}>
          {explorerScope === "player" ? (
            <>
              <div className="analysisPlayerSettings">
                <span>Player</span>
                <div className="analysisPlayerSettingsRow">
                  <button
                    type="button"
                    className="analysisPlayerNameButton"
                    onClick={() => openUsernamePicker("player")}
                  >
                    {username.trim() || "Choose player"}
                  </button>
                  <button
                    type="button"
                    className="analysisPlayerSideButton"
                    aria-label={`Switch to ${playerColor === "white" ? "black" : "white"}`}
                    title="Switch sides"
                    onClick={switchPlayerColor}
                  >
                    <FontAwesomeIcon icon={faArrowsRotate} />
                    <span>as {playerColor}</span>
                  </button>
                </div>
                <div className="analysisOpponentField">
                  <span>Opponent</span>
                  <div className="analysisOpponentFieldRow">
                    <button
                      type="button"
                      className="analysisPlayerNameButton"
                      onClick={() => openUsernamePicker("opponent")}
                    >
                      {opponent.trim() || "Choose opponent"}
                    </button>
                    {opponent.trim() ? (
                      <button
                        type="button"
                        className="analysisOpponentClearButton"
                        aria-label="Clear opponent"
                        title="Clear opponent"
                        onClick={() => updateExplorerSettings({ opponent: "" })}
                      >
                        <FontAwesomeIcon icon={faXmark} />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
              <label className="analysisFilterCheckbox">
                <span>Show performance rating</span>
                <input
                  type="checkbox"
                  checked={showPerformance}
                  onChange={(event) =>
                    updateExplorerSettings({ showPerformance: event.target.checked })
                  }
                />
              </label>
            </>
          ) : null}
          <div className="analysisFilterGroup">
            <span>Speed</span>
            <div className="analysisSpeedToggles" aria-label="Speed filters">
              {SPEED_FILTERS.map((speed) => (
                <button
                  key={speed.key}
                  type="button"
                  className={selectedSpeeds.includes(speed.key) ? "active" : ""}
                  aria-label={speed.label}
                  aria-pressed={selectedSpeeds.includes(speed.key)}
                  title={speed.label}
                  onClick={() => toggleSpeed(speed.key)}
                >
                  <SpeedFilterIcon speed={speed.key} />
                </button>
              ))}
            </div>
          </div>
          {explorerScope === "player" ? (
            <label className="analysisRatingSlider">
              <span>Min opponent rating</span>
              <output>{playerRatingValue}</output>
              <input
                type="range"
                min={PLAYER_MIN_RATING}
                max={MAX_EXPLORER_RATING}
                step={PLAYER_RATING_STEP}
                value={playerRatingValue}
                onChange={(event) =>
                  updateExplorerSettings({ minRating: Number(event.target.value) })
                }
              />
            </label>
          ) : null}
          <div className="analysisDateFilters">
            <label>
              <span>Since</span>
              <input
                type="text"
                value={activeStartDate}
                inputMode="numeric"
                maxLength={7}
                pattern="\d{4}-\d{2}"
                placeholder="YYYY-MM"
                onChange={(event) => {
                  const nextStartDate = event.target.value;
                  if (explorerScope === "player") {
                    updateExplorerSettings({ playerStartDate: nextStartDate });
                  } else {
                    updateExplorerSettings({ generalStartDate: nextStartDate });
                  }
                }}
              />
            </label>
            <label>
              <span>Until</span>
              <input
                type="text"
                value={endDate}
                inputMode="numeric"
                maxLength={7}
                pattern="\d{4}-\d{2}"
                placeholder="YYYY-MM"
                onChange={(event) => updateExplorerSettings({ endDate: event.target.value })}
              />
            </label>
          </div>
          <div className="analysisExplorerToolbar">
            <button
              type="button"
              className="analysisPrimaryButton"
              onClick={() => setFiltersOpen(false)}
            >
              Apply
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
};
