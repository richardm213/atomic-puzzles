import { faStar } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { nextUtcDay } from "../../../shared/domain/playerOfDay";
import { BannedPlayerIcon } from "../../components/BannedPlayerMark/BannedPlayerMark";
import { modeLabels } from "../../constants/matches";
import { fetchArchiveJson } from "../../lib/archive/client";
import type { PlayerOfDay } from "../../lib/archive/types";

export const HomePlayerOfDay = () => {
  const { data: player } = useQuery({
    queryKey: ["player-of-day"],
    queryFn: ({ signal }) =>
      fetchArchiveJson<PlayerOfDay | null>(
        new URLSearchParams({ resource: "player_of_day" }),
        signal,
      ),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: "always",
    refetchInterval: () => {
      const now = Date.now();
      return nextUtcDay(now) - now;
    },
  });
  if (!player) return null;

  const stats = [
    player.rating && {
      label: `${modeLabels[player.rating.tc]} rating`,
      value: Math.round(player.rating.value).toLocaleString(),
    },
    player.games > 0 && { label: "Games", value: player.games.toLocaleString() },
    player.firstPlayedAt !== null && {
      label: "First game",
      value: String(new Date(player.firstPlayedAt).getUTCFullYear()),
    },
  ];
  return (
    <section className="homeDailyPlayer" aria-labelledby="home-daily-player-title">
      <h2 id="home-daily-player-title">
        <FontAwesomeIcon icon={faStar} aria-hidden="true" />
        Player of the day
      </h2>
      <div className="homeDailyPlayerCard">
        <div>
          <h3>
            <Link to="/@/$username" params={{ username: player.username }}>
              {player.username}
            </Link>
            {player.banned ? <BannedPlayerIcon /> : null}
          </h3>
          {player.aliases.length > 0 ? <p>Also plays as {player.aliases.join(", ")}</p> : null}
        </div>
        {stats.some(Boolean) ? (
          <dl aria-label="Archive statistics">
            {stats.map((stat) =>
              stat ? (
                <div key={stat.label}>
                  <dt>{stat.label}</dt>
                  <dd>{stat.value}</dd>
                </div>
              ) : null,
            )}
          </dl>
        ) : null}
      </div>
    </section>
  );
};
