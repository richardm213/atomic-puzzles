import "./VariationTree.css";

import type { ReactNode } from "react";

import { orderedContinuationOptions } from "../../lib/analysis/continuationOptions";
import {
  buildIndexedSolutionMoveTree,
  compareMoves,
  findMainChild,
  formatSolutionMove,
  type IndexedSolutionMoveNode,
  movePrefix,
  orderedChildren,
  sameSolutionMove,
  stripSolutionMoveAnnotation,
} from "../../lib/chess/pgn";

export type VariationOption = { move: string; lineIndex: number; plyIndex: number };

export const matchingLineIndexes = (lines: string[][] = [], moves: string[] = []): number[] =>
  lines.flatMap((line, index) =>
    moves.every((move, moveIndex) => sameSolutionMove(line[moveIndex], move)) ? [index] : [],
  );

export const sortMatchingLineIndexes = (
  lines: string[][],
  currentPly: number,
  indexes: number[],
): number[] =>
  [...indexes].sort(
    (a, b) =>
      Number(!lines[a]?.[currentPly]) - Number(!lines[b]?.[currentPly]) ||
      compareMoves(lines[a]?.[currentPly] ?? "", lines[b]?.[currentPly] ?? "", a, b),
  );

export const activeLineIndex = (indexes: number[], pinned: number | null, fallback = 0): number =>
  pinned !== null && indexes.includes(pinned) ? pinned : (indexes[0] ?? fallback);

export const variationOptions = (
  lines: string[][],
  currentPly: number,
  indexes: number[],
): VariationOption[] => {
  return orderedContinuationOptions(
    indexes.flatMap((lineIndex) => {
      const move = lines[lineIndex]?.[currentPly];
      return move
        ? [{ key: stripSolutionMoveAnnotation(move), move, lineIndex, plyIndex: currentPly }]
        : [];
    }),
  );
};

export const VariationTree = ({
  lines,
  activeLine,
  currentPly,
  initialPly = 0,
  onMoveClick,
}: {
  lines: string[][];
  activeLine: number;
  currentPly: number;
  initialPly?: number | undefined;
  onMoveClick: (lineIndex: number, moveIndex: number) => void;
}) => {
  if (!lines.length) return null;
  const tree = buildIndexedSolutionMoveTree(lines);

  const renderNode = (
    node: IndexedSolutionMoveNode,
    ply: number,
    keyPrefix: string,
    forceMoveNumber = false,
  ): ReactNode[] => {
    const displayPly = initialPly + ply;
    const indexes = [...node.lineIndexes].sort((a, b) => a - b);
    const targetLine = node.lineIndexes.has(activeLine) ? activeLine : (indexes[0] ?? 0);
    const content: ReactNode[] = [
      <button
        key={`${keyPrefix}-move-${ply}-${node.move}`}
        type="button"
        className={`moveChip ${node.lineIndexes.has(activeLine) && currentPly === ply + 1 ? "active" : ""}`}
        onClick={() => onMoveClick(targetLine, ply)}
      >
        {movePrefix(displayPly, forceMoveNumber)}
        {formatSolutionMove(node.move ?? "")}
      </button>,
    ];
    const children = orderedChildren(node);
    const main = findMainChild(children);
    children
      .filter((child) => child !== main)
      .forEach((variation, index) => {
        const key = `${keyPrefix}-variation-${ply}-${index}`;
        content.push(
          <span key={`${key}-open`} className="variationParen">
            (
          </span>,
        );
        content.push(...renderNode(variation, ply + 1, key, (initialPly + ply + 1) % 2 === 1));
        content.push(
          <span key={`${key}-close`} className="variationParen">
            )
          </span>,
        );
      });
    if (main) content.push(...renderNode(main, ply + 1, `${keyPrefix}-main`));
    return content;
  };

  const roots = orderedChildren(tree);
  const main = findMainChild(roots);
  const content = main ? renderNode(main, 0, "root-main", initialPly % 2 === 1) : [];
  roots
    .filter((node) => node !== main)
    .forEach((variation, index) => {
      const key = `root-variation-${index}`;
      content.push(
        <span key={`${key}-open`} className="variationParen">
          (
        </span>,
      );
      content.push(...renderNode(variation, 0, key, initialPly % 2 === 1));
      content.push(
        <span key={`${key}-close`} className="variationParen">
          )
        </span>,
      );
    });

  return <>{content}</>;
};
