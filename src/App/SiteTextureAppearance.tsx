import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect } from "react";

import { isShopTextureKey, SHOP_THEME_ITEMS } from "../../shared/domain/coins";
import {
  canUseSiteTexture,
  getTextureColorPreviews,
  getThemeTexture,
  hasComplimentarySiteThemes,
  useAppSettings,
} from "../context/AppSettings";
import { useAuth } from "../context/AuthContext";
import {
  redemptionHistoryQueryOptions,
  shopThemeAccessQueryOptions,
} from "../lib/coins/coinQueries";
import { normalizeUsername } from "../utils/playerNames";

export const SiteTextureAppearance = () => {
  const { theme, siteTexture, siteTextureColors } = useAppSettings();
  const { isAuthenticated, user } = useAuth();
  const username = normalizeUsername(user?.username);
  const hasAllThemes = isAuthenticated && hasComplimentarySiteThemes(username);
  const requestedTexture = siteTexture === "auto" ? getThemeTexture(theme) : siteTexture;
  const redCharcoalAccess = useQuery({
    ...shopThemeAccessQueryOptions(username, SHOP_THEME_ITEMS.ruby),
    enabled: isAuthenticated && !hasAllThemes && requestedTexture === "industrial",
  });
  const amethystAccess = useQuery({
    ...shopThemeAccessQueryOptions(username, SHOP_THEME_ITEMS.amethyst),
    enabled: isAuthenticated && !hasAllThemes && requestedTexture === "crystal",
  });
  const purchases = useQuery({
    ...redemptionHistoryQueryOptions(username),
    enabled: isAuthenticated && !hasAllThemes && isShopTextureKey(requestedTexture),
  });
  const texture = canUseSiteTexture(
    requestedTexture,
    hasAllThemes,
    {
      ruby: isAuthenticated && redCharcoalAccess.data === true,
      amethyst: isAuthenticated && amethystAccess.data === true,
    },
    isAuthenticated ? purchases.data : undefined,
  )
    ? siteTexture
    : "plain";
  const hasTexture = texture !== "plain" && requestedTexture !== "auto";
  const hasCustomColors =
    hasTexture && Boolean(siteTextureColors.primary || siteTextureColors.secondary);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.texture = texture;
    root.toggleAttribute("data-texture-colors", hasCustomColors);
    const defaultColors = getTextureColorPreviews(theme, requestedTexture);
    for (const role of ["primary", "secondary"] as const) {
      const property = `--site-texture-${role}`;
      if (hasTexture) {
        root.style.setProperty(property, siteTextureColors[role] ?? defaultColors[role]);
      } else {
        root.style.removeProperty(property);
      }
    }
  }, [hasCustomColors, hasTexture, requestedTexture, theme, texture, siteTextureColors]);

  return null;
};
