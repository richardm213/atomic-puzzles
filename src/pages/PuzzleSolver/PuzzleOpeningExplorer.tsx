import { type ComponentProps, useCallback, useId, useState } from "react";

import { UsernamePickerModal } from "../../components/UsernamePickerModal/UsernamePickerModal";
import { OpeningExplorerControls } from "../../features/analysisWorkspace/OpeningExplorerControls";
import {
  OpeningExplorerPanel,
  OpeningExplorerResizeHandle,
} from "../../features/analysisWorkspace/OpeningExplorerPanel";
import {
  ANY_OPPONENT_RATING,
  DEFAULT_EXPLORER_SETTINGS,
  type ExplorerFilters,
  type ExplorerNameTarget,
  explorerSettingsSchema,
  SPEED_FILTERS,
} from "../../features/analysisWorkspace/openingExplorerSettings";
import { useOpeningExplorer } from "../../hooks/useOpeningExplorer";
import { usePersistedState } from "../../hooks/usePersistedState";
import { useUsernamePicker } from "../../hooks/useUsernamePicker";
import { useWorkspaceShortcuts } from "../../hooks/useWorkspaceShortcuts";
import {
  buildOpeningExplorerUrl,
  type ExplorerRequestNavigation,
  fetchExplorerApiResponse,
} from "../../utils/openingExplorer";

export const PuzzleOpeningExplorer = ({
  open,
  fen,
  orientation,
  currentPly,
  canBrowse,
  engineEnabled,
  separatorProps,
  onPlayMove,
  onHoverMove,
}: {
  open: boolean;
  fen: string;
  orientation: "white" | "black";
  currentPly: number;
  canBrowse: boolean;
  engineEnabled: boolean;
  separatorProps: ComponentProps<typeof OpeningExplorerResizeHandle>;
  onPlayMove: (uci: string) => void;
  onHoverMove: (uci: string | null) => void;
}) => {
  const [settings, setSettings] = usePersistedState(
    "atomic-puzzles.puzzles.explorer-settings",
    explorerSettingsSchema,
    DEFAULT_EXPLORER_SETTINGS,
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const picker = useUsernamePicker<ExplorerNameTarget>("player");
  const pickerId = useId();
  const { explorerScope, username, opponent, playerColor, selectedSpeeds, showPerformance } =
    settings;
  const playerScope = explorerScope === "player";
  const missingPlayer = playerScope && !username;
  const enabled = open && canBrowse && !filtersOpen && !missingPlayer && Boolean(fen);
  const url = enabled
    ? buildOpeningExplorerUrl({
        fen,
        speeds: SPEED_FILTERS.filter(({ key }) => selectedSpeeds.includes(key)).map(
          ({ value }) => value,
        ),
        startDate: playerScope ? settings.playerStartDate : settings.generalStartDate,
        endDate: settings.endDate,
        includeDrunkAccounts: settings.includeDrunkAccounts,
        ...(playerScope
          ? {
              username,
              opponent,
              color: playerColor,
              ...(settings.minRating > ANY_OPPONENT_RATING ? { minRating: settings.minRating } : {}),
            }
          : {}),
      })
    : "";
  const request = useCallback(
    async (signal: AbortSignal, navigation: ExplorerRequestNavigation) => ({
      response: await fetchExplorerApiResponse(url, "visible", signal, navigation),
    }),
    [url],
  );
  const { moves, recentGames, status, error } = useOpeningExplorer({
    enabled,
    cacheKey: url,
    debounceMs: 100,
    fen: enabled ? fen : "",
    playerColor,
    showPerformance: playerScope && showPerformance,
    request,
  });

  useWorkspaceShortcuts({
    enabled: open,
    blocked: filtersOpen || picker.isOpen || !canBrowse,
    engineEnabled,
    moves,
    status,
    explorerOpen: open,
    onPlay: onPlayMove,
  });

  if (!open) return null;

  const updateSettings = (patch: Partial<ExplorerFilters>) =>
    setSettings((current) => ({ ...current, ...patch }));
  const switchPlayerColor = () =>
    updateSettings({ playerColor: playerColor === "white" ? "black" : "white" });

  return (
    <>
      <OpeningExplorerPanel
        className="analysisExplorerPanel"
        ariaLabel="Opening explorer"
        tableClassName="analysisExplorerTableWrap"
        displayProps={
          filtersOpen
            ? undefined
            : {
                moves,
                recentGames,
                status: missingPlayer ? "ready" : status,
                error,
                emptyMessage: missingPlayer
                  ? "Enter a username for player explorer."
                  : "No database games for this position.",
                showPerformance: playerScope && showPerformance,
                orientation,
                currentPly,
                onPlayMove,
                onHoverMove,
              }
        }
      >
        <OpeningExplorerResizeHandle {...separatorProps} />
        <OpeningExplorerControls
          settings={settings}
          filtersOpen={filtersOpen}
          setFiltersOpen={setFiltersOpen}
          updateExplorerSettings={updateSettings}
          openUsernamePicker={picker.open}
          showPlayerExplorer={() => {
            if (playerScope && username) switchPlayerColor();
            else updateSettings({ explorerScope: "player" });
            setFiltersOpen(!username);
          }}
          switchPlayerColor={switchPlayerColor}
        />
      </OpeningExplorerPanel>
      {picker.isOpen ? (
        <UsernamePickerModal
          id={pickerId}
          title={picker.target === "opponent" ? "Choose opponent" : "Choose player"}
          recentUsernames={picker.recentUsernames}
          selectedUsernames={(picker.target === "opponent" ? [opponent] : [username]).filter(
            Boolean,
          )}
          onClose={picker.close}
          onSelectUsername={(value) => {
            updateSettings(
              picker.target === "opponent" ? { opponent: value } : { username: value },
            );
            picker.remember(value);
            picker.close();
            setFiltersOpen(false);
          }}
          onRemoveRecentUsername={picker.removeRecent}
        />
      ) : null}
    </>
  );
};
