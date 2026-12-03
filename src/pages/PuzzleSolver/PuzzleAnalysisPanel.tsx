import "../../features/analysisWorkspace/AnalysisWorkspace.css";

import { faFlag, faHourglassHalf } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";

import type { PuzzleIntro } from "../../../shared/domain/puzzles/gameHistory";
import { MoveNotation } from "../../components/MoveNotation/MoveNotation";
import { useKeyboardShortcutSettings } from "../../context/AppSettings";
import { AnalysisEngineExplorerPanels } from "../../features/analysisWorkspace/AnalysisEngineExplorerPanels";
import {
  AnalysisPlaybackBar,
  AnalysisToolbar,
} from "../../features/analysisWorkspace/AnalysisToolbar";
import { AtomicDbAnalysisBlock } from "../../features/analysisWorkspace/AtomicDbAnalysisBlock";
import {
  useBoardAlignedPanelHeight,
  useOpeningExplorerSplit,
} from "../../features/analysisWorkspace/useAnalysisWorkspaceLayout";
import { useAtomicDbBoardAnalysis } from "../../hooks/useAtomicDbBoardAnalysis";
import { useAtomicDbEngineSettings } from "../../hooks/useAtomicDbEngineSettings";
import type { useBoardMoveEditing } from "../../hooks/useBoardMoveEditing";
import { useStoredGameAnalysis } from "../../hooks/useGameAnalysis";
import { startingPlyFromFen } from "../../lib/chess/pgn";
import { keyboardShortcutAria } from "../../lib/keyboardShortcuts";
import type { PlaybackAvailability, PlaybackCommand } from "../../types/chessboard";
import { PuzzleOpeningExplorer } from "./PuzzleOpeningExplorer";

export const PuzzleAnalysisPanel = ({
  initialFen,
  currentFen,
  analysisActive,
  sourceGameId,
  orientation,
  navigationPending,
  explorerAvailable,
  explorerOpen,
  onToggleExplorer,
  boardFrameRef,
  analysisActions,
  gameMovesAction,
  blindContent,
  moveEditing,
  puzzleStartPly,
  previousMove,
  beforePreviousMove,
  terminalOutcome,
  lines,
  moves,
  currentPly,
  activeLineIndex,
  onNavigate,
  onSelectVariation,
  onCycleOptions,
  onPlayLine,
  onHoverMove,
  onEngineMovesChange,
  canGiveUp,
  resigning,
  onGiveUp,
  resignArmed,
  playback,
  onNavigateMoves,
}: {
  initialFen: string;
  currentFen: string;
  analysisActive: boolean;
  sourceGameId: string;
  orientation: "white" | "black";
  navigationPending: boolean;
  explorerAvailable: boolean;
  explorerOpen: boolean;
  onToggleExplorer: () => void;
  boardFrameRef?: RefObject<HTMLDivElement | null> | undefined;
  analysisActions?: ReactNode;
  gameMovesAction?: ReactNode;
  blindContent?: ReactNode;
  moveEditing: ReturnType<typeof useBoardMoveEditing>;
  puzzleStartPly?: number | undefined;
  previousMove?: PuzzleIntro | null | undefined;
  beforePreviousMove?: boolean | undefined;
  terminalOutcome: "white" | "black" | "draw" | null;
  lines: string[][];
  moves: string[];
  currentPly: number;
  activeLineIndex: number;
  onNavigate: (ply: number) => void;
  onSelectVariation: (lineIndex: number, moveIndex: number) => void;
  onCycleOptions: (command: Extract<PlaybackCommand, "previousOption" | "nextOption">) => void;
  onPlayLine: (ucis: string[]) => void;
  onHoverMove: (uci: string | null) => void;
  onEngineMovesChange: (moves: readonly string[] | null) => void;
  canGiveUp: boolean;
  resigning: boolean;
  onGiveUp: () => void;
  resignArmed?: boolean;
  playback: PlaybackAvailability | undefined;
  onNavigateMoves: (
    command: Extract<PlaybackCommand, "start" | "previous" | "next" | "end">,
  ) => void;
}) => {
  const [engineSettings, setEngineSettings] = useAtomicDbEngineSettings({
    storageKey: "atomic-puzzles.puzzle-engine",
    defaultEnabled: false,
  });
  const paneRef = useRef<HTMLElement>(null);
  const keyboardShortcuts = useKeyboardShortcutSettings();
  const { storedPositions, isLoading: loadingGameAnalysis } = useStoredGameAnalysis(
    analysisActive ? sourceGameId : "",
  );

  const bodyRef = useRef<HTMLDivElement>(null);
  const movePanelRef = useRef<HTMLDivElement>(null);
  const alignedHeight = useBoardAlignedPanelHeight(
    paneRef,
    explorerAvailable ? boardFrameRef : undefined,
  );
  const { movePanelHeight, resizing, separatorProps } = useOpeningExplorerSplit({
    scope: "puzzles",
    enabled: explorerOpen,
    panelRef: bodyRef,
    movePanelRef,
    defaultPercent: 60,
  });

  useEffect(() => {
    setEngineSettings((current) => ({ ...current, enabled: false }));
    onHoverMove(null);
  }, [onHoverMove, setEngineSettings]);

  const { panelProps, engineMoves } = useAtomicDbBoardAnalysis({
    currentFen,
    enabled: analysisActive && engineSettings.enabled && (!sourceGameId || !loadingGameAnalysis),
    atomicDbEnabled: engineSettings.atomicDbEnabled !== false,
    navigation: null,
    lineCount: engineSettings.lineCount,
    atomicDbFollowUps: engineSettings.atomicDbFollowUps,
    terminalOutcome,
    storedPositions,
  });

  useLayoutEffect(() => {
    onEngineMovesChange(engineMoves);
    return () => onEngineMovesChange(null);
  }, [engineMoves, onEngineMovesChange]);

  const explorerClass = explorerOpen
    ? [
        "explorerOpen",
        movePanelHeight !== null && "customExplorerSplit",
        movePanelHeight === 0 && "movesCollapsed",
        resizing && "explorerResizing",
      ]
        .filter(Boolean)
        .join(" ")
    : "explorerCollapsed";
  const style = {
    "--puzzle-engine-line-count": engineSettings.lineCount,
    ...(alignedHeight !== null ? { "--puzzle-open-pane-height": `${alignedHeight}px` } : {}),
    ...(explorerOpen && movePanelHeight !== null
      ? { "--analysis-move-panel-height": `${movePanelHeight}px` }
      : {}),
  } as CSSProperties;
  const playbackProps = {
    className: "puzzleMoveToolbar",
    ariaLabel: "Move navigation",
    canStart: Boolean(playback?.start),
    canStepBack: Boolean(playback?.previous),
    canStepForward: Boolean(playback?.next),
    canEnd: Boolean(playback?.end),
    onNavigate: onNavigateMoves,
  };
  const resignLabel = resigning
    ? "Resigning…"
    : resignArmed
      ? "Confirm resignation"
      : "Resign and reveal the solution";

  return (
    <section
      ref={paneRef}
      className={`puzzleAnalysisPanel${analysisActive ? " analysisActive" : ""}${explorerAvailable ? " withExplorer" : ""}${blindContent ? " puzzleBlindPanel" : ""}`}
      style={style}
      aria-label={blindContent ? "Blind mode" : "Puzzle analysis"}
    >
      <div
        ref={bodyRef}
        className={`puzzleAnalysisBody${explorerAvailable ? ` analysisExplorerLayout ${explorerClass}` : ""}`}
        aria-label="Played moves"
      >
        <AnalysisEngineExplorerPanels
          movePanelRef={movePanelRef}
          engine={
            analysisActive ? (
              <div className="puzzleAnalysisEngine">
                <AtomicDbAnalysisBlock
                  {...panelProps}
                  beforeSettings={
                    engineSettings.enabled || !gameMovesAction ? (
                      analysisActions
                    ) : (
                      <>
                        {gameMovesAction}
                        {analysisActions}
                      </>
                    )
                  }
                  settings={engineSettings}
                  setSettings={setEngineSettings}
                  notationInline
                  onDisable={() => onHoverMove(null)}
                  onHoverMove={onHoverMove}
                  onPlayLine={onPlayLine}
                />
              </div>
            ) : null
          }
          moveContent={
            blindContent ?? (
              <MoveNotation
                reserveFirstRow
                initialFen={initialFen}
                lines={analysisActive ? lines : []}
                moves={moves}
                previousMove={
                  previousMove
                    ? { san: previousMove.san, ply: startingPlyFromFen(previousMove.beforeFen) }
                    : undefined
                }
                beforePreviousMove={beforePreviousMove}
                mainlineMarker={
                  puzzleStartPly ? { ply: puzzleStartPly, label: "Puzzle start" } : undefined
                }
                currentPly={currentPly}
                pinnedLineIndex={activeLineIndex}
                inline
                onNavigate={onNavigate}
                onSelectVariation={onSelectVariation}
                onCycleOptions={onCycleOptions}
                {...moveEditing}
              />
            )
          }
          explorer={
            explorerAvailable ? (
              <PuzzleOpeningExplorer
                open={explorerOpen}
                fen={currentFen}
                orientation={orientation}
                currentPly={currentPly}
                canBrowse={!navigationPending && !terminalOutcome}
                engineEnabled={engineSettings.enabled}
                separatorProps={separatorProps}
                onPlayMove={(uci) => onPlayLine([uci])}
                onHoverMove={onHoverMove}
              />
            ) : null
          }
        />
        {explorerAvailable ? (
          <AnalysisToolbar
            {...playbackProps}
            active={explorerOpen}
            onToggle={onToggleExplorer}
            toggleAriaLabel={explorerOpen ? "Hide opening explorer" : "Show opening explorer"}
            toggleClassName="explorer"
            toggleKeyShortcuts={keyboardShortcutAria(keyboardShortcuts, "toggleExplorer")}
            toggleTitle="Opening explorer"
          />
        ) : (
          <AnalysisPlaybackBar
            {...playbackProps}
            leading={
              canGiveUp || resigning ? (
                <button
                  type="button"
                  className={`analysisToolbarButton puzzleGiveUpButton${resignArmed ? " isArmed" : ""}`}
                  aria-label={resignLabel}
                  title={resignLabel}
                  aria-pressed={Boolean(resignArmed)}
                  aria-busy={resigning || undefined}
                  disabled={resigning}
                  onClick={onGiveUp}
                >
                  <FontAwesomeIcon icon={resigning ? faHourglassHalf : faFlag} aria-hidden="true" />
                </button>
              ) : null
            }
          />
        )}
      </div>
    </section>
  );
};
