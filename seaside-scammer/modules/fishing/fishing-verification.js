import { randomInt, randomUUID, timingSafeEqual } from "node:crypto";

export const fishingVerificationInterval = 30 * 60_000;
const challengeLifetime = 3 * 60_000;
const promptCooldown = 10_000;
const retryCooldown = 30_000;
const maxAttempts = 3;
export const fishingCodeLength = 7;
export const fishingCodeAlphabet = "346789ACDEFHJKMNPQRTUVWXY";

export function createFishingVerification(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fishing_verification (
      user_id TEXT PRIMARY KEY,
      verified_until INTEGER NOT NULL,
      challenge_id TEXT,
      code TEXT,
      expires_at INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_prompt_at INTEGER NOT NULL DEFAULT 0
    ) STRICT;
  `);
  const read = db.prepare("SELECT * FROM fishing_verification WHERE user_id = ?");
  const register = db.prepare(
    "INSERT OR IGNORE INTO fishing_verification (user_id, verified_until) VALUES (?, ?)",
  );
  const saveChallenge = db.prepare(`
    UPDATE fishing_verification
    SET challenge_id = ?, code = ?, expires_at = ?, attempts = 0, next_prompt_at = ?
    WHERE user_id = ?
  `);
  const markShown = db.prepare(
    "UPDATE fishing_verification SET next_prompt_at = ? WHERE user_id = ?",
  );
  const markFailed = db.prepare(`
    UPDATE fishing_verification SET attempts = ?
    WHERE user_id = ? AND challenge_id = ?
  `);
  const reset = db.prepare(`
    UPDATE fishing_verification
    SET verified_until = ?, challenge_id = NULL, code = NULL, expires_at = 0,
      attempts = 0, next_prompt_at = ?
    WHERE user_id = ? AND challenge_id = ?
  `);

  const live = (row, id, now) => row?.challenge_id === id && row.expires_at > now;
  return {
    ready(user, now = Date.now()) {
      const row = read.get(user);
      if (row) return row.verified_until > now;
      register.run(user, now + fishingVerificationInterval);
      return read.get(user).verified_until > now;
    },
    prompt(user, now = Date.now()) {
      const row = read.get(user);
      if (!row || row.verified_until > now) return null;
      if (row.next_prompt_at > now) return { retryAt: row.next_prompt_at };
      if (row.challenge_id && row.expires_at > now) {
        markShown.run(now + promptCooldown, user);
        return { id: row.challenge_id, code: row.code, expiresAt: row.expires_at };
      }
      const id = randomUUID();
      const code = Array.from(
        { length: fishingCodeLength },
        () => fishingCodeAlphabet[randomInt(fishingCodeAlphabet.length)],
      ).join("");
      const expiresAt = now + challengeLifetime;
      saveChallenge.run(id, code, expiresAt, now + promptCooldown, user);
      return { id, code, expiresAt };
    },
    hasChallenge(user, id, now = Date.now()) {
      return Boolean(live(read.get(user), id, now));
    },
    submit(user, id, input, now = Date.now()) {
      const row = read.get(user);
      if (!live(row, id, now)) return { status: "expired" };
      const answer = Buffer.from(input.trim().toUpperCase());
      const expected = Buffer.from(row.code);
      if (answer.length === expected.length && timingSafeEqual(answer, expected)) {
        reset.run(now + fishingVerificationInterval, 0, user, id);
        return { status: "passed" };
      }
      const attempts = row.attempts + 1;
      if (attempts >= maxAttempts) {
        const retryAt = now + retryCooldown;
        reset.run(row.verified_until, retryAt, user, id);
        return { status: "retry", retryAt };
      }
      markFailed.run(attempts, user, id);
      return { status: "incorrect", remaining: maxAttempts - attempts };
    },
  };
}
