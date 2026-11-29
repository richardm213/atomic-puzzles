import { faChevronLeft } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { SHOP_ITEM_COSTS } from "../../../shared/domain/coins";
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
  redCharcoalAccessQueryOptions,
  redemptionHistoryQueryOptions,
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
  const [showRedCharcoalUnlock, setShowRedCharcoalUnlock] = useState(false);
  const themeAccess = useQuery({
    ...redCharcoalAccessQueryOptions(username),
    enabled: isAuthenticated && !hasAllSiteThemes,
  });
  const purchases = useQuery({
    ...redemptionHistoryQueryOptions(username),
    enabled: isAuthenticated && !hasAllSiteThemes,
  });
  const ownsRedCharcoal = isAuthenticated && themeAccess.data === true;
  const allowedTextures = (Object.keys(SITE_TEXTURE_LABELS) as SiteTexture[]).filter((texture) =>
    canUseSiteTexture(
      texture,
      hasAllSiteThemes,
      ownsRedCharcoal,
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
              value={hasAllSiteThemes || theme === "ruby" ? theme : "default"}
              disabled={themeAccess.isFetching}
              onChange={(event) => {
                const nextTheme = event.target.value as Theme;
                setShowRedCharcoalUnlock(false);
                if (!hasAllSiteThemes && !ownsRedCharcoal && nextTheme === "ruby") {
                  if (!isAuthenticated) {
                    void login(window.location.pathname + window.location.search);
                    return;
                  }
                  if (themeAccess.isError) void themeAccess.refetch();
                  setShowRedCharcoalUnlock(true);
                  return;
                }
                setTheme(nextTheme);
              }}
            >
              <option value="default">{SITE_THEME_LABELS.default}</option>
              {(hasAllSiteThemes ? CUSTOM_THEMES : (["ruby"] as const)).map((palette) => (
                <option key={palette} value={palette}>
                  {SITE_THEME_LABELS[palette]}
                </option>
              ))}
            </select>
            {showRedCharcoalUnlock && themeAccess.data === false ? (
              <Link to="/shop" onClick={onOpenShop}>
                Unlock Red Charcoal · {SHOP_ITEM_COSTS.theme_red_charcoal} coins
              </Link>
            ) : null}
            {themeAccess.error ? (
              <p role="alert">
                {getErrorMessage(themeAccess.error, "Unable to check theme ownership.")}
              </p>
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
