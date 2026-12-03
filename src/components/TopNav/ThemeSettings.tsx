import { faChevronLeft } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import {
  isShopThemePalette,
  SHOP_ITEM_COSTS,
  SHOP_THEME_ITEMS,
  type ShopThemePalette,
} from "../../../shared/domain/coins";
import {
  canUseSiteTexture,
  type ColorMode,
  CUSTOM_THEMES,
  DEFAULT_SITE_TEXTURE_COLORS,
  getTextureColorPreviews,
  getThemeTexture,
  isDarkOnlyTheme,
  SITE_TEXTURE_LABELS,
  SITE_THEME_LABELS,
  type SiteTexture,
  type Theme,
  useAppSettings,
} from "../../context/AppSettings";
import { useAuth } from "../../context/AuthContext";
import {
  redemptionHistoryQueryOptions,
  shopThemeAccessQueryOptions,
} from "../../lib/coins/coinQueries";
import { getErrorMessage } from "../../utils/errors";
import { normalizeUsername } from "../../utils/playerNames";

export const ThemeSettings = ({
  hasAllSiteThemes,
  onBack,
  onOpenShop,
}: {
  hasAllSiteThemes: boolean;
  onBack: () => void;
  onOpenShop: () => void;
}) => {
  const {
    theme,
    setTheme,
    colorMode,
    setColorMode,
    siteTexture,
    setSiteTexture,
    siteTextureColors,
    setSiteTextureColors,
  } = useAppSettings();
  const { isAuthenticated, user, login } = useAuth();
  const username = normalizeUsername(user?.username);
  const [unlockTheme, setUnlockTheme] = useState<ShopThemePalette | null>(null);
  const redCharcoalAccess = useQuery({
    ...shopThemeAccessQueryOptions(username, SHOP_THEME_ITEMS.ruby),
    enabled: isAuthenticated && !hasAllSiteThemes,
  });
  const amethystAccess = useQuery({
    ...shopThemeAccessQueryOptions(username, SHOP_THEME_ITEMS.amethyst),
    enabled: isAuthenticated && !hasAllSiteThemes,
  });
  const purchases = useQuery({
    ...redemptionHistoryQueryOptions(username),
    enabled: isAuthenticated && !hasAllSiteThemes,
  });
  const themeAccess = { ruby: redCharcoalAccess, amethyst: amethystAccess };
  const ownedThemes = {
    ruby: isAuthenticated && redCharcoalAccess.data === true,
    amethyst: isAuthenticated && amethystAccess.data === true,
  };
  const themeChoices = hasAllSiteThemes
    ? CUSTOM_THEMES
    : (Object.keys(SHOP_THEME_ITEMS) as ShopThemePalette[]);
  const unlockAccess = unlockTheme ? themeAccess[unlockTheme] : null;
  const accessError = unlockAccess?.error ?? redCharcoalAccess.error ?? amethystAccess.error;
  const allowedTextures = (Object.keys(SITE_TEXTURE_LABELS) as SiteTexture[]).filter((texture) =>
    canUseSiteTexture(
      texture,
      hasAllSiteThemes,
      ownedThemes,
      isAuthenticated ? purchases.data : undefined,
    ),
  );
  const activeTexture = siteTexture === "auto" ? getThemeTexture(theme) : siteTexture;
  const defaultColors = getTextureColorPreviews(theme, activeTexture);
  const hasTextureColors =
    activeTexture !== "auto" &&
    activeTexture !== "plain" &&
    allowedTextures.includes(activeTexture);

  return (
    <div className="navSettingsBoardPage navSettingsThemePage">
      <div className="navSettingsPageHeader">
        <button
          className="navSettingsBackButton"
          type="button"
          onClick={onBack}
          aria-label="Back to site settings"
        >
          <FontAwesomeIcon icon={faChevronLeft} aria-hidden="true" />
        </button>
        <span>Theme settings</span>
      </div>
      <div className="navSettingsSection navSettingsStack">
        <div className="navSettingsAppearanceGrid">
          <div className="navSettingsField">
            <label className="navSettingsLabel" htmlFor="site-theme-select">
              Theme
            </label>
            <select
              id="site-theme-select"
              value={hasAllSiteThemes || isShopThemePalette(theme) ? theme : "default"}
              disabled={redCharcoalAccess.isFetching || amethystAccess.isFetching}
              onChange={(event) => {
                const nextTheme = event.target.value as Theme;
                setUnlockTheme(null);
                if (!hasAllSiteThemes && isShopThemePalette(nextTheme) && !ownedThemes[nextTheme]) {
                  if (!isAuthenticated) {
                    void login(window.location.pathname + window.location.search);
                    return;
                  }
                  if (themeAccess[nextTheme].isError) void themeAccess[nextTheme].refetch();
                  setUnlockTheme(nextTheme);
                  return;
                }
                setTheme(nextTheme);
              }}
            >
              <option value="default">{SITE_THEME_LABELS.default}</option>
              {themeChoices.map((palette) => (
                <option key={palette} value={palette}>
                  {SITE_THEME_LABELS[palette]}
                </option>
              ))}
            </select>
            {unlockTheme && unlockAccess?.data === false ? (
              <Link to="/shop" onClick={onOpenShop}>
                Unlock {SITE_THEME_LABELS[unlockTheme]} ·{" "}
                {SHOP_ITEM_COSTS[SHOP_THEME_ITEMS[unlockTheme]]} coins
              </Link>
            ) : null}
            {accessError ? (
              <p role="alert">{getErrorMessage(accessError, "Unable to check theme ownership.")}</p>
            ) : null}
          </div>
          <div className="navSettingsField">
            <label className="navSettingsLabel" htmlFor="site-color-mode-select">
              Color mode
            </label>
            <select
              id="site-color-mode-select"
              value={colorMode}
              disabled={isDarkOnlyTheme(theme)}
              onChange={(event) => setColorMode(event.target.value as ColorMode)}
            >
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </div>
        </div>
        <div className="navSettingsField">
          <label className="navSettingsLabel" htmlFor="site-texture-select">
            Background texture
          </label>
          <select
            id="site-texture-select"
            value={allowedTextures.includes(siteTexture) ? siteTexture : "plain"}
            onChange={(event) => setSiteTexture(event.target.value as SiteTexture)}
          >
            {allowedTextures.map((texture) => (
              <option key={texture} value={texture}>
                {SITE_TEXTURE_LABELS[texture]}
              </option>
            ))}
          </select>
        </div>
        {hasTextureColors ? (
          <>
            <div className="navColorInputs">
              {(["primary", "secondary"] as const).map((role) => (
                <label key={role} className="navColorField">
                  <span>{role === "primary" ? "Texture A" : "Texture B"}</span>
                  <input
                    type="color"
                    value={siteTextureColors[role] ?? defaultColors[role]}
                    onChange={(event) => {
                      const value = event.target.value;
                      setSiteTextureColors((current) => ({ ...current, [role]: value }));
                    }}
                  />
                </label>
              ))}
            </div>
            <button
              type="button"
              className="navSecondaryButton"
              disabled={!siteTextureColors.primary && !siteTextureColors.secondary}
              onClick={() => setSiteTextureColors(DEFAULT_SITE_TEXTURE_COLORS)}
            >
              Reset texture colors
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
};
