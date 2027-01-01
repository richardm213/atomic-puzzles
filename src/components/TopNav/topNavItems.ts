import {
  CONNECT_FOUR_ANALYSIS_PATH,
  STANDARD_ANALYSIS_PATH,
  XIANGQI_ANALYSIS_ALIAS,
  XIANGQI_ANALYSIS_PATH,
} from "../../../shared/seo";

export type NavItem = {
  to: string;
  label: string;
  isActive: (pathname: string) => boolean;
  hideInCompactNav?: boolean;
  linkToPage?: boolean;
  children?: {
    to: string;
    label: string;
    isActive: (pathname: string) => boolean;
  }[];
};

const tournamentLink = (id: string, label: string) => {
  const path = `/tournaments/${id}`;
  return {
    to: `${path}/main`,
    label,
    isActive: (pathname: string) => pathname === path || pathname.startsWith(`${path}/`),
  };
};

const featuredTournaments = [
  tournamentLink("awc2026", "AWC 2026"),
  tournamentLink("aso2026", "ASO 2026"),
];

export const navItems: NavItem[] = [
  {
    to: "/rankings",
    label: "Rankings",
    linkToPage: true,
    isActive: (pathname) => pathname === "/rankings" || pathname.startsWith("/rankings/"),
    children: [
      {
        to: "/rankings",
        label: "Monthly rankings",
        isActive: (pathname) => pathname === "/rankings",
      },
      {
        to: "/rankings/yearly",
        label: "Yearly rankings",
        isActive: (pathname) => pathname === "/rankings/yearly",
      },
      {
        to: "/rankings/tour",
        label: "Atomic Chess Tour",
        isActive: (pathname) => pathname.startsWith("/rankings/tour"),
      },
      {
        to: "/rankings/puzzles",
        label: "Puzzle rankings",
        isActive: (pathname) => pathname === "/rankings/puzzles",
      },
      {
        to: "/rankings/coins",
        label: "Coin rankings",
        isActive: (pathname) => pathname === "/rankings/coins",
      },
      {
        to: "/rankings/openings",
        label: "Opening rankings",
        isActive: (pathname) => pathname === "/rankings/openings",
      },
    ],
  },
  {
    to: "/solve",
    label: "Puzzles",
    linkToPage: true,
    isActive: (pathname) =>
      pathname === "/solve" ||
      pathname.startsWith("/solve/") ||
      pathname.startsWith("/puzzles/") ||
      pathname === "/dashboard",
    children: [
      {
        to: "/solve",
        label: "Solve puzzles",
        isActive: (pathname) =>
          pathname === "/solve" ||
          pathname.startsWith("/solve/guest/") ||
          (/^\/solve\/[^/]+$/.test(pathname) &&
            pathname !== "/solve/sets" &&
            pathname !== "/solve/custom-sets" &&
            pathname !== "/solve/leaderboard" &&
            pathname !== "/solve/history"),
      },
      {
        to: "/dashboard",
        label: "Puzzle dashboard",
        isActive: (pathname) => pathname === "/dashboard" || pathname === "/solve/history",
      },
      {
        to: "/solve/sets",
        label: "Puzzle sets",
        isActive: (pathname) => pathname === "/solve/sets",
      },
      {
        to: "/solve/custom-sets",
        label: "Custom sets",
        isActive: (pathname) => pathname === "/solve/custom-sets",
      },
      {
        to: "/tactical-motifs",
        label: "Tactical motifs",
        isActive: (pathname) => /^\/tactical-motifs\/?$/.test(pathname),
      },
      {
        to: "/puzzles/endgames",
        label: "Endgame practice",
        isActive: (pathname) => pathname === "/puzzles/endgames",
      },
      {
        to: "/puzzles/submit",
        label: "Submit puzzles",
        isActive: (pathname) => pathname === "/puzzles/submit",
      },
      {
        to: "/puzzles/review",
        label: "Puzzle queue",
        isActive: (pathname) => pathname === "/puzzles/review",
      },
    ],
  },
  {
    to: "/recent",
    label: "Games",
    hideInCompactNav: true,
    isActive: (pathname) =>
      pathname === "/recent" ||
      pathname === "/matches" ||
      pathname.startsWith("/match/") ||
      pathname.startsWith("/matches/") ||
      pathname === "/h2h" ||
      pathname.startsWith("/h2h/"),
    children: [
      {
        to: "/recent",
        label: "Game search",
        isActive: (pathname) =>
          pathname === "/recent" ||
          pathname === "/matches" ||
          pathname.startsWith("/match/") ||
          pathname.startsWith("/matches/"),
      },
      {
        to: "/h2h",
        label: "H2H",
        isActive: (pathname) => pathname === "/h2h" || pathname.startsWith("/h2h/"),
      },
    ],
  },
  {
    to: "/tournaments",
    label: "Tournaments",
    hideInCompactNav: true,
    isActive: (pathname) =>
      pathname === "/tournaments" ||
      pathname.startsWith("/tournaments/") ||
      pathname === "/arenas" ||
      pathname === "/calendar" ||
      pathname === "/betting",
    children: [
      {
        to: "/tournaments",
        label: "Tournament archive",
        isActive: (pathname) =>
          pathname === "/tournaments" ||
          (pathname.startsWith("/tournaments/") &&
            !featuredTournaments.some((tournament) => tournament.isActive(pathname))),
      },
      ...featuredTournaments,
      {
        to: "/arenas",
        label: "Arena archive",
        isActive: (pathname) => pathname === "/arenas",
      },
      {
        to: "/calendar",
        label: "Arena calendar",
        isActive: (pathname) => pathname === "/calendar",
      },
      {
        to: "/betting",
        label: "Betting",
        isActive: (pathname) => pathname === "/betting",
      },
    ],
  },
  {
    to: "/community",
    label: "Community",
    hideInCompactNav: true,
    isActive: (pathname) =>
      pathname.startsWith("/community/") ||
      pathname === "/comments" ||
      pathname === "/shop" ||
      pathname.startsWith("/shop/") ||
      pathname === "/users" ||
      pathname.startsWith("/users/"),
    children: [
      {
        to: "/users",
        label: "Players",
        isActive: (pathname) => pathname === "/users" || pathname.startsWith("/users/"),
      },
      {
        to: "/community/puzzles",
        label: "Puzzle votes",
        isActive: (pathname) => pathname === "/community/puzzles",
      },
      {
        to: "/community/users",
        label: "User activity",
        isActive: (pathname) => pathname === "/community/users",
      },
      {
        to: "/comments",
        label: "Comments",
        isActive: (pathname) => pathname === "/comments",
      },
      {
        to: "/shop",
        label: "Shop",
        isActive: (pathname) => pathname === "/shop" || pathname.startsWith("/shop/"),
      },
    ],
  },
  {
    to: "/analysis",
    label: "Analysis",
    linkToPage: true,
    isActive: (pathname) =>
      pathname === "/analysis" ||
      pathname === STANDARD_ANALYSIS_PATH ||
      pathname === CONNECT_FOUR_ANALYSIS_PATH ||
      pathname === XIANGQI_ANALYSIS_PATH ||
      pathname === XIANGQI_ANALYSIS_ALIAS ||
      pathname === "/practice" ||
      pathname === "/practice/standard" ||
      pathname === "/openings",
    children: [
      {
        to: "/analysis",
        label: "Analysis board",
        isActive: (pathname) => pathname === "/analysis",
      },
      {
        to: "/openings",
        label: "Openings",
        isActive: (pathname) => pathname === "/openings",
      },
      {
        to: "/practice",
        label: "Practice",
        isActive: (pathname) => pathname === "/practice",
      },
    ],
  },
];
