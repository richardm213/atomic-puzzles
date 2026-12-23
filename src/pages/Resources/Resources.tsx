import "./Resources.css";

import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { faDiscord, faYoutube } from "@fortawesome/free-brands-svg-icons";
import {
  faArrowUpRightFromSquare,
  faChessKnight,
  faPeopleGroup,
  faPuzzlePiece,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { HOUSE_DISCORD_INVITE } from "../../../shared/domain/referrals";
import { Seo } from "../../components/Seo/Seo";

type Resource = { name: string; href: string; description?: string };

const discordServers: Resource[] = [
  {
    name: "Atomic Puzzles",
    href: "https://discord.gg/9ZxKCjEE2R",
    description: "Site discussion, puzzles and community events.",
  },
  {
    name: "Atomic Theory",
    href: "https://discord.gg/Gk44vNwRNk",
    description: "JakeStateFarm’s atomic chess community.",
  },
  {
    name: "The House",
    href: HOUSE_DISCORD_INVITE,
    description:
      "After joining, open #role-assignment and select the Atomic role to access the atomic channels.",
  },
];

const videos: Resource[] = [
  {
    name: "JSF – Atomic Theory",
    href: "https://www.youtube.com/@JSFAtomicTheory",
    description: "Opening theory, gameplay and championship coverage.",
  },
  {
    name: "Puredication",
    href: "https://www.youtube.com/@puredication",
    description: "Atomic World Championship match commentary.",
  },
  {
    name: "Wolfram",
    href: "https://www.youtube.com/@wolfram5002",
    description: "Tournament recordings and atomic streams.",
  },
  {
    name: "Natso",
    href: "https://www.youtube.com/@natsochess",
    description: "Historic championship finals and commentary.",
  },
  {
    name: "Tipau",
    href: "https://www.youtube.com/user/tipau",
    description: "Atomic instruction and World Championship finals.",
  },
  {
    name: "ProgramFOX",
    href: "https://www.youtube.com/@programfox0409",
    description: "Chess variant videos and tournament commentary.",
  },
];

const play: Resource[] = [
  {
    name: "Lichess",
    href: "https://lichess.org/variant/atomic",
    description: "Play atomic chess online.",
  },
  {
    name: "Chess.com",
    href: "https://www.chess.com/variants/atomic",
    description: "Play the Atomic variant.",
  },
  {
    name: "PyChess",
    href: "https://www.pychess.org/variants/atomic",
    description: "Atomic and Atomic960.",
  },
  {
    name: "Atomic Theory",
    href: "https://atomicchesstheory.com/play-online",
    description: "Play atomic variants, including Atomic960, WolfRandom and Duck Atomic.",
  },
];

const puzzles: Resource[] = [
  {
    name: "PyChess puzzles",
    href: "https://www.pychess.org/puzzle/atomic",
    description: "Atomic tactical puzzles.",
  },
  {
    name: "ChessVariants Training",
    href: "https://chessvariants.training/Puzzle/Atomic",
    description: "Atomic puzzles and training.",
  },
  {
    name: "Ars Atomica",
    href: "https://illion-atomic.netlify.app/resources/",
    description: "Advanced atomic theory and learning resources.",
  },
  {
    name: "AtomicDB",
    href: "https://belzedar.duckdns.org/atomicdb/",
    description: "Atomic opening analysis and evaluations.",
  },
];

const teams = [
  ["lichess-atomic", "Lichess Atomic"],
  ["atomic-wc", "Atomic WC"],
  ["atomic-chess-tour", "Atomic Chess Tour"],
  ["the-atomic-chess-league", "Atomic Chess League"],
  ["atomic-theory", "Atomic Theory"],
  ["wolfrandom-atomic-game", "WolfRandom Atomic"],
  ["the-house-discord-server", "The House Discord Server"],
  ["atomic-chess-theoreticians", "Atomic Chess Theoreticians"],
  ["239pu-explosion-team", "[239Pu] Explosion Team"],
  ["atomic-titans", "Atomic Titans"],
  ["atomic-for-fun", "Atomic for Fun"],
  ["-atomic-world-championship-awc-", "Atomic World Championship AWC"],
  ["atomic-addiction", "Atomic Addiction"],
  ["atomic-academy", "Atomic Academy"],
  ["elite-atomic", "Elite Atomic"],
  ["atomic-chess-academy", "Atomic Chess Academy"],
  ["atomic-super-dragons", "Atomic Super Dragons"],
  ["artist-atomic", "Artist Atomic"],
  ["atomic-dinosaurs", "Atomic Dinosaurs"],
  ["atomic-swiss-lichess", "Atomic Swiss Lichess"],
  ["blossom-atomic", "Blossom Atomic"],
  ["world-atomic-front", "World Atomic Front"],
  ["team-atomic-no-requirements-to-join", "Team Atomic"],
  ["team-atomic-ta", "Team Atomic (TA)"],
  ["atomicindo", "Atomicindo"],
  ["atomic-hyper-players", "Atomic Hyper Players"],
  ["the-atomic-titled-players-team", "Atomic Titled Players’ Team"],
  ["top-atomic", "Top Atomic"],
  ["world-atomic-league", "World Atomic League"],
  ["the-atomic-squad-", "The Atomic Squad"],
  ["atomic-battle", "Atomic Battle"],
  ["atomic-boomers", "Atomic Boomers"],
  ["atomic-chess", "Atomic Chess"],
  ["chess-atomic-champion", "Chess Atomic Champion"],
  ["team-atomicindonesia", "Team Atomic Indonesia"],
  ["15-second-atomic-wc", "15-second Atomic WC"],
  ["venusaurbeedrill-atomic-team", "VenusaurBeedrill Atomic Team"],
  ["nuclear-atomic-team", "Nuclear Atomic Team"],
  ["fruit-salad-atomic", "Fruit Salad Atomic"],
  ["atomic-farmers", "Atomic Farmers"],
  ["atomic-challenger", "Atomic Challenger"],
  ["atomic-2100", "Atomic 2100+"],
  ["turkiye-atomic-hayranlar", "Türkiye Atomic Hayranları"],
  ["-elite-atomic-forces-", "Elite Atomic Forces"],
  ["the-atomic-revolution", "The Atomic Revolution"],
  ["hyper-atomic-wc", "Hyper Atomic WC"],
  ["watb-official-team", "WATB Official Team"],
].map(([id, name]) => ({ name: name ?? "", href: `https://lichess.org/team/${id}` }));

const ResourceGroup = ({
  title,
  icon,
  resources,
  wide = false,
}: {
  title: string;
  icon: IconDefinition;
  resources: readonly Resource[];
  wide?: boolean;
}) => (
  <section className={`panel resourceGroup${wide ? " resourceGroupWide" : ""}`}>
    <h2>
      <FontAwesomeIcon icon={icon} aria-hidden="true" /> {title}
    </h2>
    <ul>
      {resources.map(({ name, href, description }) => (
        <li key={href}>
          <a href={href} target="_blank" rel="noreferrer">
            <strong>{name}</strong>
            <FontAwesomeIcon icon={faArrowUpRightFromSquare} aria-hidden="true" />
            {description ? <span>{description}</span> : null}
          </a>
        </li>
      ))}
    </ul>
    {wide ? (
      <a
        className="resourceBrowseTeams"
        href="https://lichess.org/team/search?text=atomic"
        target="_blank"
        rel="noreferrer"
      >
        Browse all atomic teams on Lichess
        <FontAwesomeIcon icon={faArrowUpRightFromSquare} aria-hidden="true" />
      </a>
    ) : null}
  </section>
);

export const ResourcesPage = () => (
  <div className="page resourcesPage">
    <Seo
      title="Atomic Chess Resources"
      description="Atomic chess teams, communities, videos, playing sites and puzzle resources."
      path="/resources"
    />
    <h1>Atomic chess resources</h1>
    <div className="resourcesGrid">
      <ResourceGroup title="Play atomic chess" icon={faChessKnight} resources={play} />
      <ResourceGroup title="Puzzles and theory" icon={faPuzzlePiece} resources={puzzles} />
      <ResourceGroup title="Discord servers" icon={faDiscord} resources={discordServers} />
      <ResourceGroup title="YouTube channels" icon={faYoutube} resources={videos} />
      <ResourceGroup title="Lichess teams" icon={faPeopleGroup} resources={teams} wide />
    </div>
  </div>
);
