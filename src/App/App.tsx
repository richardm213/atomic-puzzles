import "./App.css";

import { Outlet, useMatches } from "@tanstack/react-router";

import { CoinEarnedToast } from "../components/CoinEarnedToast/CoinEarnedToast";
import { TopNav } from "../components/TopNav/TopNav";
import { AuthProvider } from "../context/AuthContext";
import { VariantBoardSettingsProvider } from "../context/VariantBoardSettings";
import { usePreserveScrollOnSelectChange } from "../hooks/usePreserveScrollOnSelectChange";
import { SiteAppearanceProvider } from "./SiteTextureAppearance";

const pageCanvas = (path: string) => {
  if (path === "/") return "home";
  if (/^\/shop(\/|$)/.test(path)) return "shop";
  if (/^\/(tournaments|arenas|calendar|match)(\/|$)/.test(path)) return "events";
  if (
    /^\/(analysis|anlaysis|game|practice|openings)(\/|$)/.test(path) ||
    /^\/solve\/(\$|guest\/|set\/|custom\/|dashboard\/)/.test(path) ||
    path === "/puzzles/endgames"
  ) {
    return "board";
  }
  return "directory";
};

export const App = () => {
  usePreserveScrollOnSelectChange();
  const canvas = useMatches({ select: (matches) => pageCanvas(matches.at(-1)?.fullPath ?? "/") });

  return (
    <AuthProvider>
      <SiteAppearanceProvider>
        <VariantBoardSettingsProvider>
          <div className="appShell" data-page-canvas={canvas}>
            <a className="skipLink" href="#main-content">
              Skip to content
            </a>
            <TopNav />
            <CoinEarnedToast />
            <main id="main-content" className="appMain" tabIndex={-1}>
              <Outlet />
            </main>
          </div>
        </VariantBoardSettingsProvider>
      </SiteAppearanceProvider>
    </AuthProvider>
  );
};
