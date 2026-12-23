import "./Home.css";

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ComponentProps } from "react";

import { HOME_DESCRIPTION, HOME_STRUCTURED_DATA, HOME_TITLE } from "../../../shared/seo";
import { Seo } from "../../components/Seo/Seo";
import {
  tournamentCatalogQueryOptions,
  tournamentChampionsQueryOptions,
} from "../../lib/matches/tournamentQueries";
import { getTournamentRouteId } from "../../lib/matches/tournaments";
import { appAssetPath } from "../../utils/appAssetPath";
import { HomeAltCheck } from "./HomeAltCheck";
import { HomeDirectory } from "./HomeDirectory";
import { HomeHeroLead } from "./HomeHeroLead";
import { HomePlayerOfDay } from "./HomePlayerOfDay";
import { HomePuzzleArtwork } from "./HomePuzzleArtwork";
import { HomeReferral } from "./HomeReferral";
import { HomeTournamentRaffle } from "./HomeTournamentRaffle";

const HomeNavigationLink = ({ href, className, children }: ComponentProps<"a">) => (
  <Link to={href ?? "/"} className={className ?? ""}>
    {children}
  </Link>
);

export const HomePage = () => {
  const catalogQuery = useQuery(tournamentCatalogQueryOptions());
  const championsQuery = useQuery(tournamentChampionsQueryOptions());
  const champions = championsQuery.data ?? {};
  const featuredTournaments = (catalogQuery.data ?? [])
    .filter(
      (tournament) =>
        tournament.status === "available" && tournament.homeFeatureOrder !== undefined,
    )
    .sort((left, right) => Number(left.homeFeatureOrder) - Number(right.homeFeatureOrder))
    .map((tournament, index) => ({
      href: `/tournaments/${getTournamentRouteId(tournament.id)}`,
      title: tournament.headingTitle || `${tournament.seriesName} ${tournament.year}`,
      champion: champions[tournament.id],
      trophy:
        index === 0 && tournament.trophyAssetPath
          ? appAssetPath(tournament.trophyAssetPath.replace(/\.png$/i, ".webp"))
          : undefined,
    }));

  return (
    <div className="homePage">
      <Seo
        title={HOME_TITLE}
        description={HOME_DESCRIPTION}
        path="/"
        structuredData={HOME_STRUCTURED_DATA}
      />
      <section className="homeHero" aria-labelledby="home-title">
        <HomeHeroLead LinkComponent={HomeNavigationLink} />

        <HomePuzzleArtwork />
      </section>

      <div className="homeRewards">
        <HomeTournamentRaffle />
        <HomeReferral />
      </div>
      <HomePlayerOfDay />
      <HomeAltCheck />
      <HomeDirectory tournaments={featuredTournaments} LinkComponent={HomeNavigationLink} />
    </div>
  );
};
