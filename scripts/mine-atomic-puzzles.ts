// Run with: npx --yes tsx --env-file=.env.local scripts/mine-atomic-puzzles.ts
// Preview by default. Use --output private/results.json to save the lines and engine scores.
// --queue inserts each verified puzzle at the front immediately, up to --limit (default 12).
// --skip advances through the archive. --review <file> rechecks saved starts against Turso.
// --turso-cli <path> uses a temporary read-only token instead of TURSO_MATCHES_AUTH_TOKEN.
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { createClient } from "@supabase/supabase-js";
import { INITIAL_FEN, makeFen } from "chessops/fen";
import { makeSanAndPlay } from "chessops/san";

import { getArchiveClient } from "../netlify/archive/client";
import { decodePackedTimeline, ratingsWithMatchOrientation } from "../netlify/archive/gameTimeline";
import {
  canonicalAtomicMoveUci,
  createAtomicPosition,
  moveFromUci,
  parseSolutionUciLines,
  serializeUciLinesToPgn,
  type UciSolutionLine,
} from "../shared/domain/chess/pgn";
import type { SupplementalEngineLine } from "../shared/domain/gameAnalysisVariations";
import { matchPuzzleGameHistory } from "../shared/domain/puzzles/gameHistory";
import { normalizePuzzlePlayers } from "../shared/domain/puzzles/puzzleSetMetadata";
import { validatePuzzleSubmission } from "../shared/domain/puzzles/puzzleSubmission";
import { startingFenKey } from "../shared/domain/puzzles/submissionDuplicates";
import { createGameAnalysisFillEngine } from "./game-analysis-fill-engine";

const { values } = parseArgs({
  options: {
    games: { type: "string", default: "240" },
    skip: { type: "string", default: "0" },
    limit: { type: "string", default: "12" },
    output: { type: "string" },
    review: { type: "string", multiple: true },
    queue: { type: "boolean", default: false },
    "turso-cli": { type: "string" },
  },
});
const gameLimit = Number(values.games);
const skip = Number(values.skip);
if (!Number.isSafeInteger(skip) || skip < 0)
  throw new Error("Use a nonnegative integer for --skip.");
const queueLimit = Number(values.limit);
if (![gameLimit, queueLimit].every((n) => Number.isSafeInteger(n) && n > 0)) {
  throw new Error("Use positive integer counts for --games and --limit.");
}
const db = createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});
const minimumRating = 2000;
const modes = new Map([
  [2, "blitz"],
  [1, "bullet"],
  [5, "rapid"],
  [0, "hyperbullet"],
]);

const recentGames = async () => {
  if (values["turso-cli"]) {
    // A short-lived, read-only token for this process only.
    process.env.TURSO_MATCHES_AUTH_TOKEN = execFileSync(
      values["turso-cli"],
      ["db", "tokens", "create", "matches", "--read-only", "--expiration", "1d"],
      { encoding: "utf8" },
    ).trim();
  }
  const archive = getArchiveClient();
  try {
    const games = [];
    for (const [mode, speed] of modes) {
      // Use the archive's mode/date index. Ratings are packed per game, independent of match ratings.
      const { rows } = await archive.execute({
        sql: `select m.start_ts,m.match_id,g.game_id,g.game_index,g.result,g.ratings,g.timeline,
          p1.username p1,p2.username p2,tc.value tc,t.value event
          from (select * from matches where mode=? and source in (0,1,2,3)
                order by start_ts desc limit ?) m
          join games g on g.match_id=m.id
          join players p1 on p1.id=m.player_1_id join players p2 on p2.id=m.player_2_id
          join time_controls tc on tc.id=g.time_control_id
          left join tournaments t on t.id=m.tournament_id
          where g.timeline is not null and g.ratings is not null and g.initial_fen is null
          order by m.start_ts desc,g.game_index desc`,
        args: [mode, Math.max(500, (skip + gameLimit) * 10)],
      });
      for (const row of rows) {
        const ratings = ratingsWithMatchOrientation(row);
        if (
          !ratings ||
          Math.min(ratings.p1_before_rating!, ratings.p2_before_rating!) < minimumRating
        )
          continue;
        const whiteFirst = !(Number(row.result) & 1);
        const { moves, move_ts } = decodePackedTimeline(row.timeline);
        if (!moves || moves.length < 12) continue;
        const timestamp = move_ts?.[0] ?? Number(row.start_ts);
        games.push({
          game_id: String(row.game_id),
          match_id: String(row.match_id),
          white_player: String(whiteFirst ? row.p1 : row.p2),
          black_player: String(whiteFirst ? row.p2 : row.p1),
          whiteRating: whiteFirst ? ratings.p1_before_rating : ratings.p2_before_rating,
          blackRating: whiteFirst ? ratings.p2_before_rating : ratings.p1_before_rating,
          event: String(row.event ?? ""),
          tc: String(row.tc),
          speed,
          timestamp: timestamp > 1e12 ? timestamp : Number(row.start_ts),
          moves,
        });
      }
    }
    return games.sort((a, b) => b.timestamp - a.timestamp).slice(skip, skip + gameLimit);
  } finally {
    archive.close();
  }
};

// Index the whole solution tree, including sidelines. Different game histories can
// transpose into a published puzzle after the first move.
const solutionPositions = (fen: string, solution: string) => {
  const positions = new Set<string>();
  const root = startingFenKey(fen);
  if (root) positions.add(root);
  for (const line of parseSolutionUciLines(fen, solution)) {
    const board = createAtomicPosition(fen);
    for (const entry of line) {
      const move = moveFromUci(board, entry.uci);
      if (!move) break;
      positions.add(startingFenKey(makeFen(board.toSetup()))!);
      board.play(move);
    }
  }
  return positions;
};

const existingPositions = async () => {
  const positions = new Set<string>();
  for (const table of ["puzzles", "puzzles_queue"]) {
    for (let offset = 0; ; offset += 500) {
      const query = db
        .from(table)
        .select("fen,solution")
        .order("id")
        .range(offset, offset + 499);
      if (table === "puzzles") query.is("deleted_at", null);
      const { data, error } = await query;
      if (error) throw error;
      for (const { fen, solution } of data) {
        for (const key of solutionPositions(fen, solution)) positions.add(key);
      }
      if (data.length < 500) break;
    }
  }
  return positions;
};

const replay = (moves: string[]) => {
  const board = createAtomicPosition(INITIAL_FEN);
  const fens = [INITIAL_FEN];
  const san = [];
  for (const uci of moves) {
    const move = moveFromUci(board, uci);
    if (!move || board.outcome()) return null;
    san.push(makeSanAndPlay(board, move));
    fens.push(makeFen(board.toSetup()));
  }
  return { san, fens };
};

// Scores are relative to the side to move. A second winning mate is a real alternative.
const clearChoice = ([best, second]: SupplementalEngineLine[], screening = false) => {
  if (!best || !second || best.depth !== second.depth || best.pv[0] === second.pv[0]) return false;
  if (best.mate !== null)
    return (
      best.mate > 0 &&
      best.mate <= 10 &&
      (second.mate !== null ? second.mate < 0 : (second.cp ?? Infinity) < 180)
    );
  if (best.cp === null || best.cp < (screening ? 140 : 180)) return false;
  if (second.mate !== null) return second.mate < 0;
  return (
    second.cp !== null &&
    second.cp < (screening ? 180 : 130) &&
    best.cp - second.cp >= (screening ? 100 : 160)
  );
};

type Search = ReturnType<typeof createGameAnalysisFillEngine>["search"];
const solve = async (search: Search, fen: string, nodes: number, tryAlternative = false) => {
  const board = createAtomicPosition(fen);
  const line: UciSolutionLine = [];
  const choices: {
    fen: string;
    best: SupplementalEngineLine;
    alternative: SupplementalEngineLine;
  }[] = [];
  const visited = new Set<string>();
  const solver = board.turn;
  let alternateDefense: number | undefined;
  for (let ply = 0; ply < 11; ply++) {
    const position = makeFen(board.toSetup());
    const key = startingFenKey(position)!;
    if (visited.has(key)) return null;
    visited.add(key);
    const lines = await search(position, 2, undefined, nodes);
    const [best, second] = lines;
    if (!best) return null;
    let selected = best;
    if (board.turn === solver) {
      if (!clearChoice(lines, nodes < 400_000)) break;
      choices.push({ fen: position, best, alternative: second! });
    } else {
      if (best.mate === null && (best.cp ?? 0) > (nodes < 400_000 ? -90 : -130)) return null;
      // Try a comparably strong defense if the main line runs out of unique decisions.
      if (
        tryAlternative &&
        alternateDefense === undefined &&
        second &&
        best.depth === second.depth &&
        ((best.cp !== null && second.cp !== null && best.cp - second.cp <= 50) ||
          (best.mate !== null && best.mate < 0 && best.mate === second.mate))
      ) {
        selected = second;
        alternateDefense = ply;
      }
    }
    const uci = canonicalAtomicMoveUci(board, selected.pv[0] ?? "");
    const move = uci && moveFromUci(board, uci);
    if (!uci || !move) return null;
    line.push({ uci, key: uci, annotation: "", retry: false });
    board.play(move);
    if (board.outcome()) {
      if (board.outcome()?.winner !== solver) return null;
      break;
    }
  }
  if (choices.length < 3) return null;
  // A puzzle ends with the solver's move. Require a complete finish for a mating line.
  const mate = board.outcome()?.winner === solver;
  if (choices[0]!.best.mate !== null && !mate) return null;
  line.length = choices.length * 2 - 1;
  const solution = serializeUciLinesToPgn(fen, [line]);
  const parsed = parseSolutionUciLines(fen, solution)[0];
  if (
    !parsed ||
    parsed.length !== line.length ||
    parsed.some((move, i) => move.uci !== line[i]!.uci)
  )
    return null;
  return { solution, choices, mate, alternateDefense };
};

const findLine = async (search: Search, fen: string, nodes: number) =>
  (await solve(search, fen, nodes)) ?? (await solve(search, fen, nodes, true));

const mine = async (
  search: Search,
  games: Awaited<ReturnType<typeof recentGames>>,
  existing: Set<string>,
) => {
  const candidates = [];
  let queued = 0;
  const proposed = new Map<string, number[]>();
  for (const file of values.review ?? []) {
    const saved = JSON.parse(await readFile(file, "utf8")) as {
      row: { game_id: string; position_moves: string[] };
    }[];
    for (const { row } of saved) {
      const plies = proposed.get(row.game_id) ?? [];
      plies.push(row.position_moves.length);
      proposed.set(row.game_id, plies);
    }
  }
  for (const [index, game] of games.entries()) {
    if (values.review && !proposed.has(game.game_id)) continue;
    const history = replay(game.moves);
    if (!history) {
      console.warn("Invalid game history", game.game_id);
      continue;
    }
    const { fens, san } = history;
    const starts = [];
    const requested = proposed.get(game.game_id);
    const keys = fens.map(startingFenKey);
    for (let ply = 6; ply < san.length; ply++) {
      const fen = fens[ply]!;
      const key = keys[ply]!;
      if (existing.has(key) || keys.indexOf(key) !== keys.lastIndexOf(key)) continue;
      if (requested) {
        if (requested.includes(ply)) starts.push(ply);
        continue;
      }
      const lines = await search(fen, 2, undefined, 20_000);
      if (clearChoice(lines, true) && (lines[0]!.mate === null || lines[0]!.mate >= 3))
        starts.push(ply);
    }
    for (const ply of starts) {
      const fen = fens[ply]!;
      if (!requested && !(await findLine(search, fen, 65_000))) continue;
      const nodes = requested || values.queue ? 2_000_000 : 400_000;
      const verified = await findLine(search, fen, nodes);
      if (!verified) continue;
      const { solution, choices, mate } = verified;
      if (
        validatePuzzleSubmission({ fen, solution, event: "", explanation: "" }).solution !==
        solution
      )
        continue;
      const positions = solutionPositions(fen, solution);
      if ([...positions].some((key) => existing.has(key))) continue;
      const prefix = matchPuzzleGameHistory(fen, san);
      if (!prefix || prefix.fen !== fen || prefix.moves.length !== ply) continue;
      const { game_id, match_id, white_player, black_player, event } = game;
      const row = {
        author: "admin",
        submitted_by: "admin",
        fen,
        solution,
        game_id,
        match_id,
        white_player,
        black_player,
        players: normalizePuzzlePlayers([white_player, black_player]),
        event,
        event_name: event,
        event_date: new Date(game.timestamp).toISOString().slice(0, 10),
        game_initial_fen: INITIAL_FEN,
        position_moves: prefix.moves,
        game_moves: san,
        explanation: "",
        opa_style: false,
        tags: [],
      };
      const candidate = {
        row,
        choices,
        mate,
        alternateDefense: verified.alternateDefense,
        tc: game.tc,
        speed: game.speed,
        whiteRating: game.whiteRating,
        blackRating: game.blackRating,
      };
      if (values.queue && queued < queueLimit) {
        // Refresh after a long scan in case a reviewer has added another puzzle.
        const current = await existingPositions();
        if ([...positions].some((key) => current.has(key))) continue;
        await enqueue(row);
        queued++;
      }
      candidates.push(candidate);
      for (const key of positions) existing.add(key);
      console.log("Candidate", game_id, solution);
      break;
    }
    console.log(`Scanned ${index + 1}/${games.length} ${game.game_id} (${starts.length} starts)`);
  }
  if (values.queue) console.log("New queue entries", queued);
  return candidates.sort(
    (a, b) => Number(b.mate) - Number(a.mate) || b.choices.length - a.choices.length,
  );
};

const enqueue = async (row: Awaited<ReturnType<typeof mine>>[number]["row"]) => {
  const { data: first, error: lookupError } = await db
    .from("puzzles_queue")
    .select("created_at")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (lookupError) throw lookupError;
  const front = first ? Date.parse(first.created_at) : Date.now();
  // The reviewer sorts oldest first. Leave every other submission in place.
  const { data: inserted, error } = await db
    .from("puzzles_queue")
    .insert({ ...row, created_at: new Date(front - 1000).toISOString() })
    .select("id")
    .single();
  if (error) throw error;
  const { data: saved, error: readError } = await db
    .from("puzzles_queue")
    .select("*")
    .order("created_at")
    .order("id")
    .limit(1)
    .single();
  if (readError) throw readError;
  if (
    saved.id !== inserted.id ||
    Object.entries(row).some(
      ([key, value]) => JSON.stringify(saved[key]) !== JSON.stringify(value),
    ) ||
    !matchPuzzleGameHistory(saved.fen, saved.position_moves, saved.game_initial_fen, true)
  ) {
    throw new Error("Queue verification failed. Check the inserted row before retrying.");
  }
  console.log("Queued", saved.id, saved.game_id, saved.solution);
};

const main = async () => {
  const [games, existing] = await Promise.all([recentGames(), existingPositions()]);
  console.log("Games", games.length, "Known positions", existing.size);
  const engines = "private/atomicdb-worker/Engines";
  const binary =
    process.env.GAME_ANALYSIS_FILL_ENGINE ??
    resolve(
      engines,
      (await readdir(engines)).find((name) => name.startsWith("Atomic-Stockfish-"))!,
    );
  const assets = "public/engines/atomic-stockfish";
  const temp = await mkdtemp(join(tmpdir(), "atomic-puzzles-"));
  try {
    const network = process.env.GAME_ANALYSIS_FILL_NETWORK ?? join(temp, "atomic-ft5-0p8B.nnue");
    if (!process.env.GAME_ANALYSIS_FILL_NETWORK) {
      const version = (await readdir(assets)).find((name) => name.startsWith("be45b9fc"));
      const file = join(assets, version!, "atomic-ft5-0p8B.nnue-gzip");
      await writeFile(
        network,
        execFileSync("gzip", ["-dc", file], { maxBuffer: 64 * 1024 * 1024 }),
      );
    }
    const engine = createGameAnalysisFillEngine(binary, network, 1);
    try {
      const candidates = await mine(engine.search, games, existing);
      if (values.output)
        await writeFile(values.output, JSON.stringify(candidates, null, 2), { flag: "wx" });
      console.log("Verified candidates", candidates.length);
    } finally {
      engine.stop();
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
};
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
