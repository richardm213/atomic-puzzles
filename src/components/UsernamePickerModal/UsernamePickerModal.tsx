import "./UsernamePickerModal.css";

import { faCheck, faXmark } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from "react";
import { z } from "zod";

import { apiRequest } from "../../lib/api/postApi";
import { getErrorMessage } from "../../utils/errors";

type UsernamePickerModalProps = {
  id: string;
  title: string;
  recentUsernames: string[];
  presetUsernames?: Array<{
    username: string;
    color: "white" | "black";
  }>;
  selectedUsernames?: string[];
  maxSelectedUsernames?: number | null;
  beforeSearch?: ReactNode;
  afterSelection?: ReactNode;
  submitLabel?: string;
  showSelectedUsernames?: boolean;
  onClose: () => void;
  onSelectUsername: (username: string) => void;
  onRemoveRecentUsername: (username: string) => void;
  onRemoveSelectedUsername?: (username: string) => void;
};

const containsUsername = (usernames: string[], username: string): boolean =>
  usernames.some((currentUsername) => currentUsername.toLowerCase() === username.toLowerCase());

let openingPlayersRequest: Promise<string[]> | null = null;
const openingPlayersSchema = z.object({ players: z.array(z.string()) });

const loadOpeningPlayers = (): Promise<string[]> => {
  if (openingPlayersRequest) return openingPlayersRequest;

  openingPlayersRequest = apiRequest("/api/opening-players", {
    errorMessage: "Could not load opening database players",
    invalidMessage: "The opening database returned invalid player data.",
    schema: openingPlayersSchema,
    headers: { "X-Explorer-Intent": "visible" },
  })
    .then((data) => data.players)
    .catch((error) => {
      openingPlayersRequest = null;
      throw error;
    });

  return openingPlayersRequest;
};

export const UsernamePickerModal = ({
  id,
  title,
  recentUsernames,
  presetUsernames = [],
  selectedUsernames = [],
  maxSelectedUsernames = 1,
  submitLabel = "Select",
  beforeSearch,
  afterSelection,
  showSelectedUsernames = false,
  onClose,
  onSelectUsername,
  onRemoveRecentUsername,
  onRemoveSelectedUsername,
}: UsernamePickerModalProps) => {
  const [usernameDraft, setUsernameDraft] = useState("");
  const [activeTab, setActiveTab] = useState<"recent" | "database">("recent");
  const [openingPlayers, setOpeningPlayers] = useState<string[]>([]);
  const [openingPlayersStatus, setOpeningPlayersStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [openingPlayersError, setOpeningPlayersError] = useState("");
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const canSelectMore =
    maxSelectedUsernames === null ||
    maxSelectedUsernames === 1 ||
    selectedUsernames.length < maxSelectedUsernames;
  const trimmedDraft = usernameDraft.trim();
  const searchPlayers = canSelectMore && trimmedDraft.length >= 2;
  const showSuggestions = searchPlayers && !suggestionsDismissed;
  const loadPlayers = searchPlayers || activeTab === "database";
  const suggestionListId = `${id}-suggestions`;
  const uniquePresetUsernames = useMemo(
    () =>
      presetUsernames.filter(
        ({ username }, index, usernames) =>
          username.trim() &&
          usernames.findIndex(
            (candidate) => candidate.username.toLowerCase() === username.toLowerCase(),
          ) === index,
      ),
    [presetUsernames],
  );
  const uniqueRecentUsernames = useMemo(
    () =>
      recentUsernames.filter(
        (username, index, usernames) =>
          !containsUsername(
            uniquePresetUsernames.map((preset) => preset.username),
            username,
          ) &&
          usernames.findIndex((candidate) => candidate.toLowerCase() === username.toLowerCase()) ===
            index,
      ),
    [recentUsernames, uniquePresetUsernames],
  );
  const filteredOpeningPlayers = useMemo(() => {
    const query = trimmedDraft.toLowerCase();
    if (!query) return openingPlayers;
    const prefixMatches: string[] = [];
    const otherMatches: string[] = [];
    for (const username of openingPlayers) {
      const name = username.toLowerCase();
      if (name === query) prefixMatches.unshift(username);
      else if (name.startsWith(query)) prefixMatches.push(username);
      else if (name.includes(query)) otherMatches.push(username);
    }
    return [...prefixMatches, ...otherMatches];
  }, [openingPlayers, trimmedDraft]);
  const suggestions = showSuggestions
    ? activeTab === "database"
      ? filteredOpeningPlayers
      : filteredOpeningPlayers.slice(0, 8)
    : [];

  useEffect(() => {
    if (!loadPlayers) return;

    let cancelled = false;
    setOpeningPlayersStatus("loading");
    loadOpeningPlayers()
      .then((players) => {
        if (cancelled) return;
        setOpeningPlayers(players);
        setOpeningPlayersStatus("ready");
      })
      .catch((error) => {
        if (cancelled) return;
        setOpeningPlayersError(getErrorMessage(error, "Could not load opening database players"));
        setOpeningPlayersStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [loadPlayers]);

  const selectUsername = (username: string): void => {
    if (!username || !canSelectMore) return;
    onSelectUsername(username);
    setUsernameDraft("");
    setActiveSuggestion(-1);
  };

  const submitUsername = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    selectUsername(trimmedDraft);
  };

  const handleUsernameKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (!showSuggestions || event.nativeEvent.isComposing) return;
    const size = suggestions.length;
    if (size && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      const next =
        event.key === "ArrowDown"
          ? (activeSuggestion + 1) % size
          : activeSuggestion <= 0
            ? size - 1
            : activeSuggestion - 1;
      setActiveSuggestion(next);
      document.getElementById(`${suggestionListId}-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && suggestions[activeSuggestion]) {
      selectUsername(suggestions[activeSuggestion]);
    } else if (event.key === "Escape") {
      setSuggestionsDismissed(true);
      setActiveSuggestion(-1);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      className="analysisUsernamePickerBackdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        className="analysisUsernamePicker"
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
      >
        <button
          type="button"
          className="analysisUsernamePickerClose"
          aria-label="Close username picker"
          onClick={onClose}
        >
          <FontAwesomeIcon icon={faXmark} />
        </button>
        <h2 id={id}>{title}</h2>
        {beforeSearch}
        <form className="analysisUsernamePickerForm" onSubmit={submitUsername}>
          <input
            type="text"
            role="combobox"
            aria-label="Search by username"
            aria-autocomplete="list"
            aria-expanded={suggestions.length > 0}
            aria-controls={suggestions.length > 0 ? suggestionListId : undefined}
            aria-activedescendant={
              suggestions[activeSuggestion] ? `${suggestionListId}-${activeSuggestion}` : undefined
            }
            value={usernameDraft}
            placeholder={canSelectMore ? "Search by username" : "Selection limit reached"}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            disabled={!canSelectMore}
            onChange={(event) => {
              setUsernameDraft(event.target.value);
              setActiveSuggestion(-1);
              setSuggestionsDismissed(false);
            }}
            onKeyDown={handleUsernameKey}
          />
          <button
            type="submit"
            className="analysisUsernamePickerSubmit"
            aria-label={`${submitLabel} ${trimmedDraft || "username"}`}
            title={`${submitLabel} username`}
            disabled={!trimmedDraft || !canSelectMore}
          >
            <FontAwesomeIcon icon={faCheck} />
          </button>
          {suggestions.length ? (
            <div
              id={suggestionListId}
              className="usernamePickerSuggestions"
              role="listbox"
              aria-label="Matching players"
            >
              {suggestions.map((username, index) => (
                <button
                  type="button"
                  key={username}
                  id={`${suggestionListId}-${index}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === activeSuggestion}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => selectUsername(username)}
                >
                  {username}
                </button>
              ))}
            </div>
          ) : null}
          {showSuggestions && !suggestions.length ? (
            <div className="usernamePickerSuggestionState" role="status">
              {openingPlayersStatus === "ready"
                ? "No matching opening players."
                : openingPlayersStatus === "error"
                  ? "Could not load player suggestions."
                  : "Loading players…"}
            </div>
          ) : null}
        </form>
        {showSelectedUsernames && selectedUsernames.length ? (
          <div className="usernamePickerSelectedBlock">
            <div className="usernamePickerSelectedHeader">
              <span>Selected players</span>
              <small>
                {selectedUsernames.length}
                {maxSelectedUsernames === null ? "" : `/${maxSelectedUsernames}`}
              </small>
            </div>
            <div className="usernamePickerSelectedUsers" aria-label="Selected practice players">
              {selectedUsernames.map((selectedUsername) => (
                <span className="usernamePickerSelectedChip" key={selectedUsername}>
                  <span>{selectedUsername}</span>
                  {onRemoveSelectedUsername ? (
                    <button
                      type="button"
                      aria-label={`Remove ${selectedUsername}`}
                      onClick={() => onRemoveSelectedUsername(selectedUsername)}
                    >
                      <FontAwesomeIcon icon={faXmark} />
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {afterSelection}
        {!canSelectMore ? (
          <small className="usernamePickerLimitNote">
            Up to {maxSelectedUsernames} {maxSelectedUsernames === 1 ? "user" : "users"} can be
            selected at once.
          </small>
        ) : null}
        <div className="usernamePickerTabs" role="tablist" aria-label="Player source">
          <button
            type="button"
            role="tab"
            className={activeTab === "recent" ? "active" : ""}
            aria-selected={activeTab === "recent"}
            onClick={() => {
              setActiveTab("recent");
              setActiveSuggestion(-1);
              setSuggestionsDismissed(false);
            }}
          >
            Recent
          </button>
          <button
            type="button"
            role="tab"
            className={activeTab === "database" ? "active" : ""}
            aria-selected={activeTab === "database"}
            onClick={() => {
              setActiveTab("database");
              setActiveSuggestion(-1);
              setSuggestionsDismissed(false);
            }}
          >
            All Players
          </button>
        </div>
        {activeTab === "recent" && uniquePresetUsernames.length ? (
          <div className="analysisGameUsernameGrid" aria-label="Players in this game">
            {uniquePresetUsernames.map(({ username, color }) => {
              const isSelected = containsUsername(selectedUsernames, username);
              const isDisabled = !canSelectMore && !isSelected;

              return (
                <button
                  type="button"
                  className={`${color}${isSelected ? " active" : ""}`}
                  disabled={isDisabled}
                  key={username}
                  aria-label={`${username.toLowerCase()}, ${color} player`}
                  onClick={() => {
                    if (!isDisabled) onSelectUsername(username);
                  }}
                >
                  <span className={`playerColorMarker ${color}`} aria-hidden="true" />
                  <span className="analysisGameUsernameLabel">{username.toLowerCase()}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        {activeTab === "recent" && uniqueRecentUsernames.length ? (
          <div className="analysisRecentUsernameGrid" aria-label="Recent username searches">
            {uniqueRecentUsernames.map((recentUsername) => {
              const isSelected = containsUsername(selectedUsernames, recentUsername);
              const isDisabled = !canSelectMore && !isSelected;

              return (
                <span className="analysisRecentUsernameChip" key={recentUsername}>
                  <button
                    type="button"
                    className={isSelected ? "active" : ""}
                    disabled={isDisabled}
                    onClick={() => {
                      if (isDisabled) return;
                      onSelectUsername(recentUsername);
                    }}
                  >
                    {recentUsername.toLowerCase()}
                  </button>
                  <button
                    type="button"
                    className="remove"
                    aria-label={`Remove ${recentUsername.toLowerCase()} from recent searches`}
                    onClick={() => onRemoveRecentUsername(recentUsername)}
                  >
                    <FontAwesomeIcon icon={faXmark} />
                  </button>
                </span>
              );
            })}
          </div>
        ) : null}
        {activeTab === "recent" &&
        uniquePresetUsernames.length === 0 &&
        uniqueRecentUsernames.length === 0 ? (
          <div className="usernamePickerListState">No recent players.</div>
        ) : null}
        {activeTab === "database" && !showSuggestions ? (
          <div className="usernamePickerDatabasePanel">
            {openingPlayersStatus === "loading" ? (
              <div className="usernamePickerListState">Loading opening database players...</div>
            ) : null}
            {openingPlayersStatus === "error" ? (
              <div className="usernamePickerListState error" role="alert">
                {openingPlayersError}
              </div>
            ) : null}
            {openingPlayersStatus === "ready" ? (
              <>
                <div className="usernamePickerDatabaseCount">
                  {filteredOpeningPlayers.length === openingPlayers.length
                    ? `${openingPlayers.length} players`
                    : `${filteredOpeningPlayers.length} of ${openingPlayers.length} players`}
                </div>
                <div className="usernamePickerDatabaseList" aria-label="Opening database players">
                  {filteredOpeningPlayers.map((username) => {
                    const isSelected = containsUsername(selectedUsernames, username);
                    const isDisabled = !canSelectMore && !isSelected;
                    return (
                      <button
                        type="button"
                        className={isSelected ? "active" : ""}
                        disabled={isDisabled}
                        key={username}
                        onClick={() => {
                          if (!isDisabled) onSelectUsername(username);
                        }}
                      >
                        {username.toLowerCase()}
                      </button>
                    );
                  })}
                </div>
                {filteredOpeningPlayers.length === 0 ? (
                  <div className="usernamePickerListState">No matching opening players.</div>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
};
