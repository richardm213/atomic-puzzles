import "./ConnectFour.css";

import { faRotateLeft } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { type KeyboardEvent, useCallback, useMemo, useRef, useState } from "react";

import {
  CONNECT_FOUR_FILES,
  CONNECT_FOUR_HEIGHT,
  type ConnectFourPosition,
  connectFourPosition,
  connectFourSquare,
} from "../../../shared/domain/connectFour";
import { CONNECT_FOUR_ANALYSIS_PATH, CONNECT_FOUR_ANALYSIS_TITLE } from "../../../shared/seo";
import { AnalysisMoveTree } from "../../components/AnalysisMoveTree/AnalysisMoveTree";
import { AnalysisEngineHeader } from "../../components/AtomicDbEngine/AnalysisEngineHeader";
import {
  AnalysisEvaluationBar,
  AnalysisEvaluationLine,
} from "../../components/AtomicDbEngine/AnalysisEvaluation";
import {
  type AnalysisMoveArrow,
  AnalysisMoveArrows,
} from "../../components/AtomicDbEngine/AnalysisMoveArrows";
import { Seo } from "../../components/Seo/Seo";
import { useVariantBoardSettings } from "../../context/VariantBoardSettings";
import { AnalysisEngineExplorerPanels } from "../../features/analysisWorkspace/AnalysisEngineExplorerPanels";
import { AnalysisPlaybackBar } from "../../features/analysisWorkspace/AnalysisToolbar";
import {
  AnalysisWorkspaceLayout,
  AnalysisWorkspacePanel,
} from "../../features/analysisWorkspace/AnalysisWorkspaceLayout";
import { type BoardActions, useBoardActionShortcuts } from "../../hooks/useBoardActionShortcuts";
import { useBoardWheelNavigation } from "../../hooks/useBoardWheelNavigation";
import { useVariantAnalysisSettings } from "../../hooks/useVariantAnalysisSettings";
import type { PlaybackCommand } from "../../types/chessboard";
import { formatConnectFourEvaluation } from "./connectFourEvaluation";
import { useConnectFourSolution } from "./useConnectFourSolution";

const ranks = Array.from(
  { length: CONNECT_FOUR_HEIGHT },
  (_, index) => CONNECT_FOUR_HEIGHT - index - 1,
);

const initialHistory = { lines: [""], lineIndex: 0, ply: 0 };
const playbackKeys: Partial<Record<string, PlaybackCommand>> = {
  ArrowLeft: "previous",
  ArrowRight: "next",
  Home: "start",
  End: "end",
};

const positionStatus = ({ turn, outcome }: ConnectFourPosition): string => {
  if (outcome === "Draw") return "Draw";
  return outcome ? `${outcome} wins` : `${turn} to move`;
};

export const ConnectFourPage = () => {
  const { connectFour: settings } = useVariantBoardSettings();
  const engine = useVariantAnalysisSettings("connectFour");
  const [history, setHistory] = useState(initialHistory);
  const { lines, lineIndex, ply } = history;
  const line = lines[lineIndex]!;
  const sequence = line.slice(0, ply);
  const position = useMemo(() => connectFourPosition(sequence)!, [sequence]);
  const moveLines = useMemo(
    () => lines.map((variation) => connectFourPosition(variation)!.moves),
    [lines],
  );
  const boardRef = useRef<HTMLDivElement>(null);
  const { columns, moves, turn, outcome, winningCells } = position;
  const lastMove = moves.at(-1);
  const canStepBack = ply > 0;
  const canStepForward = ply < line.length;

  const solution = useConnectFourSolution(sequence, engine.enabled && !outcome);
  const solvedMoves =
    engine.enabled && !outcome
      ? (solution.data ?? [])
          .flatMap((score, file) => (score === null ? [] : [{ file, score }]))
          .sort((left, right) => right.score - left.score)
          .slice(0, engine.lineCount)
      : [];
  const arrows = engine.showMoveArrows
    ? solvedMoves.map(({ file }, index): AnalysisMoveArrow => {
        const landing = CONNECT_FOUR_HEIGHT - columns[file]!.length - 0.5;
        return {
          from: [file + 0.5, Math.max(0.06, landing - 0.9)],
          to: [file + 0.5, landing],
          best: index === 0,
        };
      })
    : [];
  const bestScore = solvedMoves[0]?.score;
  const evaluation =
    bestScore === undefined
      ? positionStatus(position)
      : formatConnectFourEvaluation(bestScore, ply);
  const redAdvantage =
    outcome === "Red" ||
    (bestScore !== undefined && bestScore !== 0 && bestScore > 0 === (turn === "Red"));
  const decisive = outcome === "Red" || outcome === "Yellow" || Boolean(bestScore);
  const redPercent = decisive ? (redAdvantage ? 100 : 0) : 50;

  const play = (file: number) => {
    if (outcome || columns[file]?.length === CONNECT_FOUR_HEIGHT) return;
    const next = sequence + String(file + 1);
    const existing = line.startsWith(next)
      ? lineIndex
      : lines.findIndex((variation) => variation.startsWith(next));
    if (existing >= 0) {
      setHistory({ lines, lineIndex: existing, ply: next.length });
    } else if (ply === line.length) {
      setHistory({
        lines: lines.map((variation, index) => (index === lineIndex ? next : variation)),
        lineIndex,
        ply: next.length,
      });
    } else {
      setHistory({ lines: [...lines, next], lineIndex: lines.length, ply: next.length });
    }
  };
  const playSolvedMove = (index: number): void | false => {
    const move = solvedMoves[index];
    if (outcome || !move) return false;
    play(move.file);
  };
  const engineShortcuts: BoardActions = solvedMoves.length
    ? { playBestMove: () => playSolvedMove(0) }
    : {};
  for (const index of solvedMoves.keys()) {
    engineShortcuts[`explorerMove${index + 1}` as keyof BoardActions] = () => playSolvedMove(index);
  }
  useBoardActionShortcuts(engineShortcuts, !outcome, true);

  const navigate = useCallback((command: PlaybackCommand) => {
    setHistory((current) => {
      const end = current.lines[current.lineIndex]!.length;
      switch (command) {
        case "start":
          return { ...current, ply: 0 };
        case "previous":
          return { ...current, ply: Math.max(0, current.ply - 1) };
        case "next":
          return { ...current, ply: Math.min(end, current.ply + 1) };
        case "end":
          return { ...current, ply: end };
        default:
          return current;
      }
    });
  }, []);
  useBoardWheelNavigation({
    boardPanelRef: boardRef,
    canStepBack,
    canStepForward,
    onNavigate: navigate,
  });

  const handleKeys = (event: KeyboardEvent<HTMLElement>) => {
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.defaultPrevented ||
      (event.target instanceof Element && event.target.closest('[role="dialog"]'))
    )
      return;
    const command = playbackKeys[event.key];
    if (command) {
      event.preventDefault();
      navigate(command);
      return;
    }
    const file = CONNECT_FOUR_FILES.findIndex((name) => name === event.key.toLowerCase());
    if (file < 0 || event.repeat) return;
    event.preventDefault();
    play(file);
  };

  return (
    <AnalysisWorkspaceLayout
      className="connectFourPage"
      data-board-style={settings.board}
      data-disc-style={settings.discs}
      aria-labelledby="connectFour-title"
      onKeyDown={handleKeys}
    >
      <Seo
        title={CONNECT_FOUR_ANALYSIS_TITLE}
        description="Analyze a Connect Four position."
        path={CONNECT_FOUR_ANALYSIS_PATH}
        robots="noindex,nofollow"
      />
      <h1 id="connectFour-title" className="visuallyHidden">
        {CONNECT_FOUR_ANALYSIS_TITLE}
      </h1>
      <div className="analysisBoardColumn">
        <div
          ref={boardRef}
          className="analysisBoardPanel connectFourBoard"
          data-coordinates={settings.coordinates}
          role="group"
          aria-label="Connect Four board"
          tabIndex={0}
        >
          <AnalysisEvaluationBar
            label={`Connect Four evaluation: ${evaluation}`}
            percent={redPercent}
            enabled={engine.enabled}
            loading={!outcome && solution.isPending}
          />
          {settings.coordinates ? (
            <div className="connectFourRanks" aria-hidden="true">
              {ranks.map((rank) => (
                <span key={rank}>{rank + 1}</span>
              ))}
            </div>
          ) : null}
          <div className="connectFourGrid">
            <AnalysisMoveArrows
              arrows={arrows}
              files={CONNECT_FOUR_FILES.length}
              ranks={CONNECT_FOUR_HEIGHT}
            />
            {CONNECT_FOUR_FILES.map((name, file) => {
              const column = columns[file]!;
              const full = column.length === CONNECT_FOUR_HEIGHT;
              const legal = !outcome && !full;
              const landing = connectFourSquare(file, column.length);
              return (
                <button
                  key={name}
                  type="button"
                  className="connectFourColumn"
                  aria-label={
                    legal
                      ? `Drop ${turn.toLowerCase()} at ${landing}`
                      : `Column ${name}${full ? ", full" : ""}`
                  }
                  aria-describedby={`connectFour-column-${name}`}
                  aria-disabled={!legal}
                  aria-keyshortcuts={name.toUpperCase()}
                  onClick={() => play(file)}
                >
                  {ranks.map((rank) => {
                    const square = connectFourSquare(file, rank);
                    const disc = column[rank];
                    return (
                      <span className="connectFourSlot" key={rank} aria-hidden="true">
                        <span
                          className="connectFourDisc"
                          data-disc={disc?.toLowerCase()}
                          data-preview={
                            settings.landingPreview && legal && square === landing
                              ? turn.toLowerCase()
                              : undefined
                          }
                          data-last={(settings.lastMove && square === lastMove) || undefined}
                          data-win={winningCells.has(square) || undefined}
                        />
                      </span>
                    );
                  })}
                  <span id={`connectFour-column-${name}`} className="visuallyHidden">
                    {column.length
                      ? column
                          .map((disc, rank) => `${connectFourSquare(file, rank)} ${disc}`)
                          .join(", ")
                      : "Empty"}
                  </span>
                </button>
              );
            })}
          </div>
          {settings.coordinates ? (
            <div className="connectFourFiles" aria-hidden="true">
              {CONNECT_FOUR_FILES.map((file) => (
                <span key={file}>{file}</span>
              ))}
            </div>
          ) : null}
        </div>
        <p className="connectFourTurn" role="status">
          {outcome !== "Draw" ? (
            <span
              className="connectFourDisc"
              data-disc={(outcome ?? turn).toLowerCase()}
              aria-hidden="true"
            />
          ) : null}
          {positionStatus(position)}
        </p>
      </div>

      <div className="analysisRightRail">
        <AnalysisWorkspacePanel
          className="analysisRightPanel explorerCollapsed"
          aria-label="Analysis controls"
        >
          <AnalysisEngineExplorerPanels
            engine={
              <section
                className="analysisEngineBlock connectFourEngine"
                aria-label="Move evaluations"
              >
                <AnalysisEngineHeader
                  enabled={engine.enabled}
                  lineCount={engine.lineCount}
                  maxLines={engine.maxLines}
                  onToggle={engine.toggle}
                  onLineCountChange={engine.setLineCount}
                  moveArrows={{ enabled: engine.showMoveArrows, onChange: engine.setMoveArrows }}
                  evaluation={outcome || bestScore !== undefined ? evaluation : null}
                  source="Connect Four solver"
                />
                {outcome || !engine.enabled ? null : solution.isError ? (
                  <div className="connectFourSolverMessage">
                    <span role="status">Solver unavailable.</span>
                    <button type="button" onClick={() => void solution.refetch()}>
                      Retry
                    </button>
                  </div>
                ) : solution.isPending ? (
                  <p className="connectFourSolverMessage" role="status">
                    Loading moves…
                  </p>
                ) : (
                  <ol className="atomicDbEngineLines connectFourSolvedMoves">
                    {solvedMoves.map(({ file, score }, index) => {
                      const square = connectFourSquare(file, columns[file]!.length);
                      const label = formatConnectFourEvaluation(score, ply);
                      return (
                        <AnalysisEvaluationLine
                          key={file}
                          evaluation={label}
                          mate={score !== 0}
                          label={`Evaluation ${label}, move ${square}`}
                        >
                          <button
                            type="button"
                            className="atomicDbEngineMoveButton first"
                            onClick={() => {
                              playSolvedMove(index);
                              boardRef.current?.focus({ preventScroll: true });
                            }}
                          >
                            {square}
                          </button>
                        </AnalysisEvaluationLine>
                      );
                    })}
                  </ol>
                )}
              </section>
            }
            moveContent={
              <AnalysisMoveTree
                lines={moveLines}
                moves={moveLines[lineIndex]!}
                currentPly={ply}
                pinnedLineIndex={lineIndex}
                onSelect={(nextLine, moveIndex) =>
                  setHistory({ lines, lineIndex: nextLine, ply: moveIndex + 1 })
                }
              />
            }
          />
          <AnalysisPlaybackBar
            ariaLabel="Move navigation"
            canStepBack={canStepBack}
            canStepForward={canStepForward}
            onNavigate={navigate}
            leading={
              <button
                className="analysisToolbarButton"
                type="button"
                title="Clear board"
                aria-label="Clear board"
                disabled={!lines[0]?.length}
                onClick={() => setHistory(initialHistory)}
              >
                <FontAwesomeIcon icon={faRotateLeft} aria-hidden="true" />
              </button>
            }
          />
        </AnalysisWorkspacePanel>
      </div>
    </AnalysisWorkspaceLayout>
  );
};
