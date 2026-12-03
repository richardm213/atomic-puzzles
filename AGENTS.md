# Repository Instructions

## Git workflow

- Never push commits unless the user explicitly asks you to push. A request to commit does not authorize a push.

## AWC 2026 result checklist

Whenever the user reports a new AWC 2026 result, follow
`docs/awc-2026-result-checklist.md`. A result update is not complete until the bracket, match link,
Atomic Tour points, every applicable betting system, bettor payouts, and resolution notifications
have all been handled and verified.

## How instructions are organized

- Keep this root `AGENTS.md` limited to rules that apply broadly or must always be discovered.
- Put detailed, reusable playbooks in `docs/` and link them from the relevant trigger here.
- Use a nested `AGENTS.md` only when a stable rule applies exclusively to one directory subtree.
- Keep one-off task requirements in the task description or working notes, not in permanent repository instructions.
- Keep implementation-specific rationale near the code only when future maintainers need it to understand the implementation.

## UI design protocol

- Before any meaningful UI design or redesign, read and follow `docs/design-protocol.md`.
- Never add eyebrow labels or mini-titles above page headings.
- Never add descriptive subtitles that merely restate the page title or visible controls.

## SQL tooling

- Use Supabase from the terminal for all database work. Prefer the REST API and existing RPCs for application reads and writes.
- Run raw SQL and migrations from the terminal through the Supabase Management API, Supabase CLI, or a direct PostgreSQL connection. This rule supersedes older browser directions in playbooks and SQL comments.
- Always use the new/current database. Never query, modify, or otherwise use the old/legacy database.

## Prediction market liquidity

- Place liquidity orders using `prediction_admin`, never `admin`.

## Puzzle attempts and coin corrections

When organizing puzzles into match sets, create a dedicated set only when the match has at
least two active puzzles. Keep verified game, match, event, and move-history metadata on
single puzzles without creating a dedicated set for them.

When asked to archive puzzle attempts or remove previously archived attempts from active progress,
follow [the puzzle attempt archiving protocol](docs/puzzle-attempt-archiving.md).

For individual attempt or coin fixes, including promoting a correct retry to the first attempt,
use its [fast correction workflow](docs/puzzle-attempt-archiving.md#fast-attempt-and-coin-corrections).
Normally, use one scoped discovery query and one guarded transaction with committed readback.
Avoid repeated schema discovery, unrelated history audits, and application test suites for data-only fixes.

## Testing protocol

- Default to the smallest relevant test scope. Do not run full-project tests, lint, type checks,
  or builds by default; broaden validation only when requested, required by a task-specific
  playbook, or justified by concrete regression risk that narrower checks cannot cover.
- At the end of each task, report what you ran and which broader checks you intentionally skipped.
- Before adding, expanding, or substantially rewriting tests, read and follow `docs/testing-protocol.md`.
- Tests are not required for every change. Add coverage only when it protects a meaningful invariant or realistic regression.
- Prefer extending an existing test over adding another test for the same behavior at a different layer, route, viewport, role, or data value.
- Do not treat test count, assertion count, or coverage percentage as goals. Low-signal tests should be deleted rather than maintained.

## Matches database token renewal

- “Refresh matches token” is the saved shorthand for issuing a new read-only matches token, updating Netlify production, redeploying, and verifying live database reads. Follow `docs/rotate-matches-token.md`. Also recognize “Rotate the matches token and redeploy” and requests to renew the Turso matches token in Netlify.
- This is an on-demand workflow, not a scheduled task. Redeploy only when the user requests it.

## Tournament bracket result updates

Follow this playbook whenever a user asks to copy tournament results from a forum or announcement into a bracket and link the matches.

For creating or reseeding a knockout bracket, follow `docs/tournament-bracket-seeding.md`. In particular, preserve the mirrored bottom-half seed orientation used by AWC 2024/2025/2026 rather than laying every seed at the top of its section.

### Source of truth

- Production and localhost both read tournament data from the current Supabase database.
- Brackets read from `tournament_matches`; catalogs, seeds, winners, country data, archives,
  and Atomic Tour rankings also use Supabase. Do not add development-only local data fallbacks.
- The tournament catalog and bracket-generation rules live in `src/lib/matches/tournaments.ts`.
- Match pages read archived matches through the server-only Turso archive API, filtered by the tournament's `matchMode`.
- Tournament CSV files are offline import/export artifacts only; they are not a runtime data source.

### Fast workflow

1. **Identify the tournament and mode**
   - Read its entry in `src/lib/matches/tournaments.ts`.
   - Read the tournament's existing rows from Supabase before changing anything.

2. **Fetch the complete result thread**
   - Download every pagination page, not only page 1.
   - Extract each post's author, timestamp, post ID, and `.forum-post__message-source` text.
   - Treat explicit result posts as authoritative. Ignore scheduling-only posts.

3. **Resolve each result to the archived match**
   - A forum's “last game” URL is usually a game ID, not the bracket's `match_id`.
   - Query the Turso archive API's normalized `matches` resource by mode, both players, and the relevant date range.
   - Select the archive row whose `games` array contains the forum game ID.
   - Store that row's `match_id` in `tournament_matches.match_id`; this makes the bracket card open the complete match.
   - Account for canonical aliases already used by the site. Prefer the names in tournament seeds, existing bracket rows, and archived match rows over display-name variations in forum posts.
   - If the forum gives an incomplete score such as `16-smth`, calculate the precise score from the matched archive row's `games` array and confirm it agrees with the reported winner.
   - Never invent a link. Withdrawals, forfeits, and unarchived matches should have a null/blank `match_id`.

4. **Place the result in the bracket**
   - Use the established round names and IDs, for example `Quarterfinals`, `Semifinals`, and `Finals`.
   - Use the pairing tree to determine `order`; do not rely on a forum label such as “Semifinal 1” if it conflicts with feeder order.
   - Keep player order consistent with the bracket feeders. Scores may be reordered from the archived match row when necessary.
   - Set `played_on` to the match date in `YYYY-MM-DD` format. Prefer the archived match
     timestamp; for withdrawals or unarchived results, use the authoritative forum result date.
   - Encode a withdrawal as `1–0` or `0–1` with no `match_id`; the UI renders this as an advancement/withdrawal instead of a played score.
   - Let `addEmptyMainBracketRounds` infer downstream players and `winner_to` when the current tournament is configured to do so. Do not add speculative future matches.

5. **Update Supabase with the smallest safe write**
   - First query the exact bracket row ID.
   - If absent, `POST` only the new row.
   - If present, `PATCH` only that row with `?id=eq.<row-id>`.
   - Do not replace or delete the whole `tournament_matches` table for a routine result update.
   - Do not use `on_conflict=id` unless the database has first been confirmed to have a matching unique constraint.

6. **Verify before finishing**
   - Read the published rows back through the anon key.
   - Confirm every non-empty `match_id` exists in the Turso archive's normalized `matches` resource for the expected mode and has the correct players.
   - Run the focused tournament tests, TypeScript typecheck, and production build.
   - Render the tournament route locally and verify:
     - score and winner,
     - correct advancement path,
     - archived matches have `.isClickable`, `role="link"`, and `tabindex="0"`,
     - withdrawals are not clickable,
     - no duplicate bracket row IDs.

7. **Update Atomic Tour points incrementally**
   - After publishing a new result for an active Atomic Tour event, run the event-scoped updater,
     for example `npx --yes tsx scripts/rebuild-atomic-tour-rankings.ts --event=awc2026`.
   - Do not run the full historical rebuild for a routine result. The event-scoped update replaces
     only that event's current awards, refreshes the live ranking, and preserves historical
     snapshots.

### Useful commands and safety

- Load credentials with `set -a; source .env.local; set +a` inside the command that needs them. Never print keys.
- Prefer narrow Supabase REST queries with explicit `select` columns and exact filters.
- Use the service-role key only for the minimal write; use the anon key for discovery and read-back verification.
- Preserve the forum URL and relevant post IDs in working notes so a result can be audited later.

### Completion report

Keep the user-facing response short. State which results were added, which matches were linked, whether any result was a withdrawal/unlinked, and which verification checks passed.
