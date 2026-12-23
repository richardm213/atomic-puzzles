import "./Resources.css";

import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { faDiscord, faYoutube } from "@fortawesome/free-brands-svg-icons";
import {
  faArrowUpRightFromSquare,
  faChessKnight,
  faMicrochip,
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
  {
    name: "Belzedar Labs",
    href: "https://discord.gg/YK4wZ3Xtpv",
    description: "AtomicDB, engine development and distributed analysis.",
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
];

const analysisTools: Resource[] = [
  {
    name: "AtomicDB",
    href: "https://belzedar.duckdns.org/atomicdb/",
    description: "Atomic opening analysis and evaluations.",
  },
  {
    name: "Provari",
    href: "https://solvedchess.com/provari",
    description: "Open-source proof engine for forced wins in atomic chess and other variants.",
  },
];

const teamEntries = [
  ["lichess-atomic", "Lichess Atomic"],
  ["atomic-wc", "Atomic World Championship"],
  ["atomic-chess-tour", "Atomic Chess Tour"],
  ["the-atomic-chess-league", "Atomic Chess League"],
  ["atomic-rapid-championship", "Atomic Rapid Championship"],
  ["atomic960-tournament", "Atomic960 Tournament"],
  ["atomic960-swiss", "Atomic960 Swiss"],
  ["hyper-atomic-wc", "Hyper Atomic WC"],
  ["atomic-theory", "Atomic Theory"],
  ["wolfrandom-atomic-game", "WolfRandom Atomic"],
  ["the-house-discord-server", "The House Discord Server"],
  ["atomic-chess-theoreticians", "Atomic Chess Theoreticians"],
] as const;
const teams: Resource[] = teamEntries.map(([id, name]) => ({
  name,
  href: `https://lichess.org/team/${id}`,
}));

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
      <ResourceGroup
        title="Analysis and engines"
        icon={faMicrochip}
        resources={analysisTools}
        wide
      />
      <ResourceGroup title="Discord servers" icon={faDiscord} resources={discordServers} />
      <ResourceGroup title="YouTube channels" icon={faYoutube} resources={videos} />
      <ResourceGroup title="Lichess teams" icon={faPeopleGroup} resources={teams} wide />
    </div>
  </div>
);
