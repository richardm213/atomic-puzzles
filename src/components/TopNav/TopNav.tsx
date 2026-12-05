import "./TopNav.css";

import {
  faBars,
  faBell,
  faChartLine,
  faChevronDown,
  faChevronLeft,
  faClipboardCheck,
  faCoins,
  faFlask,
  faGear,
  faListCheck,
  faRightFromBracket,
  faRightToBracket,
  faTrophy,
  faUser,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";

import { SHOP_THEME_ITEMS } from "../../../shared/domain/coins";
import { PUZZLE_ADMIN_USERNAME } from "../../../shared/domain/puzzles/puzzleAdmin";
import {
  CONNECT_FOUR_ANALYSIS_PATH,
  XIANGQI_ANALYSIS_ALIAS,
  XIANGQI_ANALYSIS_PATH,
} from "../../../shared/seo";
import {
  getBoardThemeColors,
  hasComplimentarySiteThemes,
  useAppSettings,
} from "../../context/AppSettings";
import { useAuth } from "../../context/AuthContext";
import { useNotificationInbox } from "../../hooks/useNotificationInbox";
import { isBoardSoundSet, playBoardSound } from "../../lib/boardSounds/boardSounds";
import { resetVisibleBoardSizes } from "../../lib/chess/boardSize";
import { formatCoinBalance } from "../../lib/coins/coinDisplay";
import { coinSummaryQueryOptions, shopThemeAccessQueryOptions } from "../../lib/coins/coinQueries";
import { appAssetPath } from "../../utils/appAssetPath";
import { getBrowserStorageItem, setBrowserStorageItem } from "../../utils/browserStorage";
import { normalizeUsername } from "../../utils/playerNames";
import { ConnectFourEngineSettings } from "./ConnectFourEngineSettings";
import { EngineSettings } from "./EngineSettings";
import { KeyboardShortcutSettings } from "./KeyboardShortcutSettings";
import { NavBrandMark } from "./NavBrandMark";
import { NavNotificationsPanel } from "./NavNotificationsPanel";
import { NavPlayerSearch } from "./NavPlayerSearch";
import { SiteSettings } from "./SiteSettings";
import { ThemeSettings } from "./ThemeSettings";
import { navItems } from "./topNavItems";
import { VariantBoardSettingsPanel } from "./VariantBoardSettingsPanel";

type OpenPanel =
  | { type: "navDropdown"; navItemTo: string }
  | { type: "notifications" }
  | { type: "profile" }
  | { type: "settings" };

const PROFILE_USERNAME_STORAGE_PREFIX = "atomic-puzzles.profile-username";
const NAV_DROPDOWN_CLOSE_DELAY_MS = 180;

const getStoredProfileUsername = (username: string | null | undefined): string => {
  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername || typeof window === "undefined") return "";

  return normalizeUsername(
    getBrowserStorageItem("local", `${PROFILE_USERNAME_STORAGE_PREFIX}.${normalizedUsername}`),
  );
};

const setStoredProfileUsername = (username: string, profileUsername: string): void => {
  const normalizedUsername = normalizeUsername(username);
  const normalizedProfileUsername = normalizeUsername(profileUsername);
  if (!normalizedUsername || !normalizedProfileUsername || typeof window === "undefined") return;

  setBrowserStorageItem(
    "local",
    `${PROFILE_USERNAME_STORAGE_PREFIX}.${normalizedUsername}`,
    normalizedProfileUsername,
  );
};

export const TopNav = () => {
  const [openPanel, setOpenPanel] = useState<OpenPanel | null>(null);
  const [settingsPage, setSettingsPage] = useState<
    "main" | "board" | "keyboard" | "engine" | "theme"
  >("main");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const topNavRef = useRef<HTMLElement | null>(null);
  const navDropdownRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const navDropdownCloseTimeoutRef = useRef<number | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const notificationsOpen = openPanel?.type === "notifications";
  const profileMenuOpen = openPanel?.type === "profile";
  const settingsOpen = openPanel?.type === "settings";
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { isAuthenticated, isLoading, user, login, logout } = useAuth();
  const {
    notifications,
    unreadCount: unreadNotificationCount,
    loading: notificationsLoading,
    marking: notificationsUpdating,
    error: notificationsError,
    markRead,
    openNotification,
  } = useNotificationInbox({
    isAuthenticated,
    username: user?.username,
    listOpen: notificationsOpen,
    pollUnread: true,
  });
  const coinSummaryQuery = useQuery({
    ...coinSummaryQueryOptions(user?.username ?? "anonymous"),
    enabled: isAuthenticated,
  });
  const {
    theme,
    setTheme,
    colorMode,
    pieceSet,
    setPieceSet,
    pieceSets,
    boardTheme,
    setBoardTheme,
    boardThemes,
    customLightSquare,
    setCustomLightSquare,
    customDarkSquare,
    setCustomDarkSquare,
    boardColorOverrideTheme,
    setBoardColorOverrideTheme,
    boardOverrideLightSquare,
    setBoardOverrideLightSquare,
    boardOverrideDarkSquare,
    setBoardOverrideDarkSquare,
    showBoardCoordinates,
    setShowBoardCoordinates,
    enableBoardPremoves,
    setEnableBoardPremoves,
    boardSoundsEnabled,
    setBoardSoundsEnabled,
    boardSoundSet,
    setBoardSoundSet,
    boardSoundSets,
    resetDisplaySettings,
    showCoinBalance,
  } = useAppSettings();
  const normalizedAuthUsername = normalizeUsername(user?.username);
  const hasAllSiteThemes = isAuthenticated && hasComplimentarySiteThemes(user?.username);
  const amethystAccess = useQuery({
    ...shopThemeAccessQueryOptions(normalizedAuthUsername, SHOP_THEME_ITEMS.amethyst),
    enabled: isAuthenticated && !hasAllSiteThemes && theme === "amethyst",
  });
  const [profileUsername, setProfileUsername] = useState(() =>
    getStoredProfileUsername(user?.username),
  );
  const isPuzzleTestPage =
    normalizedAuthUsername === PUZZLE_ADMIN_USERNAME &&
    /^\/admin\/puzzle-test(?:\/[^/]+)?\/?$/.test(pathname);
  const boardPath = pathname.replace(/\/$/, "");
  const boardVariant =
    boardPath === CONNECT_FOUR_ANALYSIS_PATH
      ? "connectFour"
      : boardPath === XIANGQI_ANALYSIS_PATH || boardPath === XIANGQI_ANALYSIS_ALIAS
        ? "xiangqi"
        : null;
  const showBoardSettings =
    boardVariant !== null ||
    isPuzzleTestPage ||
    pathname === "/solve" ||
    /^\/solve\/[^/]+$/.test(pathname) ||
    /^\/solve\/(?:set|custom|dashboard)\/[^/]+\/[^/]+$/.test(pathname) ||
    pathname.startsWith("/solve/guest/") ||
    pathname === "/analysis" ||
    pathname.startsWith("/analysis/") ||
    /^\/game\/[^/]+\/?$/.test(pathname) ||
    pathname === "/practice" ||
    pathname.startsWith("/practice/") ||
    pathname === "/puzzles/endgames" ||
    pathname === "/puzzles/submit";
  const boardSettingsHeader = (
    <div className="navSettingsPageHeader">
      <button
        className="navSettingsBackButton"
        type="button"
        onClick={() => setSettingsPage("main")}
        aria-label="Back to site settings"
      >
        <FontAwesomeIcon icon={faChevronLeft} aria-hidden="true" />
      </button>
      <span>Board settings</span>
    </div>
  );
  const activeBoardColors = getBoardThemeColors(
    boardTheme,
    customLightSquare,
    customDarkSquare,
    boardColorOverrideTheme,
    boardOverrideLightSquare,
    boardOverrideDarkSquare,
    colorMode,
  );
  const currentLocation = `${window.location.pathname}${window.location.search}${window.location.hash}`;

  useEffect(() => {
    if (!normalizedAuthUsername || !profileMenuOpen) {
      if (!normalizedAuthUsername) setProfileUsername("");
      return;
    }

    const storedProfileUsername = getStoredProfileUsername(normalizedAuthUsername);
    setProfileUsername(storedProfileUsername || normalizedAuthUsername);

    let cancelled = false;

    const loadProfileUsername = async () => {
      try {
        const { resolveProfileUsernameFromAliases } = await import("../../lib/archive/aliases");
        const resolvedProfileUsername =
          (await resolveProfileUsernameFromAliases(normalizedAuthUsername)) ||
          normalizedAuthUsername;
        if (cancelled) return;
        setProfileUsername(resolvedProfileUsername);
        setStoredProfileUsername(normalizedAuthUsername, resolvedProfileUsername);
      } catch {
        if (cancelled) return;
        setProfileUsername(normalizedAuthUsername);
        setStoredProfileUsername(normalizedAuthUsername, normalizedAuthUsername);
      }
    };

    void loadProfileUsername();

    return () => {
      cancelled = true;
    };
  }, [normalizedAuthUsername, profileMenuOpen]);

  useEffect(() => {
    if (isLoading || hasAllSiteThemes || theme === "default" || theme === "ruby") return;
    if (
      theme === "amethyst" &&
      isAuthenticated &&
      (amethystAccess.isPending || amethystAccess.data)
    )
      return;
    setTheme("default");
  }, [
    amethystAccess.data,
    amethystAccess.isPending,
    hasAllSiteThemes,
    isAuthenticated,
    isLoading,
    setTheme,
    theme,
  ]);

  const resolvedProfileUsername = profileUsername || normalizedAuthUsername;

  const clearNavDropdownCloseTimeout = useCallback((): void => {
    if (navDropdownCloseTimeoutRef.current === null) return;
    window.clearTimeout(navDropdownCloseTimeoutRef.current);
    navDropdownCloseTimeoutRef.current = null;
  }, []);

  const togglePanel = useCallback(
    (panel: OpenPanel): void => {
      clearNavDropdownCloseTimeout();
      setOpenPanel((currentPanel) => {
        if (currentPanel?.type !== panel.type) return panel;
        if (panel.type !== "navDropdown") return null;
        return currentPanel.type === "navDropdown" && currentPanel.navItemTo === panel.navItemTo
          ? null
          : panel;
      });
    },
    [clearNavDropdownCloseTimeout],
  );

  const openNavDropdownFor = useCallback(
    (navItemTo: string): void => {
      clearNavDropdownCloseTimeout();
      setOpenPanel({ type: "navDropdown", navItemTo });
    },
    [clearNavDropdownCloseTimeout],
  );

  const closeNavDropdown = useCallback((): void => {
    clearNavDropdownCloseTimeout();
    setOpenPanel((currentPanel) => (currentPanel?.type === "navDropdown" ? null : currentPanel));
  }, [clearNavDropdownCloseTimeout]);

  const scheduleNavDropdownClose = useCallback((): void => {
    clearNavDropdownCloseTimeout();
    navDropdownCloseTimeoutRef.current = window.setTimeout(() => {
      navDropdownCloseTimeoutRef.current = null;
      setOpenPanel((currentPanel) => (currentPanel?.type === "navDropdown" ? null : currentPanel));
    }, NAV_DROPDOWN_CLOSE_DELAY_MS);
  }, [clearNavDropdownCloseTimeout]);

  const handleBoardThemeChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    setBoardTheme(event.target.value);
    setBoardColorOverrideTheme("");
  };

  const handleCustomLightSquareChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const nextLight = event.target.value;

    setCustomLightSquare(nextLight);
    setCustomDarkSquare(activeBoardColors.dark);
    setBoardColorOverrideTheme("");
    setBoardOverrideLightSquare(activeBoardColors.light);
    setBoardOverrideDarkSquare(activeBoardColors.dark);
    setBoardTheme("custom");
  };

  const handleCustomDarkSquareChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const nextDark = event.target.value;

    setCustomLightSquare(activeBoardColors.light);
    setCustomDarkSquare(nextDark);
    setBoardColorOverrideTheme("");
    setBoardOverrideLightSquare(activeBoardColors.light);
    setBoardOverrideDarkSquare(activeBoardColors.dark);
    setBoardTheme("custom");
  };

  useEffect(() => clearNavDropdownCloseTimeout, [clearNavDropdownCloseTimeout]);

  useEffect(() => {
    setMobileMenuOpen(false);
    setSettingsPage("main");
    clearNavDropdownCloseTimeout();
    setOpenPanel(null);
  }, [clearNavDropdownCloseTimeout, pathname]);

  useEffect(() => {
    if (!settingsOpen) setSettingsPage("main");
  }, [settingsOpen]);

  useEffect(() => {
    if (!openPanel) return undefined;

    const handlePointerDown = (event: MouseEvent): void => {
      const panelElement =
        openPanel.type === "navDropdown"
          ? navDropdownRefs.current[openPanel.navItemTo]
          : openPanel.type === "notifications"
            ? notificationsRef.current
            : openPanel.type === "profile"
              ? profileMenuRef.current
              : settingsRef.current;

      if (panelElement?.contains(event.target as Node)) return;
      setOpenPanel(null);
    };
    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpenPanel(null);
    };

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [openPanel]);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;

    const handlePointerDown = (event: MouseEvent): void => {
      if (topNavRef.current?.contains(event.target as Node)) return;
      setMobileMenuOpen(false);
      clearNavDropdownCloseTimeout();
      setOpenPanel(null);
    };

    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        clearNavDropdownCloseTimeout();
        setOpenPanel(null);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [clearNavDropdownCloseTimeout, mobileMenuOpen]);

  return (
    <header className={`topNav ${mobileMenuOpen ? "mobileMenuOpen" : ""}`} ref={topNavRef}>
      <Link
        className={`homeBrand ${pathname === "/" ? "isActive" : ""}`}
        to="/"
        aria-label="Go to Atomic Puzzles home page"
        aria-current={pathname === "/" ? "page" : undefined}
      >
        <NavBrandMark {...(theme === "default" ? { originalMode: colorMode } : {})} />
        <span>Atomic Puzzles</span>
      </Link>
      <button
        className="mobileMenuButton"
        type="button"
        aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
        aria-expanded={mobileMenuOpen}
        aria-controls="top-nav-menu"
        onClick={() => {
          setMobileMenuOpen((open) => !open);
          clearNavDropdownCloseTimeout();
          setOpenPanel(null);
        }}
      >
        <FontAwesomeIcon icon={mobileMenuOpen ? faXmark : faBars} />
      </button>
      <div className="topNavCenter">
        <nav className="topNavLinks" id="top-nav-menu" aria-label="Main navigation">
          {navItems.map((item) => {
            const active = item.isActive(pathname);
            if (item.children) {
              const dropdownOpen =
                openPanel?.type === "navDropdown" && openPanel.navItemTo === item.to;
              return (
                <div
                  className={`navDropdown ${item.hideInCompactNav ? "compactNavHidden" : ""} ${active ? "isActive" : ""} ${
                    dropdownOpen ? "open" : ""
                  }`}
                  key={item.to}
                  ref={(element) => {
                    navDropdownRefs.current[item.to] = element;
                  }}
                  onPointerEnter={(event) => {
                    if (!mobileMenuOpen && event.pointerType === "mouse")
                      openNavDropdownFor(item.to);
                  }}
                  onPointerLeave={(event) => {
                    if (!mobileMenuOpen && event.pointerType === "mouse")
                      scheduleNavDropdownClose();
                  }}
                >
                  {item.linkToPage ? (
                    <>
                      <Link
                        className="navDropdownTrigger"
                        to={item.to}
                        activeOptions={{ exact: true }}
                        aria-current={pathname === item.to ? "page" : undefined}
                        onFocus={() => {
                          if (!mobileMenuOpen) openNavDropdownFor(item.to);
                        }}
                        onClick={() => {
                          closeNavDropdown();
                          setMobileMenuOpen(false);
                        }}
                      >
                        {item.label}
                      </Link>
                      <button
                        className="navDropdownTrigger navDropdownDisclosure"
                        type="button"
                        aria-label={`${item.label} submenu`}
                        aria-haspopup="menu"
                        aria-expanded={dropdownOpen}
                        onClick={() => togglePanel({ type: "navDropdown", navItemTo: item.to })}
                      >
                        <FontAwesomeIcon icon={faChevronDown} aria-hidden="true" />
                      </button>
                    </>
                  ) : (
                    <button
                      className="navDropdownTrigger"
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={dropdownOpen}
                      aria-current={active ? "page" : undefined}
                      onClick={() => togglePanel({ type: "navDropdown", navItemTo: item.to })}
                    >
                      {item.label}
                    </button>
                  )}
                  {dropdownOpen ? (
                    <div
                      className="navDropdownMenu"
                      role="menu"
                      aria-label={`${item.label} navigation`}
                    >
                      {item.children.map((child) => {
                        const childActive = child.isActive(pathname);
                        return (
                          <Link
                            key={child.to}
                            className={childActive ? "isActive" : ""}
                            to={child.to}
                            aria-current={childActive ? "page" : undefined}
                            role="menuitem"
                            onClick={() => {
                              closeNavDropdown();
                              setMobileMenuOpen(false);
                            }}
                          >
                            {child.label}
                          </Link>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            }

            return (
              <Link
                key={item.to}
                className={active ? "isActive" : ""}
                to={item.to}
                aria-current={active ? "page" : undefined}
                onClick={() => setMobileMenuOpen(false)}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <NavPlayerSearch onNavigate={() => setMobileMenuOpen(false)} />
        {isAuthenticated && showCoinBalance && coinSummaryQuery.data ? (
          <Link
            className="navCoinBalance"
            to="/shop"
            aria-label={`${formatCoinBalance(coinSummaryQuery.data.balance)} coins${
              coinSummaryQuery.data.dailyClaimAvailable ? ". Daily bonus available" : ""
            }. Open coin shop.`}
          >
            <img
              src={appAssetPath("/images/coins/gold-coin-stack-v2.png")}
              alt=""
              aria-hidden="true"
            />
            <span>{formatCoinBalance(coinSummaryQuery.data.balance)}</span>
          </Link>
        ) : null}
        {isAuthenticated ? (
          <div className="navNotifications" ref={notificationsRef}>
            <button
              className={`navNotificationsButton ${notificationsOpen ? "active" : ""}`}
              type="button"
              aria-label={
                unreadNotificationCount > 0
                  ? `${unreadNotificationCount} unread notifications`
                  : "Notifications"
              }
              aria-haspopup="dialog"
              aria-expanded={notificationsOpen}
              onClick={() => {
                setMobileMenuOpen(false);
                togglePanel({ type: "notifications" });
              }}
            >
              <FontAwesomeIcon icon={faBell} />
              {unreadNotificationCount > 0 ? (
                <span className="navNotificationCount">
                  {unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}
                </span>
              ) : null}
            </button>
            {notificationsOpen ? (
              <NavNotificationsPanel
                notifications={notifications}
                unreadCount={unreadNotificationCount}
                loading={notificationsLoading}
                updating={notificationsUpdating}
                error={notificationsError}
                onMarkAllRead={() => void markRead()}
                onOpenNotification={(notification) =>
                  void openNotification(notification, () => setOpenPanel(null))
                }
                onClose={() => setOpenPanel(null)}
              />
            ) : null}
          </div>
        ) : null}
        <div className="navAuth" aria-live="polite">
          {isAuthenticated && user ? (
            <div className="navProfileMenu" ref={profileMenuRef}>
              <button
                className={`navAuthProfileGroup ${profileMenuOpen ? "open" : ""}`}
                type="button"
                aria-label={`Open account menu for ${resolvedProfileUsername}`}
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                onClick={() => togglePanel({ type: "profile" })}
              >
                <span className="navAuthProfileIcon" aria-hidden="true">
                  <FontAwesomeIcon icon={faUser} />
                </span>
                <span className="navAuthProfile">{user.username}</span>
                <span className="navAuthProfileCaret" aria-hidden="true">
                  <FontAwesomeIcon icon={faChevronDown} />
                </span>
              </button>
              {profileMenuOpen ? (
                <div className="navProfileDropdown" role="menu" aria-label="Account menu">
                  <Link
                    className="navProfileDropdownItem"
                    to="/@/$username"
                    params={{ username: resolvedProfileUsername }}
                    role="menuitem"
                    onClick={() => setOpenPanel(null)}
                  >
                    <span className="navProfileDropdownIcon" aria-hidden="true">
                      <FontAwesomeIcon icon={faUser} />
                    </span>
                    View profile
                  </Link>
                  <Link
                    className="navProfileDropdownItem"
                    to="/tournaments/players/$username"
                    params={{ username: normalizeUsername(resolvedProfileUsername) }}
                    role="menuitem"
                    onClick={() => setOpenPanel(null)}
                  >
                    <span className="navProfileDropdownIcon" aria-hidden="true">
                      <FontAwesomeIcon icon={faTrophy} />
                    </span>
                    Tournament profile
                  </Link>
                  <Link
                    className="navProfileDropdownItem"
                    to="/dashboard"
                    role="menuitem"
                    onClick={() => setOpenPanel(null)}
                  >
                    <span className="navProfileDropdownIcon" aria-hidden="true">
                      <FontAwesomeIcon icon={faChartLine} />
                    </span>
                    Puzzle dashboard
                  </Link>
                  {normalizedAuthUsername === PUZZLE_ADMIN_USERNAME ? (
                    <>
                      <div className="navProfileDropdownDivider" role="separator" />
                      <Link
                        className="navProfileDropdownItem"
                        to="/admin/shop-redemptions"
                        role="menuitem"
                        onClick={() => setOpenPanel(null)}
                      >
                        <span className="navProfileDropdownIcon" aria-hidden="true">
                          <FontAwesomeIcon icon={faClipboardCheck} />
                        </span>
                        Shop redemptions
                      </Link>
                      <Link
                        className="navProfileDropdownItem"
                        to="/admin/game-analyses"
                        role="menuitem"
                        onClick={() => setOpenPanel(null)}
                      >
                        <span className="navProfileDropdownIcon" aria-hidden="true">
                          <FontAwesomeIcon icon={faListCheck} />
                        </span>
                        Game analyses
                      </Link>
                      <Link
                        className="navProfileDropdownItem"
                        to="/puzzles/recent"
                        role="menuitem"
                        onClick={() => setOpenPanel(null)}
                      >
                        <span className="navProfileDropdownIcon" aria-hidden="true">
                          <FontAwesomeIcon icon={faUser} />
                        </span>
                        Recent puzzles
                      </Link>
                      <Link
                        className="navProfileDropdownItem"
                        to="/admin/markets"
                        role="menuitem"
                        onClick={() => setOpenPanel(null)}
                      >
                        <span className="navProfileDropdownIcon" aria-hidden="true">
                          <FontAwesomeIcon icon={faCoins} />
                        </span>
                        Markets
                      </Link>
                      <Link
                        className="navProfileDropdownItem"
                        to="/admin/puzzle-test/{-$puzzleId}"
                        params={{ puzzleId: undefined }}
                        role="menuitem"
                        onClick={() => setOpenPanel(null)}
                      >
                        <span className="navProfileDropdownIcon" aria-hidden="true">
                          <FontAwesomeIcon icon={faFlask} />
                        </span>
                        Puzzle test
                      </Link>
                    </>
                  ) : null}
                  <div className="navProfileDropdownDivider" role="separator" />
                  <button
                    className="navProfileDropdownItem navProfileDropdownLogout"
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenPanel(null);
                      void logout();
                    }}
                  >
                    <span className="navProfileDropdownIcon" aria-hidden="true">
                      <FontAwesomeIcon icon={faRightFromBracket} />
                    </span>
                    Log out
                  </button>
                </div>
              ) : null}
            </div>
          ) : isLoading ? null : (
            <button className="navAuthButton" type="button" onClick={() => login(currentLocation)}>
              <FontAwesomeIcon icon={faRightToBracket} aria-hidden="true" />
              <span>Login</span>
            </button>
          )}
        </div>
        <div className="navSettings" ref={settingsRef}>
          <button
            className={`navSettingsButton ${settingsOpen ? "open" : ""}`}
            type="button"
            aria-label="Open settings"
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={() => togglePanel({ type: "settings" })}
          >
            <FontAwesomeIcon icon={faGear} aria-hidden="true" />
          </button>
          {settingsOpen ? (
            <div
              key={settingsPage}
              className={`navSettingsMenu${settingsPage === "keyboard" ? " keyboardSettingsPage" : ""}`}
              role="dialog"
              aria-label="Site settings"
            >
              {settingsPage === "main" ? (
                <SiteSettings
                  pathname={pathname}
                  showBoardSettings={showBoardSettings}
                  engineAvailable={boardVariant !== "xiangqi"}
                  isPuzzleTestPage={isPuzzleTestPage}
                  onOpenPage={setSettingsPage}
                />
              ) : null}
              {settingsPage === "keyboard" ? (
                <KeyboardShortcutSettings onBack={() => setSettingsPage("main")} />
              ) : null}
              {settingsPage === "theme" ? (
                <ThemeSettings
                  hasAllSiteThemes={hasAllSiteThemes}
                  onBack={() => setSettingsPage("main")}
                  onOpenShop={() => setOpenPanel(null)}
                />
              ) : null}
              {settingsPage === "engine" ? (
                <div className="navSettingsBoardPage">
                  <div className="navSettingsPageHeader">
                    <button
                      className="navSettingsBackButton"
                      type="button"
                      onClick={() => setSettingsPage("main")}
                      aria-label="Back to site settings"
                    >
                      <FontAwesomeIcon icon={faChevronLeft} aria-hidden="true" />
                    </button>
                    <span>Engine settings</span>
                  </div>
                  <div
                    className={`navSettingsSection navSettingsStack${boardVariant === "connectFour" ? " navConnectFourSettings" : ""}`}
                  >
                    {boardVariant === "connectFour" ? (
                      <ConnectFourEngineSettings />
                    ) : (
                      <EngineSettings
                        practice={pathname === "/practice" || pathname.startsWith("/practice/")}
                      />
                    )}
                  </div>
                </div>
              ) : null}
              {settingsPage === "board" && boardVariant ? (
                <div className="navSettingsBoardPage">
                  {boardSettingsHeader}
                  <VariantBoardSettingsPanel variant={boardVariant} />
                </div>
              ) : null}
              {settingsPage === "board" && !boardVariant ? (
                <div className="navSettingsBoardPage">
                  {boardSettingsHeader}
                  <div className="navSettingsSection navSettingsStack">
                    <label className="navSettingsCheckbox">
                      <span>Coordinates</span>
                      <input
                        type="checkbox"
                        checked={showBoardCoordinates}
                        onChange={(event) => setShowBoardCoordinates(event.target.checked)}
                      />
                    </label>
                    <label className="navSettingsCheckbox">
                      <span>Premoves</span>
                      <input
                        type="checkbox"
                        checked={enableBoardPremoves}
                        onChange={(event) => setEnableBoardPremoves(event.target.checked)}
                      />
                    </label>
                  </div>
                  <div className="navSettingsSection navSettingsStack">
                    <label className="navSettingsCheckbox">
                      <span>Board sounds</span>
                      <input
                        type="checkbox"
                        checked={boardSoundsEnabled}
                        onChange={(event) => setBoardSoundsEnabled(event.target.checked)}
                      />
                    </label>
                    <div className="navSettingsField">
                      <label className="navSettingsLabel" htmlFor="board-sound-set-select">
                        Sound set
                      </label>
                      <select
                        id="board-sound-set-select"
                        value={boardSoundSet}
                        onChange={(event) => {
                          if (isBoardSoundSet(event.target.value)) {
                            setBoardSoundSet(event.target.value);
                          }
                        }}
                      >
                        {boardSoundSets.map((entry) => (
                          <option key={entry.value} value={entry.value}>
                            {entry.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      className="navSecondaryButton navSoundPreviewButton"
                      onClick={() => playBoardSound(boardSoundSet, "move")}
                    >
                      Preview sound
                    </button>
                  </div>
                  <div className="navSettingsSection">
                    <label className="navSettingsLabel" htmlFor="piece-set-select">
                      Piece set
                    </label>
                    <select
                      id="piece-set-select"
                      value={pieceSet}
                      onChange={(event) => setPieceSet(event.target.value)}
                    >
                      {pieceSets.map((entry) => (
                        <option key={entry.value} value={entry.value}>
                          {entry.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="navSettingsSection">
                    <label className="navSettingsLabel" htmlFor="board-theme-select">
                      Board
                    </label>
                    <select
                      id="board-theme-select"
                      value={boardTheme}
                      onChange={handleBoardThemeChange}
                    >
                      {boardThemes.map((entry) => (
                        <option key={entry.value} value={entry.value}>
                          {entry.label}
                        </option>
                      ))}
                    </select>
                    <div className="navColorInputs">
                      <label className="navColorField" htmlFor="light-square-color">
                        <span>Light square</span>
                        <input
                          id="light-square-color"
                          type="color"
                          value={activeBoardColors.light}
                          onChange={handleCustomLightSquareChange}
                        />
                      </label>
                      <label className="navColorField" htmlFor="dark-square-color">
                        <span>Dark square</span>
                        <input
                          id="dark-square-color"
                          type="color"
                          value={activeBoardColors.dark}
                          onChange={handleCustomDarkSquareChange}
                        />
                      </label>
                    </div>
                    <div className="navBoardResetActions">
                      <button
                        type="button"
                        className="navSecondaryButton"
                        onClick={resetDisplaySettings}
                      >
                        Reset to defaults
                      </button>
                      <button
                        type="button"
                        className="navSecondaryButton"
                        onClick={resetVisibleBoardSizes}
                      >
                        Reset size
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
};
