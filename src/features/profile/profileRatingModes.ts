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

const isFastMode = (mode: Mode): boolean => mode === "hyperbullet" || mode === "ultrabullet";

const getAutomaticOrder = (modesByActivity: Mode[], activity: Record<Mode, number>): Mode[] => {
  // On equal activity, a standard pool keeps its place over an optional pool.
  // If a stronger optional pool displaces a tied standard pool, the earlier row goes first.
  const standardPriority = (mode: Mode) =>
    optionalModes.includes(mode) ? 0 : profileRatingModes.indexOf(mode) + 1;
  const mainModes = new Set(
    [...modesByActivity]
      .sort((a, b) => activity[b] - activity[a] || standardPriority(b) - standardPriority(a))
      .slice(0, mainSlotCount),
  );
  const mainRows = profileRatingModes.filter((mode) => mainModes.has(mode));
  const remaining = modesByActivity.filter((mode) => !mainModes.has(mode));
  const fourthMode = remaining.find((mode) => optionalModes.includes(mode));
  return fourthMode
    ? [...mainRows, fourthMode, ...remaining.filter((mode) => mode !== fourthMode)]
    : [...mainRows, ...remaining];
};

/**
 * Resolve four customizable rating slots. The regular minimum is the equivalent
 * of 50 Blitz games at 3+0. Below-minimum modes can fill up to three slots.
 * Hyper and Ultra qualify automatically only as the favorite by games weighted
 * by clock length. The fourth row uses the strongest remaining optional pool.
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
  const automaticCandidates = playedModes.filter(
    (mode) => !isFastMode(mode) || mode === favoriteMode,
  );
  const meetsMinimum = (mode: Mode) => activity[mode] >= minimumProfileActivity;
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

  const automaticOrder = getAutomaticOrder(automaticCandidates.filter(meetsMinimum), activity);
  const selected = pinnedModes.flatMap((pinnedMode, slotIndex) => {
    if (pinnedMode) return [pinnedMode];
    const allowed = slotIndex < mainSlotCount ? profileRatingModes : optionalModes;
    const mode = automaticOrder.find(
      (candidate) => allowed.includes(candidate) && !assignedModes.has(candidate),
    );
    if (!mode) return [];
    assignedModes.add(mode);
    return [mode];
  });

  if (selected.length >= mainSlotCount) return selected;
  const remainingModes = automaticCandidates.filter((mode) => !assignedModes.has(mode));
  return [...selected, ...remainingModes.slice(0, mainSlotCount - selected.length)];
};
