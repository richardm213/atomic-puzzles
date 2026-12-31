import {
  faChessBoard,
  faChevronRight,
  faGears,
  faKeyboard,
  faPalette,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useNavigate } from "@tanstack/react-router";
import { useId } from "react";

import { MAX_BLIND_PUZZLE_PLIES } from "../../../shared/domain/puzzles/gameHistory";
import {
  CONNECT_FOUR_ANALYSIS_PATH,
  STANDARD_ANALYSIS_PATH,
  XIANGQI_ANALYSIS_ALIAS,
  XIANGQI_ANALYSIS_PATH,
} from "../../../shared/seo";
import { modeLabels, publicModeOptions } from "../../constants/matches";
import {
  isPuzzleReplySpeed,
  PUZZLE_REPLY_DELAYS_MS,
  useAppSettings,
} from "../../context/AppSettings";
import { useAuth } from "../../context/AuthContext";
import {
  automaticProfileRatingSlot,
  getProfileRatingSlotOptions,
  type ProfileRatingSlotPreference,
} from "../../features/profile/profileRatingModes";
import { normalizeUsername } from "../../utils/playerNames";
import {
  PlayerCountryPicker,
  PlayerFlairPicker,
} from "../PlayerSocialControls/PlayerSocialControls";

const settingsPages = [
  { page: "theme", label: "Theme settings", icon: faPalette },
  { page: "board", label: "Board settings", icon: faChessBoard },
  { page: "engine", label: "Engine settings", icon: faGears },
  { page: "keyboard", label: "Keyboard shortcuts", icon: faKeyboard },
] as const;
type SettingsPage = (typeof settingsPages)[number]["page"];

export const SiteSettings = ({
  pathname,
  showBoardSettings,
  engineAvailable,
  isPuzzleTestPage,
  onOpenPage,
}: {
  pathname: string;
  showBoardSettings: boolean;
  engineAvailable: boolean;
  isPuzzleTestPage: boolean;
  onOpenPage: (page: SettingsPage) => void;
}) => {
  const blindModeHintId = useId();
  const navigate = useNavigate();
  const path = pathname.replace(/\/$/, "");
  const practice = path === "/practice" || path.startsWith("/practice/");
  const variants = [
    { label: "Atomic", to: practice ? "/practice" : "/analysis" },
    { label: "Standard", to: practice ? "/practice/standard" : STANDARD_ANALYSIS_PATH },
    { label: "Xiangqi", to: XIANGQI_ANALYSIS_PATH },
    { label: "Connect Four", to: CONNECT_FOUR_ANALYSIS_PATH },
  ] as const;
  const variantPath = path === XIANGQI_ANALYSIS_ALIAS ? XIANGQI_ANALYSIS_PATH : path;
  const currentVariant = variants.find(({ to }) => to === variantPath) ?? variants[0];
  const { isAuthenticated, user } = useAuth();
  const normalizedAuthUsername = normalizeUsername(user?.username);
  const isProfilePage = /^\/@\/[^/]+\/?$/.test(pathname);
  const {
    hideRankingsOpenings,
    setHideRankingsOpenings,
    showChessComRankings,
    setShowChessComRankings,
    profileRatingSlots,
    setProfileRatingSlots,
    showProfileActionButtons,
    setShowProfileActionButtons,
    hiddenRatingGraphModes,
    setHiddenRatingGraphModes,
    ratingGraphDots,
    setRatingGraphDots,
    ratingGraphFrequency,
    setRatingGraphFrequency,
    showRatingGraphLines,
    setShowRatingGraphLines,
    excludeOwnPuzzles,
    setExcludeOwnPuzzles,
    newPuzzlesOnly,
    setNewPuzzlesOnly,
    showPuzzleTimer,
    setShowPuzzleTimer,
    puzzleReplySpeed,
    setPuzzleReplySpeed,
    gameReplay,
    setGameReplay,
    blindPuzzles,
    setBlindPuzzles,
    puzzleAnalysisTarget,
    setPuzzleAnalysisTarget,
    lichessLinkTarget,
    setLichessLinkTarget,
    showCoinBalance,
    setShowCoinBalance,
    showCoinChangePopups,
    setShowCoinChangePopups,
  } = useAppSettings();
  const showPuzzlePreferences =
    pathname === "/solve" ||
    (/^\/solve\/[^/]+$/.test(pathname) &&
      pathname !== "/solve/sets" &&
      pathname !== "/solve/custom-sets" &&
      pathname !== "/solve/leaderboard" &&
      pathname !== "/solve/history");
  const showBlindPuzzleSetting =
    isPuzzleTestPage ||
    showPuzzlePreferences ||
    /^\/solve\/(?:set|custom|dashboard)\/[^/]+\/[^/]+$/.test(pathname);
  const showPuzzleSpeed = showBlindPuzzleSetting || /^\/solve\/guest\/[^/]+$/.test(pathname);
  const blindModeHint = isPuzzleTestPage
    ? "Starts earlier in the recorded moves, even on a first attempt in Puzzle Test. Opening intros are excluded."
    : "Starts earlier in the recorded moves. Available for puzzles you’ve already attempted or solved, or puzzles that are already unrated for you. Opening intros are excluded.";

  const availablePages = {
    theme: true,
    board: showBoardSettings,
    engine: showBoardSettings && engineAvailable,
    keyboard: true,
  };

  return (
    <div className="navSettingsHome">
      <h2>Settings</h2>
      {practice ||
      path === "/analysis" ||
      path.startsWith("/analysis/") ||
      path === XIANGQI_ANALYSIS_ALIAS ? (
        <div className="navSettingsField">
          <label className="navSettingsLabel" htmlFor="variant-select">
            Variant
          </label>
          <select
            id="variant-select"
            value={currentVariant.to}
            onChange={(event) => {
              const next = variants.find(({ to }) => to === event.target.value);
              if (next) void navigate({ to: next.to });
            }}
          >
            {variants.map(({ label, to }) => (
              <option key={to} value={to}>
                {label}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <nav className="navSettingsLinks" aria-label="Settings sections">
        {settingsPages
          .filter(({ page }) => availablePages[page])
          .map(({ page, label, icon }) => (
            <button
              type="button"
              className="navSettingsPageLink"
              key={page}
              onClick={() => onOpenPage(page)}
            >
              <FontAwesomeIcon className="navSettingsPageIcon" icon={icon} aria-hidden="true" />
              <span>{label}</span>
              <FontAwesomeIcon
                className="navSettingsPageChevron"
                icon={faChevronRight}
                aria-hidden="true"
              />
            </button>
          ))}
      </nav>
      {/^\/game\/[^/]+(?:\/(?:white|black))?\/?$/.test(pathname) ? (
        <section className="navSettingsSection navSettingsStack">
          <h3 className="navSettingsGroupTitle">Game replay</h3>
          <label className="navSettingsField">
            <span className="navSettingsLabel">Autoplay speed</span>
            <select
              value={gameReplay.timing}
              onChange={(event) => {
                const timing = event.target.value === "blitz" ? "blitz" : "recorded";
                setGameReplay((current) => ({ ...current, timing }));
              }}
            >
              <option value="recorded">Recorded game timing</option>
              <option value="blitz">Blitz (2 seconds per move)</option>
            </select>
          </label>
          <label className="navSettingsCheckbox">
            <span>Autoplay next game after 10 seconds</span>
            <input
              type="checkbox"
              checked={gameReplay.nextGame}
              onChange={(event) => {
                const nextGame = event.target.checked;
                setGameReplay((current) => ({ ...current, nextGame }));
              }}
            />
          </label>
          <label className="navSettingsCheckbox">
            <span>Show all moves during replay</span>
            <input
              type="checkbox"
              checked={gameReplay.showAllMoves}
              onChange={(event) => {
                const showAllMoves = event.target.checked;
                setGameReplay((current) => ({ ...current, showAllMoves }));
              }}
            />
          </label>
          <label className="navSettingsCheckbox">
            <span>Hide move annotations</span>
            <input
              type="checkbox"
              checked={gameReplay.hideAnnotations}
              onChange={(event) => {
                const hideAnnotations = event.target.checked;
                setGameReplay((current) => ({ ...current, hideAnnotations }));
              }}
            />
          </label>
        </section>
      ) : null}
      {showPuzzleSpeed ? (
        <section className="navSettingsSection navSettingsStack">
          <h3 className="navSettingsGroupTitle">Puzzles</h3>
          <div className="navSettingsField">
            <label className="navSettingsLabel" htmlFor="puzzle-reply-speed-select">
              Puzzle opponent speed
            </label>
            <select
              id="puzzle-reply-speed-select"
              className="navPuzzleReplySpeed"
              value={puzzleReplySpeed}
              onChange={(event) => {
                const speed = event.target.value;
                if (isPuzzleReplySpeed(speed)) setPuzzleReplySpeed(speed);
              }}
            >
              {Object.keys(PUZZLE_REPLY_DELAYS_MS).map((speed) => (
                <option key={speed} value={speed}>
                  {speed[0]?.toUpperCase()}
                  {speed.slice(1)}
                </option>
              ))}
            </select>
          </div>
          {showBlindPuzzleSetting ? (
            <div className="navBlindPuzzleSettings navSettingsStack">
              <label className="navSettingsCheckbox" title={blindModeHint}>
                <span>Blind mode</span>
                <input
                  type="checkbox"
                  aria-describedby={blindModeHintId}
                  checked={blindPuzzles.enabled}
                  onChange={(event) => {
                    const enabled = event.target.checked;
                    setBlindPuzzles((current) => ({ ...current, enabled }));
                  }}
                />
              </label>
              <span className="visuallyHidden" id={blindModeHintId}>
                {blindModeHint}
              </span>
              {blindPuzzles.enabled ? (
                <label className="navSettingsField">
                  <span className="navSettingsLabel">Plies back</span>
                  <select
                    value={blindPuzzles.plies}
                    onChange={(event) => {
                      const plies =
                        event.target.value === "start" ? "start" : Number(event.target.value);
                      setBlindPuzzles((current) => ({ ...current, plies }));
                    }}
                  >
                    <option value="start">Starting position</option>
                    {Array.from({ length: MAX_BLIND_PUZZLE_PLIES }, (_, i) => (
                      <option key={i + 1} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          ) : null}
          {showPuzzlePreferences ? (
            <>
              <div>
                <label className="navSettingsCheckbox">
                  <span>New puzzles only</span>
                  <input
                    type="checkbox"
                    checked={newPuzzlesOnly}
                    onChange={(event) => setNewPuzzlesOnly(event.target.checked)}
                  />
                </label>
                <label className="navSettingsCheckbox">
                  <span>Skip my puzzles</span>
                  <input
                    type="checkbox"
                    checked={excludeOwnPuzzles}
                    onChange={(event) => setExcludeOwnPuzzles(event.target.checked)}
                  />
                </label>
                <label className="navSettingsCheckbox">
                  <span>Show puzzle timer</span>
                  <input
                    type="checkbox"
                    checked={showPuzzleTimer}
                    onChange={(event) => setShowPuzzleTimer(event.target.checked)}
                  />
                </label>
                <label className="navSettingsCheckbox">
                  <span>Show coin change popups</span>
                  <input
                    type="checkbox"
                    checked={showCoinChangePopups}
                    onChange={(event) => setShowCoinChangePopups(event.target.checked)}
                  />
                </label>
              </div>
              <div className="navSettingsField">
                <label className="navSettingsLabel" htmlFor="puzzle-analysis-target-select">
                  Open puzzle analysis in
                </label>
                <select
                  id="puzzle-analysis-target-select"
                  value={puzzleAnalysisTarget}
                  onChange={(event) =>
                    setPuzzleAnalysisTarget(
                      event.target.value === "lichess" ? "lichess" : "atomic-puzzles",
                    )
                  }
                >
                  <option value="atomic-puzzles">Atomic Puzzles</option>
                  <option value="lichess">Lichess</option>
                </select>
              </div>
            </>
          ) : null}
        </section>
      ) : null}
      {pathname === "/rankings" || pathname === "/rankings/yearly" ? (
        <div className="navSettingsSection navSettingsStack">
          <h3 className="navSettingsGroupTitle">Rankings</h3>
          <label className="navSettingsCheckbox">
            <span>Hide openings</span>
            <input
              type="checkbox"
              checked={hideRankingsOpenings}
              onChange={(event) => setHideRankingsOpenings(event.target.checked)}
            />
          </label>
          <label className="navSettingsCheckbox">
            <span>Show Chess.com users only</span>
            <input
              type="checkbox"
              checked={showChessComRankings}
              onChange={(event) => setShowChessComRankings(event.target.checked)}
            />
          </label>
        </div>
      ) : null}
      {isProfilePage && isAuthenticated && normalizedAuthUsername ? (
        <div className="navSettingsSection navSettingsStack">
          <h3 className="navSettingsGroupTitle">Profile</h3>
          <div className="navSettingsField">
            <span className="navSettingsLabel">Flair</span>
            <PlayerFlairPicker username={normalizedAuthUsername} />
          </div>
          <div className="navSettingsField">
            <span className="navSettingsLabel">Profile country</span>
            <PlayerCountryPicker username={normalizedAuthUsername} />
          </div>
        </div>
      ) : null}
      {isProfilePage ? (
        <div className="navSettingsSection navSettingsStack">
          <h3 className="navSettingsGroupTitle">Profile ratings</h3>
          <div className="navSettingsSlotGrid">
            {profileRatingSlots.map((preference, slotIndex) => {
              const options = getProfileRatingSlotOptions(slotIndex);
              const slotNumber = slotIndex + 1;
              return (
                <label
                  key={`profile-rating-slot-${slotNumber}`}
                  className="navSettingsField"
                  htmlFor={`profile-rating-slot-${slotNumber}`}
                >
                  <span className="navSettingsLabel">Rating {slotNumber}</span>
                  <select
                    id={`profile-rating-slot-${slotNumber}`}
                    value={preference}
                    onChange={(event) => {
                      const nextPreference = event.target.value as ProfileRatingSlotPreference;
                      setProfileRatingSlots((current) => {
                        const next = [...current] as typeof current;
                        next[slotIndex] = nextPreference;
                        return next;
                      });
                    }}
                  >
                    <option value={automaticProfileRatingSlot}>Automatic</option>
                    {options.map((mode) => (
                      <option key={mode} value={mode}>
                        {modeLabels[mode]}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
          <label className="navSettingsCheckbox">
            <span>Show profile action buttons</span>
            <input
              type="checkbox"
              checked={showProfileActionButtons}
              onChange={(event) => setShowProfileActionButtons(event.target.checked)}
            />
          </label>
        </div>
      ) : null}
      {/^\/@\/[^/]+\/ratings\/?$/.test(pathname) ? (
        <div className="navSettingsSection navSettingsStack">
          <h3 className="navSettingsGroupTitle">Rating chart</h3>
          <div className="navSettingsField">
            <label className="navSettingsLabel" htmlFor="rating-frequency">
              Rating frequency
            </label>
            <select
              id="rating-frequency"
              value={ratingGraphFrequency}
              onChange={(event) =>
                setRatingGraphFrequency(event.target.value as "weekly" | "monthly")
              }
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          <div className="navSettingsField">
            <label className="navSettingsLabel" htmlFor="rating-dots">
              Rating dots
            </label>
            <select
              id="rating-dots"
              value={ratingGraphDots}
              onChange={(event) =>
                setRatingGraphDots(event.target.value as "auto" | "show" | "hide")
              }
            >
              <option value="auto">Auto</option>
              <option value="show">Show</option>
              <option value="hide">Hide</option>
            </select>
          </div>
          {publicModeOptions
            .filter((mode) => mode !== "wolfrandom")
            .map((mode) => (
              <label className="navSettingsCheckbox" key={mode}>
                <span>{modeLabels[mode]}</span>
                <input
                  type="checkbox"
                  checked={!hiddenRatingGraphModes.includes(mode)}
                  onChange={(event) => {
                    const visible = event.target.checked;
                    setHiddenRatingGraphModes((current) =>
                      visible
                        ? current.filter((value) => value !== mode)
                        : [...new Set([...current, mode])],
                    );
                  }}
                />
              </label>
            ))}
          <label className="navSettingsCheckbox">
            <span>Show lines</span>
            <input
              type="checkbox"
              checked={showRatingGraphLines}
              onChange={(event) => setShowRatingGraphLines(event.target.checked)}
            />
          </label>
        </div>
      ) : null}
      <div className="navSettingsSection navSettingsStack">
        <h3 className="navSettingsGroupTitle">General</h3>
        <label className="navSettingsCheckbox">
          <span>Show coin balance</span>
          <input
            type="checkbox"
            checked={showCoinBalance}
            onChange={(event) => setShowCoinBalance(event.target.checked)}
          />
        </label>
        <div className="navSettingsField">
          <label className="navSettingsLabel" htmlFor="lichess-link-target-select">
            Open Lichess links in
          </label>
          <select
            id="lichess-link-target-select"
            value={lichessLinkTarget}
            onChange={(event) =>
              setLichessLinkTarget(
                event.target.value === "atomic-puzzles" ? "atomic-puzzles" : "lichess",
              )
            }
          >
            <option value="lichess">Lichess</option>
            <option value="atomic-puzzles">Atomic Puzzles</option>
          </select>
        </div>
      </div>
    </div>
  );
};
