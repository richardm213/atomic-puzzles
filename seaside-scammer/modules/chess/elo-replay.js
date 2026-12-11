import { readFileSync } from "node:fs";
import sharp from "sharp";
import { castlingSide } from "chessops/chess";
import { parseFen } from "chessops/fen";
import { kingCastlesTo, parseUci, roleToChar, rookCastlesTo } from "chessops/util";
import { Atomic } from "chessops/variant";

import { moveDurationsMilliseconds } from "../../../src/lib/games/moveTimes.ts";
import { formatArchiveRating, parseEloClock } from "./elo-archive.js";

const pieceAsset = readFileSync(
  new URL("../../../public/images/home-puzzles/cburnett.svg", import.meta.url),
  "utf8",
);
const pieceDefs = [...pieceAsset.matchAll(/<symbol id="([wb][PNBRQK])"[^>]*>(.*?)<\/symbol>/gs)]
  .map(([, id, paths]) => `<g id="${id}">${paths}</g>`)
  .join("");

const cell = 48;
const left = 12;
const top = 42;
const width = cell * 8 + left * 2;
const height = top + cell * 8 + 40;
const squareX = (square) => left + (square % 8) * cell;
const squareY = (square) => top + (7 - Math.floor(square / 8)) * cell;
const font = 'font-family="DejaVu Sans, Arial, sans-serif"';
const squareColors = ["#e1e1c4", "#78967c"];
const highlightColors = ["#e4da83", "#b0b361"];
const boardSquares = Array.from({ length: 64 }, (_, square) => ({
  x: squareX(square),
  y: squareY(square),
  shade: ((square % 8) + Math.floor(square / 8) + 1) % 2,
}));
const board = boardSquares
  .map(
    ({ x, y, shade }) =>
      `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${squareColors[shade]}"/>`,
  )
  .join("");

const slideFrames = [0.25, 0.75];
const slideFrameTime = 40;
const typicalMoveTime = 800;

const number = (value) => (Number.isFinite(value) ? value : null);

function replayDelays(moveTimes) {
  const recorded = moveTimes.filter((duration) => duration !== null).sort((a, b) => a - b);
  const middle = Math.floor(recorded.length / 2);
  const median = recorded.length
    ? (recorded[middle] + recorded[Math.floor((recorded.length - 1) / 2)]) / 2
    : typicalMoveTime;

  return moveTimes.map((duration) => {
    if (duration === null) return typicalMoveTime;
    let delay = duration;
    if (median > typicalMoveTime) {
      delay =
        duration < median / 2 ? Math.min(duration, 400) : (duration * typicalMoveTime) / median;
    }
    return Math.round(Math.max(180, Math.min(2_000, delay)) / 10) * 10;
  });
}

function clockText(milliseconds) {
  if (milliseconds === null) return "—";
  const seconds = Math.ceil(Math.max(milliseconds, 0) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const xmlText = (value) =>
  value.replace(/[&<>]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]);

function clockRow(side, player, time, y, active) {
  const label = player
    ? `${player.name} · ${formatArchiveRating(player)}`
    : side === "white"
      ? "White"
      : "Black";
  const labelSize = Math.max(10, Math.min(14, Math.floor((width - 92) / (label.length * 0.65))));
  return `<text x="14" y="${y + 19}" ${font} font-size="${labelSize}" font-weight="600" fill="#d6e4df">${xmlText(label)}</text>
   <rect x="${width - left - 66}" y="${y}" width="66" height="26" rx="5" fill="${active ? "#466657" : "#27313a"}"/>
   <text x="${width - left - 33}" y="${y + 18}" ${font} font-size="15" font-weight="700" text-anchor="middle" fill="#fbf5df">${clockText(time)}</text>`;
}

function drawPiece(piece, x, y) {
  const id = piece.color[0] + roleToChar(piece.role).toUpperCase();
  return `<use xlink:href="#${id}" transform="translate(${x} ${y}) scale(${cell / 45})"/>`;
}

function frame(
  position,
  clocks,
  { lastMove = [], slides = [], progress = 0, players, orientation = "white" } = {},
) {
  const topSide = orientation === "white" ? "black" : "white";
  const displaySquare = (square) => (orientation === "white" ? square : 63 - square);
  const pieces = [...position.board]
    .filter(([square]) => !slides.some(([from]) => from === square))
    .map(([square, piece]) =>
      drawPiece(piece, squareX(displaySquare(square)), squareY(displaySquare(square))),
    )
    .join("");
  const slidingPieces = slides
    .map(([from, to]) => {
      const source = displaySquare(from);
      const target = displaySquare(to);
      const x = squareX(source) + (squareX(target) - squareX(source)) * progress;
      const y = squareY(source) + (squareY(target) - squareY(source)) * progress;
      return drawPiece(position.board.get(from), x, y);
    })
    .join("");
  const marked = lastMove
    .map((square) => {
      const { x, y, shade } = boardSquares[displaySquare(square)];
      return `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${highlightColors[shade]}"/>`;
    })
    .join("");
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}">
    <defs>${pieceDefs}</defs>
    <rect width="${width}" height="${height}" rx="10" fill="#17222b"/>
    ${clockRow(topSide, players?.[topSide], clocks[topSide], 9, position.turn === topSide)}
    ${board}${marked}${pieces}${slidingPieces}
    ${clockRow(orientation, players?.[orientation], clocks[orientation], height - 35, position.turn === orientation)}
  </svg>`);
}

function startReplay(game) {
  const position = game.initial_fen
    ? Atomic.fromSetup(parseFen(game.initial_fen).unwrap()).unwrap()
    : Atomic.default();
  const { minutes, increment } = parseEloClock(game.time_control);
  const initialClock = game.clocks?.length || game.move_ts?.length ? minutes * 60_000 : null;
  const clocks = { white: initialClock, black: initialClock };
  const moveTimes = moveDurationsMilliseconds({ ...game, time_control: `${minutes}+${increment}` });
  return { position, clocks, moveTimes, increment, lastMove: [] };
}

export function archivedMove(position, uci) {
  const move = parseUci(uci);
  if (!move || !("from" in move) || !position.isLegal(move)) {
    throw new Error("The archive contains an invalid Atomic move.");
  }
  return move;
}

function moveSquares(position, move) {
  const castle = castlingSide(position, move);
  const to = castle ? kingCastlesTo(position.turn, castle) : move.to;
  return [move.from, to];
}

function playMove(replay, game, index, move, squares) {
  const { position, clocks, increment, moveTimes } = replay;
  const side = position.turn;
  position.play(move);
  const duration = moveTimes[index];
  clocks[side] =
    number(game.clocks?.[index]) ??
    (clocks[side] !== null && duration !== null
      ? Math.max(0, clocks[side] + increment * 1_000 - duration)
      : null);
  replay.lastMove = squares;
}

export function positionAtPly(game, ply) {
  const replay = startReplay(game);
  for (let index = 0; index < ply; index++) {
    const move = archivedMove(replay.position, game.moves[index]);
    playMove(replay, game, index, move, moveSquares(replay.position, move));
  }
  return replay;
}

export function renderMovePosition({ position, clocks, lastMove }, players) {
  return sharp(frame(position, clocks, { lastMove, players, orientation: position.turn }))
    .png()
    .toBuffer();
}

export function buildEloReplay(game) {
  const replay = startReplay(game);
  const { position, clocks, moveTimes } = replay;
  const moveDelays = replayDelays(moveTimes);
  const frames = [];
  const delays = [];
  let settled = frame(position, clocks);

  for (const [index, uci] of game.moves.entries()) {
    const move = archivedMove(position, uci);
    const side = position.turn;
    const castle = castlingSide(position, move);
    const lastMove = moveSquares(position, move);
    const slides = [lastMove];
    if (castle) {
      slides.push([position.castles.rook[side][castle], rookCastlesTo(side, castle)]);
    }

    frames.push(settled);
    delays.push(moveDelays[index] - slideFrames.length * slideFrameTime);
    for (const progress of slideFrames) {
      frames.push(frame(position, clocks, { lastMove, slides, progress }));
      delays.push(slideFrameTime);
    }

    playMove(replay, game, index, move, lastMove);
    settled = frame(position, clocks, { lastMove });
  }

  frames.push(settled);
  delays.push(5_000);

  return { frames, delays };
}

export function renderEloReplay({ frames, delays }) {
  return sharp(frames, { join: { animated: true } })
    .gif({ delay: delays, loop: 1, colours: 48, dither: 0, effort: 1 })
    .toBuffer();
}
