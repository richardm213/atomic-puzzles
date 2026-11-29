import type { Move, Piece, Role } from "elephantops/types";
import { makeSquare, squareFile, squareFromCoords, squareRank } from "elephantops/util";
import type { Xiangqi } from "elephantops/xiangqi";
import { useId, useRef, useState } from "react";

import { AnalysisMoveArrows } from "../../components/AtomicDbEngine/AnalysisMoveArrows";
import type { defaultXiangqiSettings } from "../../context/VariantBoardSettings";

const simplified: Record<Role, [string, string]> = {
  king: ["帅", "将"],
  advisor: ["仕", "士"],
  elephant: ["相", "象"],
  horse: ["马", "马"],
  chariot: ["车", "车"],
  cannon: ["炮", "炮"],
  pawn: ["兵", "卒"],
};
const western: Record<Role, [string, string]> = {
  king: ["K", "K"],
  advisor: ["A", "A"],
  elephant: ["E", "E"],
  horse: ["H", "H"],
  chariot: ["R", "R"],
  cannon: ["C", "C"],
  pawn: ["P", "P"],
};
const pieceSets = { simplified, western };

const XiangqiPiece = ({
  piece,
  style,
}: {
  piece: Piece;
  style: typeof defaultXiangqiSettings.pieces;
}) => {
  const { role, color } = piece;
  const artworkPath = `${import.meta.env.BASE_URL}pieces/xiangqi`;

  if (style === "traditional") {
    return (
      <span className="xiangqiPieceImage" data-color={color} aria-hidden="true">
        <img src={`${artworkPath}/traditional/${color}-${role}.png`} alt="" draggable={false} />
      </span>
    );
  }

  return (
    <span className="xiangqiPiece" data-color={color} aria-hidden="true">
      {style === "international" ? (
        <span
          className="xiangqiPieceGlyph"
          style={{
            maskImage: `url("${artworkPath}/international/${role}.svg")`,
          }}
        />
      ) : (
        pieceSets[style][role][color === "red" ? 0 : 1]
      )}
    </span>
  );
};

const squares = Array.from({ length: 90 }, (_, index) =>
  squareFromCoords(index % 9, 9 - Math.floor(index / 9))!,
);

export const XiangqiBoard = ({
  position,
  settings,
  flipped,
  arrowMoves,
  last,
  preview,
  onMove,
}: {
  position: Xiangqi;
  settings: typeof defaultXiangqiSettings;
  flipped: boolean;
  arrowMoves: Move[];
  last: Move | undefined;
  preview: Move | undefined;
  onMove: (move: Move) => void;
}) => {
  const instructionsId = useId();
  const [selection, setSelection] = useState<{ position: Xiangqi; square: number }>();
  const [focused, setFocused] = useState(squares[85]!);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = selection?.position === position ? selection.square : undefined;
  const destinations = selected === undefined ? undefined : position.dests(selected);

  const select = (square: number, piece: Piece | undefined) => {
    if (selected !== undefined && destinations?.has(square)) {
      setSelection(undefined);
      onMove({ from: selected, to: square });
    } else {
      setSelection(
        piece?.color === position.turn && selected !== square ? { position, square } : undefined,
      );
    }
  };

  const point = (square: number) => {
    const x = squareFile(square);
    const y = squareRank(square);
    return flipped ? ([8.5 - x, y + 0.5] as const) : ([x + 0.5, 9.5 - y] as const);
  };

  return (
    <div
      className="xiangqiBoard"
      role="group"
      aria-label="Xiangqi board"
      aria-describedby={instructionsId}
    >
      <span className="visuallyHidden" id={instructionsId}>
        Use Shift and the arrow keys to focus squares.
      </span>
      <div className="xiangqiGrid" aria-hidden="true">
        <span className="xiangqiLines" />
        <span
          className="xiangqiRiver"
          lang={settings.pieces === "simplified" ? "zh-Hans" : "zh-Hant"}
        >
          <span>楚河</span>
          <span>{settings.pieces === "simplified" ? "汉界" : "漢界"}</span>
        </span>
        <span className="xiangqiLines" />
        <span className="xiangqiPalace" />
        <span className="xiangqiPalace" />
      </div>
      <div className="xiangqiSquares">
        {(flipped ? [...squares].reverse() : squares).map((square, index) => {
          const piece = position.board.get(square);
          const name = makeSquare(square);
          return (
            <button
              key={square}
              className="xiangqiSquare"
              type="button"
              tabIndex={focused === square ? 0 : -1}
              ref={(button) => {
                buttons.current[index] = button;
              }}
              onFocus={() => setFocused(square)}
              onKeyDown={(event) => {
                const column = index % 9;
                const direction: Record<string, number | false> = {
                  ArrowLeft: column > 0 && -1,
                  ArrowRight: column < 8 && 1,
                  ArrowUp: index >= 9 && -9,
                  ArrowDown: index < 81 && 9,
                };
                const offset = direction[event.key];
                if (
                  offset === undefined ||
                  event.altKey ||
                  event.ctrlKey ||
                  event.metaKey ||
                  !event.shiftKey
                )
                  return;
                event.preventDefault();
                if (offset) buttons.current[index + offset]?.focus({ preventScroll: true });
              }}
              aria-label={piece ? `${name} ${piece.color} ${piece.role}` : name}
              aria-pressed={selected === square}
              data-last={last?.from === square ? "from" : last?.to === square ? "to" : undefined}
              data-preview={preview?.from === square || preview?.to === square || undefined}
              data-legal={(settings.legalMoves && destinations?.has(square)) || undefined}
              onClick={() => select(square, piece)}
            >
              {piece ? <XiangqiPiece piece={piece} style={settings.pieces} /> : null}
            </button>
          );
        })}
      </div>
      <AnalysisMoveArrows
        arrows={arrowMoves.map(({ from, to }, index) => ({
          from: point(from),
          to: point(to),
          best: index === 0,
        }))}
        files={9}
        ranks={10}
      />
      {settings.coordinates ? (
        <div className="xiangqiFiles" aria-hidden="true">
          {Array.from(flipped ? "ihgfedcba" : "abcdefghi", (file) => (
            <span key={file}>{file}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
};
