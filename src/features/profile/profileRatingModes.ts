import {
  atomic960Enabled,
  createModeRecord,
  type Mode,
  publicModeOptions,
} from "../../constants/matches";
import type { RatingDisplayByMode } from "../../hooks/usePlayerProfileData";

const mainSlotCount = 3;
const profileRatingModes = publicModeOptions.filter(
  (mode) => atomic960Enabled || mode !== "atomic960",
);
const optionalModes: readonly Mode[] = profileRatingModes.filter(
  (mode) => mode === "rapid" || mode === "wolfrandom" || mode === "atomic960",
);
const fourthSlotOptions: readonly Mode[] = [...optionalModes, "ultrabullet"];

export const getProfileRatingSlotOptions = (slotIndex: number): readonly Mode[] =>
  slotIndex < mainSlotCount ? profileRatingModes : fourthSlotOptions;

const representativeClockSeconds: Record<Mode, number> = {
  ultrabullet: 15,
  hyperbullet: 30,
  bullet: 60,
  blitz: 180,
  rapid: 600,
  wolfrandom: 180,
  atomic960: 180,
};
const minimumProfileActivity = 50 * representativeClockSeconds.blitz;

export const automaticProfileRatingSlot = "auto" as const;
export type ProfileRatingSlotPreference = Mode | typeof automaticProfileRatingSlot;
export type ProfileRatingSlotPreferences = [
  ProfileRatingSlotPreference,
  ProfileRatingSlotPreference,
  ProfileRatingSlotPreference,
  ProfileRatingSlotPreference,
];

export const defaultProfileRatingSlotPreferences: ProfileRatingSlotPreferences = [
  automaticProfileRatingSlot,
  automaticProfileRatingSlot,
  automaticProfileRatingSlot,
  automaticProfileRatingSlot,
];

// When activity is tied, preserve standard ratings ahead of optional ratings.
const mainSlotPriority = (mode: Mode) =>
  optionalModes.includes(mode) ? 0 : profileRatingModes.indexOf(mode) + 1;

/**
 * Resolve four customizable rating slots. The regular minimum is the equivalent
 * of 50 Blitz games at 3+0. Hyper and Ultra qualify at that stage if they
 * have the most clock-weighted activity. The three-slot fallback also
 * considers Hyper and below-minimum modes.
 */
export const getVisibleProfileRatingModes = (
  ratings: RatingDisplayByMode,
  slotPreferences: ProfileRatingSlotPreferences = defaultProfileRatingSlotPreferences,
): Mode[] => {
  const activity = createModeRecord(
    (mode) => ratings[mode].gamesPlayed * representativeClockSeconds[mode],
  );
  const playedModes = profileRatingModes
    .filter((mode) => ratings[mode].gamesPlayed > 0)
    .sort(
      (a, b) =>
        activity[b] - activity[a] || representativeClockSeconds[a] - representativeClockSeconds[b],
    );
  const favoriteMode = playedModes[0];
  const meetsMinimum = (mode: Mode) => activity[mode] >= minimumProfileActivity;
  const qualifiedModes = playedModes.filter(
    (mode) =>
      meetsMinimum(mode) &&
      (mode === favoriteMode || (mode !== "hyperbullet" && mode !== "ultrabullet")),
  );

  const mainModes = new Set(
    [...qualifiedModes]
      .sort((a, b) => activity[b] - activity[a] || mainSlotPriority(b) - mainSlotPriority(a))
      .slice(0, mainSlotCount),
  );
  const remaining = qualifiedModes.filter((mode) => !mainModes.has(mode));
  const fourthMode = remaining.find((mode) => optionalModes.includes(mode));
  const automaticOrder = [
    ...profileRatingModes.filter((mode) => mainModes.has(mode)),
    ...(fourthMode ? [fourthMode] : []),
    ...remaining.filter((mode) => mode !== fourthMode),
  ];

  // Reserve valid manual choices before assigning automatic slots.
  const assignedModes = new Set<Mode>();
  const pinnedModes = slotPreferences.map((mode, slotIndex) => {
    if (
      mode === automaticProfileRatingSlot ||
      assignedModes.has(mode) ||
      !getProfileRatingSlotOptions(slotIndex).includes(mode) ||
      !meetsMinimum(mode)
    )
      return undefined;
    assignedModes.add(mode);
    return mode;
  });

  const selected: Mode[] = [];
  pinnedModes.forEach((pinnedMode, slotIndex) => {
    const allowed = slotIndex < mainSlotCount ? profileRatingModes : optionalModes;
    const mode =
      pinnedMode ??
      automaticOrder.find(
        (candidate) => allowed.includes(candidate) && !assignedModes.has(candidate),
      );
    if (!mode) return;
    assignedModes.add(mode);
    selected.push(mode);
  });

  const slotsToFill = mainSlotCount - selected.length;
  if (slotsToFill <= 0) return selected;
  const fallbackModes = playedModes.filter(
    (mode) => !assignedModes.has(mode) && (mode !== "ultrabullet" || mode === favoriteMode),
  );
  return [...selected, ...fallbackModes.slice(0, slotsToFill)];
};
