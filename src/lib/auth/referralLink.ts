const storageKey = "atomic-puzzles.referrer";
const maxAgeMs = 30 * 24 * 60 * 60 * 1000;
const usernamePattern = /^[a-z0-9_-]{1,100}$/;

export const captureReferralLink = (): void => {
  const url = new URL(window.location.href);
  const referrer = url.searchParams.get("ref")?.trim().toLowerCase();
  if (!referrer || !usernamePattern.test(referrer)) return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify({ referrer, capturedAt: Date.now() }));
    url.searchParams.delete("ref");
    window.history.replaceState(window.history.state, "", url);
  } catch {
    // Login can still use the referral query if storage is unavailable.
  }
};

export const storedReferrer = (): string | undefined => {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) {
      const data = JSON.parse(raw);
      if (
        typeof data.referrer === "string" &&
        usernamePattern.test(data.referrer) &&
        typeof data.capturedAt === "number" &&
        Date.now() - data.capturedAt < maxAgeMs
      )
        return data.referrer;
    }
  } catch {
    // Invalid or unavailable storage must not interfere with login.
  }
  const query = new URL(window.location.href).searchParams.get("ref")?.trim().toLowerCase();
  return query && usernamePattern.test(query) ? query : undefined;
};

export const clearStoredReferrer = (): void => {
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    /* storage may be unavailable */
  }
};
