import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { CONNECT_FOUR_FILES } from "../../../shared/domain/connectFour";

type OpeningIndex = {
  source: string;
  sourceUrl: string;
  games: number;
  openingPlies: number;
  firstMoves: number[];
};

const readDatabase = async <T,>(file: string, signal: AbortSignal): Promise<T> => {
  const response = await fetch(`${import.meta.env.BASE_URL}connect-four-openings/${file}.json`, {
    signal,
  });
  if (!response.ok) throw new Error("Opening database unavailable");
  return response.json() as Promise<T>;
};

const gameCount = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });

export const ConnectFourOpeningExplorer = ({
  sequence,
  onPlay,
}: {
  sequence: string;
  onPlay: (file: number) => void;
}) => {
  const [expanded, setExpanded] = useState(false);
  const index = useQuery({
    queryKey: ["connect-four-openings", "index"],
    queryFn: ({ signal }) => readDatabase<OpeningIndex>("index", signal),
    enabled: expanded,
    staleTime: Infinity,
  });
  const firstColumn = sequence[0];
  const inRange = sequence.length < (index.data?.openingPlies ?? 6);
  const shard = useQuery({
    queryKey: ["connect-four-openings", firstColumn],
    queryFn: ({ signal }) => readDatabase<Record<string, number[]>>(firstColumn!, signal),
    enabled: expanded && Boolean(firstColumn) && inRange,
    staleTime: Infinity,
  });
  const counts = inRange
    ? firstColumn
      ? shard.data?.[sequence]
      : index.data?.firstMoves
    : undefined;
  const rows = counts
    ? CONNECT_FOUR_FILES.flatMap((name, file) => {
        const red = counts[file * 3] ?? 0;
        const draws = counts[file * 3 + 1] ?? 0;
        const yellow = counts[file * 3 + 2] ?? 0;
        const games = red + draws + yellow;
        return games ? [{ name, file, red, draws, yellow, games }] : [];
      }).sort((left, right) => right.games - left.games)
    : [];
  const failure = index.isError ? index : firstColumn && inRange && shard.isError ? shard : null;

  return (
    <details
      className="connectFourExplorer"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>Opening explorer</summary>
      {expanded ? (
        <div className="connectFourExplorerBody">
          {failure ? (
            <p className="connectFourSolverMessage">
              <span role="status">Opening database unavailable.</span>
              <button type="button" onClick={() => void failure.refetch()}>
                Retry
              </button>
            </p>
          ) : index.isPending || (firstColumn && inRange && shard.isPending) ? (
            <p role="status">Loading openings…</p>
          ) : rows.length ? (
            <div className="connectFourExplorerTable">
              <table className="analysisExplorerTable" aria-label="Connect Four opening results">
                <thead>
                  <tr>
                    <th>Move</th>
                    <th>Games</th>
                    <th>Red</th>
                    <th>Draw</th>
                    <th>Yellow</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ name, file, red, draws, yellow, games }) => (
                    <tr key={name}>
                      <td>
                        <button
                          type="button"
                          className="analysisExplorerMoveButton"
                          onClick={() => onPlay(file)}
                          aria-label={`Play column ${name}`}
                        >
                          {name}
                        </button>
                      </td>
                      <td>{gameCount.format(games)}</td>
                      <td>{percent.format(red / games)}</td>
                      <td>{percent.format(draws / games)}</td>
                      <td>{percent.format(yellow / games)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p role="status">
              {inRange
                ? "No games found for this line."
                : `Explorer covers the first ${index.data?.openingPlies} moves.`}
            </p>
          )}
          {index.data ? (
            <p className="connectFourExplorerSource">
              <a href={index.data.sourceUrl}>{index.data.source}</a>
              {` · ${gameCount.format(index.data.games)} games`}
            </p>
          ) : null}
        </div>
      ) : null}
    </details>
  );
};
