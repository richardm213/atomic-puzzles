import "./StandardAnalysis.css";

import { INITIAL_FEN } from "chessops/fen";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { STANDARD_ANALYSIS_PATH } from "../../../shared/seo";
import { AnalysisContinuationChoices } from "../../components/AnalysisMoveTree/AnalysisMoveTree";
import { AnalysisEvaluationBar } from "../../components/AtomicDbEngine/AnalysisEvaluation";
import { BoardWorkspace } from "../../components/BoardWorkspace/BoardWorkspace";
import { buildPgnHistory } from "../../components/Chessboard/pgnHistory";
import { MoveNotation } from "../../components/MoveNotation/MoveNotation";
import { Seo } from "../../components/Seo/Seo";
import { AnalysisEngineExplorerPanels } from "../../features/analysisWorkspace/AnalysisEngineExplorerPanels";
import { AnalysisToolbar } from "../../features/analysisWorkspace/AnalysisToolbar";
import {
  AnalysisWorkspaceLayout,
  AnalysisWorkspacePanel,
} from "../../features/analysisWorkspace/AnalysisWorkspaceLayout";
import {
  OpeningExplorerPanel,
  OpeningExplorerResizeHandle,
} from "../../features/analysisWorkspace/OpeningExplorerPanel";
import {
  useBoardAlignedPanelHeight,
  useOpeningExplorerSplit,
  useWorkspaceViewport,
} from "../../features/analysisWorkspace/useAnalysisWorkspaceLayout";
import { analysisBoardStyle } from "../../features/analysisWorkspace/workspaceSizing";
import { useBoardActionShortcuts } from "../../hooks/useBoardActionShortcuts";
import { useBoardDocument } from "../../hooks/useBoardDocument";
import { useBoardMoveEditing } from "../../hooks/useBoardMoveEditing";
import { useBoardWheelNavigation } from "../../hooks/useBoardWheelNavigation";
import { useMoveNotationLayout } from "../../hooks/useMoveNotationLayout";
import { useOpeningExplorer } from "../../hooks/useOpeningExplorer";
import { usePersistedState } from "../../hooks/usePersistedState";
import { useWorkspaceShortcuts } from "../../hooks/useWorkspaceShortcuts";
import { buildBoardLoadNavigation } from "../../lib/analysis/boardLoading";
import { boardVariationNavigation, getBoardMoveState } from "../../lib/analysis/boardState";
import {
  createBoardPosition,
  serializeSanLinesToPgn,
  startingPlyFromFen,
  toComparableUci,
} from "../../lib/chess/pgn";
import { fetchMastersExplorer } from "../../lib/standardAnalysis/masters";
import {
  useStandardEngineSettings,
  useStandardStockfish,
} from "../../lib/standardAnalysis/useStandardStockfish";
import type { ChessboardState, PlaybackCommand, SolutionNavigation } from "../../types/chessboard";
import { threatFenFromFen } from "../../utils/chessNotation";
import { StandardEnginePanel, standardEvaluation } from "./StandardEnginePanel";

export const StandardAnalysisPage = () => {
  const [rootFen, setRootFen] = useState(INITIAL_FEN);
  const [board, setBoard] = useState<ChessboardState | null>(null);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [navigation, setNavigation] = useState<SolutionNavigation | null>(null);
  const [hoveredMove, setHoveredMove] = useState<string | null>(null);
  const [settings, setSettings] = useStandardEngineSettings();
  const [notationLayout, setNotationLayout] = useMoveNotationLayout();
  const [explorerOpen, setExplorerOpen] = usePersistedState(
    "atomic-puzzles.standard-analysis.masters-open",
    z.boolean(),
    false,
  );
  const boardPanelRef = useRef<HTMLDivElement>(null);
  const lowerRowRef = useRef<HTMLDivElement>(null);
  const rightPanelRef = useRef<HTMLElement>(null);
  const movePanelRef = useRef<HTMLDivElement>(null);
  const { width } = useWorkspaceViewport();
  const boardState = useMemo(() => getBoardMoveState(board, rootFen), [board, rootFen]);
  const {
    currentFen,
    currentMoves,
    currentPly,
    lines,
    moveList,
    activeLineIndex,
    lineTargets,
    canStepBack,
    canStepForward,
  } = boardState;
  const position = useMemo(() => createBoardPosition(currentFen, "chess"), [currentFen]);
  const outcome = position.outcome();
  const [threatPosition, setThreatPosition] = useState<string | null>(null);
  const threatFen = useMemo(() => {
    const fen = threatFenFromFen(currentFen, "chess");
    return fen && !createBoardPosition(fen, "chess").isEnd() ? fen : null;
  }, [currentFen]);
  const threatAvailable = settings.enabled && !outcome && threatFen !== null;
  const threatMode = threatAvailable && threatPosition === currentFen;
  useEffect(() => setThreatPosition(null), [currentFen, threatAvailable]);
  const setThreatMode = (enabled: boolean) => setThreatPosition(enabled ? currentFen : null);
  const analysisFen = threatMode ? threatFen : currentFen;
  const { state: analysis, retry } = useStandardStockfish(
    threatMode ? analysisFen : rootFen,
    threatMode ? [] : currentMoves,
    analysisFen,
    settings,
    Boolean(navigation),
  );
  const evaluated = standardEvaluation(analysis?.candidates[0], analysisFen);
  const evaluation = outcome
    ? {
        label: outcome.winner === "white" ? "1–0" : outcome.winner === "black" ? "0–1" : "½–½",
        percent: outcome.winner === "white" ? 100 : outcome.winner === "black" ? 0 : 50,
      }
    : evaluated;
  const engineMoves = threatMode
    ? []
    : (analysis?.candidates.map(({ move }) => toComparableUci(position, move)) ?? []);
  const threatMove =
    threatMode && analysis?.candidates[0]
      ? toComparableUci(createBoardPosition(analysisFen, "chess"), analysis.candidates[0].move)
      : null;
  const toggleExplorer = () => setExplorerOpen((value) => !value);
  const flipBoard = () => setOrientation((value) => (value === "white" ? "black" : "white"));
  const goTo = useCallback((next: SolutionNavigation) => {
    setHoveredMove(null);
    setNavigation(next);
  }, []);
  const navigate = useCallback(
    (command: PlaybackCommand) => goTo({ type: "command", command }),
    [goTo],
  );
  const playMove = (uci: string) => goTo({ type: "play", uci });
  const selectVariation = (lineIndex: number, moveIndex: number) => {
    const target = boardVariationNavigation(lineTargets, lineIndex, moveIndex);
    if (target) goTo(target);
  };
  const pgnFor = (fen: string, text = "") =>
    fen === INITIAL_FEN ? text : `[SetUp "1"]\n[FEN "${fen}"]\n\n${text}`.trim();
  const pgn = pgnFor(rootFen, serializeSanLinesToPgn(rootFen, lines));
  const document = useBoardDocument({
    rules: "chess",
    fen: currentFen,
    pgn,
    boardState: board,
    pgnAfterFenCommit: pgnFor,
    onCommitFen: (fen) => {
      setRootFen(fen);
      goTo({ type: "reset", fen });
    },
    onCommitPgn: (text, initialFen) => {
      const fen = initialFen ?? rootFen;
      const result = buildPgnHistory(fen, text, "chess");
      if (!result.ok) throw new Error(result.error);
      setRootFen(fen);
      goTo(buildBoardLoadNavigation({ fen, pgn: text }));
    },
  });
  const editing = useBoardMoveEditing({
    fen: rootFen,
    lines,
    lineTargets,
    onNavigate: goTo,
    rules: "chess",
  });
  useBoardWheelNavigation({ boardPanelRef, canStepBack, canStepForward, onNavigate: navigate });
  const moveText = currentMoves.join(" ");
  const requestMasters = useCallback(
    (signal: AbortSignal) => fetchMastersExplorer(rootFen, moveText, signal),
    [rootFen, moveText],
  );
  const explorer = useOpeningExplorer({
    enabled: explorerOpen,
    rules: "chess",
    fen: currentFen,
    playerColor: orientation,
    showPerformance: false,
    request: requestMasters,
    cacheKey: JSON.stringify([rootFen, moveText]),
    debounceMs: 150,
  });
  useWorkspaceShortcuts({
    blocked: false,
    engineEnabled: settings.enabled,
    moves: explorer.moves,
    status: explorer.status,
    explorerOpen,
    onPlay: playMove,
    onExplorer: toggleExplorer,
  });
  useBoardActionShortcuts({
    flipBoard,
    toggleThreat: () => {
      if (!threatAvailable) return false;
      setThreatMode(!threatMode);
    },
    playBestMove: () => {
      const bestMove = analysis?.candidates[0]?.move;
      if (!settings.enabled || threatMode || !bestMove) return false;
      playMove(bestMove);
      return undefined;
    },
  });

  const panelHeight = useBoardAlignedPanelHeight(rightPanelRef, boardPanelRef, lowerRowRef);
  const split = useOpeningExplorerSplit({
    scope: "standard",
    enabled: explorerOpen,
    panelRef: rightPanelRef,
    movePanelRef,
    defaultPercent: 60,
  });
  const panelStyle = {
    ...(panelHeight !== null
      ? {
          "--analysis-side-panel-height": `${panelHeight}px`,
          "--analysis-side-panel-max-height": `${panelHeight}px`,
        }
      : {}),
    ...(explorerOpen && split.movePanelHeight !== null
      ? { "--analysis-move-panel-height": `${split.movePanelHeight}px` }
      : {}),
  } as CSSProperties;
  return (
    <AnalysisWorkspaceLayout
      className="standardAnalysisPage"
      style={analysisBoardStyle(width)}
      data-board-resize="analysis"
    >
      <Seo
        title="Standard chess analysis"
        description="Analyze standard chess positions with Stockfish 19 and the Masters opening database."
        path={STANDARD_ANALYSIS_PATH}
      />
      <div className="analysisRightRail">
        <AnalysisWorkspacePanel
          ref={rightPanelRef}
          className={`analysisRightPanel ${explorerOpen ? "explorerOpen" : "explorerCollapsed"} ${explorerOpen && split.movePanelHeight !== null ? "customExplorerSplit" : ""} ${split.resizing ? "explorerResizing" : ""}`}
          style={panelStyle}
          aria-label="Analysis controls"
        >
          <AnalysisEngineExplorerPanels
            movePanelRef={movePanelRef}
            movePanelAriaLabel="Position analysis and played moves"
            engine={
              <StandardEnginePanel
                fen={analysisFen}
                threatMode={threatMode}
                threatAvailable={threatAvailable}
                onThreatModeChange={setThreatMode}
                evaluation={evaluation.label}
                finished={Boolean(outcome)}
                settings={settings}
                setSettings={setSettings}
                analysis={analysis}
                retry={retry}
                onFlip={flipBoard}
                notationInline={notationLayout === "inline"}
                onToggleNotation={() =>
                  setNotationLayout((value) => (value === "inline" ? "non-inline" : "inline"))
                }
                onPlayLine={(ucis) => goTo({ type: "line", ucis })}
                onHoverMove={setHoveredMove}
              />
            }
            moveContent={
              <MoveNotation
                rules="chess"
                initialFen={rootFen}
                lines={lines}
                moves={moveList}
                currentPly={currentPly}
                pinnedLineIndex={activeLineIndex}
                inline={notationLayout === "inline"}
                onNavigate={(ply) => goTo({ type: "history", ply })}
                onSelectVariation={selectVariation}
                onCycleOptions={navigate}
                {...editing}
              />
            }
            continuationChoices={
              <AnalysisContinuationChoices
                rules="chess"
                lines={lines}
                moves={moveList}
                currentPly={currentPly}
                pinnedLineIndex={activeLineIndex}
                initialPly={startingPlyFromFen(rootFen)}
                onSelect={selectVariation}
                onCycleOptions={navigate}
              />
            }
            explorer={
              explorerOpen ? (
                <OpeningExplorerPanel
                  className="analysisExplorerPanel"
                  tableClassName="analysisOpeningTable"
                  ariaLabel="Masters opening database"
                  displayProps={{
                    moves: explorer.moves,
                    recentGames: explorer.recentGames,
                    summary: explorer.response?.summary,
                    status: explorer.status,
                    error: explorer.error,
                    emptyMessage: "No Masters games in this position.",
                    showPerformance: false,
                    orientation,
                    currentPly,
                    onPlayMove: playMove,
                    onHoverMove: setHoveredMove,
                  }}
                >
                  <OpeningExplorerResizeHandle {...split.separatorProps} />
                  <div className="analysisExplorerCompactHeader standardMastersHeader">
                    <span>Masters</span>
                    {explorer.response?.opening ? (
                      <span className="standardOpeningName" title={explorer.response.opening.name}>
                        {explorer.response.opening.eco} · {explorer.response.opening.name}
                      </span>
                    ) : null}
                  </div>
                </OpeningExplorerPanel>
              ) : null
            }
          />
          <AnalysisToolbar
            active={explorerOpen}
            ariaLabel="Analysis menu"
            canStepBack={canStepBack}
            canStepForward={canStepForward}
            onNavigate={navigate}
            onToggle={toggleExplorer}
            toggleAriaLabel={explorerOpen ? "Hide Masters database" : "Show Masters database"}
            toggleTitle="Masters database"
          />
        </AnalysisWorkspacePanel>
      </div>
      <BoardWorkspace
        boardPanelRef={boardPanelRef}
        boardAriaLabel="Standard chess board"
        boardTabIndex={0}
        chessboardProps={{
          puzzleId: "standard-analysis",
          rules: "chess",
          fen: rootFen,
          orientation,
          coordinates: true,
          solution: "",
          showSolution: false,
          analysisMode: true,
          analysisLineNavigation: true,
          captureNavigationShortcuts: true,
          preventArrowScroll: true,
          solutionNavigation: navigation,
          onNavigateHandled: () => setNavigation(null),
          onStateChange: setBoard,
          engineMoves,
          threatMove,
          previewMove: hoveredMove ? toComparableUci(position, hoveredMove) : null,
        }}
        positionStatus={{ fen: currentFen, lowerRowRef }}
        boardOverlay={
          <AnalysisEvaluationBar
            label={evaluation.label || "Position evaluation"}
            percent={evaluation.percent}
            enabled={settings.enabled}
            flipped={orientation === "black"}
            loading={!evaluation.label && settings.enabled}
          />
        }
        lichessHref={`https://lichess.org/analysis/standard/${currentFen.replaceAll(" ", "_")}`}
        atomicDbHref={null}
        document={document}
      />
    </AnalysisWorkspaceLayout>
  );
};
