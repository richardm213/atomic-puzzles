import { faArrowRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { ComponentProps, ComponentType } from "react";

import { ATOMIC_CHESS_PATH } from "../../../shared/seo";
import { HomeAnchor } from "./HomeHeroLead";

type TournamentLink = {
  href: string;
  title: string;
  champion: string | undefined;
  trophy: string | undefined;
};

const otherLinks = [
  { href: "/resources", title: "Atomic chess resources" },
  { href: "/recent", title: "Game search" },
  { href: "/solve/sets", title: "Puzzle sets" },
  { href: "/rankings/puzzles", title: "Puzzle rankings" },
  { href: "/rankings/yearly", title: "Yearly rankings" },
  { href: "/arenas", title: "Arena archive" },
  { href: "/comments", title: "Site comments" },
] as const;

export const HomeDirectory = ({
  tournaments = [],
  LinkComponent = HomeAnchor,
}: {
  tournaments?: readonly TournamentLink[];
  LinkComponent?: ComponentType<ComponentProps<"a">>;
}) => {
  const [featured, ...otherTournaments] = tournaments;

  return (
    <div className="homeDirectory">
      <section className="homeTournaments" aria-labelledby="home-tournaments-title">
        <h2 id="home-tournaments-title">Tournaments</h2>
        {featured ? (
          <div className="homeFeaturedTournament">
            <div>
              <h3>
                <LinkComponent href={featured.href}>{featured.title}</LinkComponent>
              </h3>
              <p>
                {featured.champion ? `Won by ${featured.champion}` : "Brackets and match replays"}
              </p>
            </div>
            {featured.trophy ? (
              <img src={featured.trophy} alt="" width="76" height="100" decoding="async" />
            ) : null}
          </div>
        ) : null}
        {otherTournaments.length ? (
          <ul className="homeTournamentList">
            {otherTournaments.map(({ href, title, champion }) => (
              <li key={href}>
                <LinkComponent href={href}>{title}</LinkComponent>
                {champion ? <span>Won by {champion}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
        <LinkComponent className="homeTournamentArchive" href="/tournaments">
          Tournament archive <FontAwesomeIcon icon={faArrowRight} aria-hidden="true" />
        </LinkComponent>
      </section>

      <nav className="homeExplore" aria-labelledby="home-explore-title">
        <h2 id="home-explore-title">Explore</h2>
        <ul>
          <li>
            {/* The static guide is served at its canonical URL with a trailing slash. */}
            <HomeAnchor href={ATOMIC_CHESS_PATH}>Atomic chess guide</HomeAnchor>
          </li>
          {otherLinks.map(({ href, title }) => (
            <li key={href}>
              <LinkComponent href={href}>{title}</LinkComponent>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
};
