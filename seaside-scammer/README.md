# Seaside Scammer

A dot-command Discord bot for Atomic Puzzles. The Discord gateway lets it run locally without a public webhook. If a command is misspelled or a bet is formatted incorrectly, the bot can suggest the right syntax without executing it.

| Command | What it does |
| --- | --- |
| `.help [page]` | Browses command categories with Previous and Next buttons. |
| `.$ [@member]` or `.cur [@member]` | Shows the shared Atomic Puzzles balance for linked members. |
| `.timely` | Claims 2 spendable coins every 2 hours. |
| `.net [@member]` or `.networth [@member]` | Shows the total used by the leaderboard. |
| `.lb [page]` | Ranks Atomic Puzzles players by net worth, nine per page. |
| `.betstats [game]` | Shows your settled wagers, wins, losses, even results, and net gain. |
| `.bank d <amount>`, `.bank w <amount>`, `.bank b` | Deposits, withdraws, or shows banked coins for unlinked members. |
| `.give <amount> @member [note]` | Gives a server member Discord coins. |
| `.gift <amount> <@member or site username> [note]` | Seaside only. Sends coins from the linked seaside_tiramisu site wallet and uses the site's normal gift receipt and notification. |
| `.seize <amount or all> @member [reason]` | Seaside only. Removes available Discord coins, drawing from the wallet before the bank. The bot records the operator, amount, reason, and command ID. |
| `.raffle <amount> <time>` | Funds a raffle in the current channel. Use a time like `30s`, `5m`, or `1h`. |
| `.rafflejoin` | Enters the current channel’s raffle for free. |
| `.rafflecur` | Shows the current prize, its closing time, and how many people entered. |
| `.markets` | Opens the site's prediction markets. |
| `.points` | Checks your Discord coins. New players start at zero. |
| `.stop` / `.end` | Ends an active quiz, table, personal hand, or raffle. Add the game name to select it when games overlap. Quiz, group table and raffle endings require the host or Seaside. Unstarted table wagers are refunded and dealt hands settle. |
| `.fish [harbor\|reef\|offshore]` / `.fi` | Cast for free every 45 seconds. Overall outcome weights are 80 fish, 15 salvage, 5 empty, and 1 Discord coin out of 101. Each spot has its own fish with common, uncommon, rare and exceptional weights of 70, 22, 7 and 1. Use `.fi odds` for per-cast probabilities. |
| `.flip [count]` | Flips up to 20 coins for free and shows the combined result. |
| `.draw` | Draws one card from the server deck for free. During your own open poker hand it replaces all five cards instead. |
| `.shuffle` | Restores and shuffles all 52 cards in the server's free draw deck. |
| `.betflip <stake> <heads\|tails>` | Calls a side. A win returns 1.95× the stake, rounded up. |
| `.betdraw <stake> <red\|black\|high\|low> [second guess]` | Guesses the color, rank range, or both. Single matches pay 2.075× and combined matches pay 4.15×, rounded down to whole coins. Aces are low, sevens lose, and the Joker always pays 2×. Average return is 97.74% before rounding. |
| `.bjg [stake]` | Opens a shared blackjack table with 30 seconds to join via `.bj <stake>`. Use `.bj hit`, `.bj stand`, `.bj double`, or `.bj split` on your turn. |
| `.fg <stake> <heads\|tails>` | Joins or opens a group coin flip. |
| `.rg <stake> <bet>` | Joins or opens a shared roulette spin. |
| `.bacg <stake> <player\|banker\|tie>` | Joins or opens a shared baccarat deal. |
| `.blackjack <stake>` | Plays blackjack against the dealer. Use `.hit`, `.stand`, `.double`, or `.split` on a matching pair. One split is allowed per player. The dealer stands on soft 17 and natural blackjack pays 3:2, with fractional points rounded down. |
| `.poker <stake>` | Plays five-card draw against the dealer. Use `.hold 1 3 5` to keep those card positions or `.draw` to replace all cards. |
| `.baccarat <stake> <player\|banker\|tie>` | Bets on a baccarat hand and reveals one card at a time. Banker pays 0.95:1 with profit rounded down, and tie pays 8:1. A tie pushes player and banker bets. |
| `.bac fast`, `.betmode fast`, `.bm slow` | Set the reveal speed for wagers. Fast skips automated reveal delays. Shared games use the host’s setting. |
| `.gte [mode or clock] [time]` / `.guess <white Elo> <black Elo> [White player] [Black player]` | Replay a rated Atomic game from the Turso archive and guess both players’ pregame ratings. Use `.g` or `.gte` with both ratings to submit. Filter by player (`.gte blitz playername` or `-p playername`), year (`-y 2023`), opening (`-o nh3d4` or `-o g4g5`), or tournament (`-t awc 2026`). Set a mode or exact clock with `-tc`, for example `.gte -o nh3d4 -tc hyper`. Optional names accept archived aliases and small, unambiguous misspellings. The default deadline is the replay length plus 45 seconds. Override it with `--time 90s` or a positional duration. The starter or Seaside can reveal scores early with `.gte stop`. |
| `.gtm`, `.gtm <move>` | Guess the archived move. Uses the same archive filters as GTE. |
| `.gtt`, `.gtt nh3d4 white`, `.gtt <move>` | Guess a ranked move in a random archived position. Bare `.gtt` mixes both colors. Specify an opening or add `white` or `black` to practice that side. A new start replaces the old round. Add an optional evaluation from White’s point of view, such as `Nf3 12.3`. The answer compares it with the evaluation of the guessed move. A legal guess reveals the answer and advances automatically on the same side. The round ends after one minute without a guess. Recently shown positions are skipped. Uses the same archive filters as GTE. Prefers AtomicDB, with a two-second Atomic Stockfish search as a fallback. The fallback uses the workspace Playwright Chromium installation (`npx playwright install chromium` from the project root). |
| `.gttg`, `.gttg -t 45` | Group Guess the Theory. Each position gives players 30 seconds by default, or a custom time in seconds. Group guesses take the same optional evaluation. A warning posts with 10 seconds left. The group ends after revealing the first top-move guess or after an unanswered position, and otherwise advances. |
| `Nf3`, `.g <move>`, `.gc` | Submit a legal move by itself or with `.g`, or continue to the next turn for the same side. A position evaluated at −6.00 or worse ends the run. Atomic Stockfish can cover positions without AtomicDB data. |
| `.slots <stake>` or `.slot <stake>` | Spins three independent reels. Two jackpot symbols pay 2× and other pairs return the bet. All styles use the same six triple payouts from 10× to 30× and return about 99.54% of wagers on average. Use `.slots style [classic|emotes|players]` to view payouts or switch artwork. |
| `.r <stake> <bet>` | Spins a double-zero wheel. Bet on 0–36, 00, red, black, odd, even, low, high, or the 1st, 2nd, or 3rd dozen. |
| `.roulette history [mine] [page]` or `.rh [mine] [page]` | Shows recent spins in the channel, or your personal results. |
| `.roulette winnings` | Shows your roulette betting totals and net gain. |
| `.last` | Replays your last game result. |
| `.alias <name or @member>` | Shows a linked player’s nickname and archived alts. |
| `.account suggest @member` | Sends the server owner possible account matches in a DM. |
| `.account link @member <username>` | Confirms a one-to-one Atomic Puzzles link. Server owner only. |
| `.account unlink @member` | Removes an account link. Server owner only. |

Results include a PNG generated from the actual cards, coin, or wheel result. Linked members use their Atomic Puzzles balance for bot games, rewards, and site purchases. Discord rewards are handled manually. The site lists shop receipts and shared coin activity. Bet any positive whole coin amount up to your spendable balance. Use `all` to bet the full spendable balance. Blackjack automatically stands after 30 seconds of inactivity. Poker keeps the original cards after five minutes.

## Run in a test guild

1. Create the app in the [Discord Developer Portal](https://discord.com/developers/applications) and enable **Message Content Intent**.
2. Install it in the test server with permission to view the test channel, send messages, and attach files. Leave Interactions Endpoint URL empty.
3. Copy `.env.example` to `.env`, set the bot token and the guild IDs (comma-separated in `DISCORD_GUILD_IDS`), and run these commands with Node 24 or newer.

```sh
npm ci
node --env-file=.env bot.js
```

The process handles messages in the configured guilds. Account linking is managed by the owner of the guild set in `DISCORD_ACCOUNT_GUILD_ID`, or the first configured guild if that variable is omitted. It stores game results and owner-approved account links in two local SQLite files under `data/`. Set `DISCORD_COIN_OPERATOR_ID` to Seaside’s Discord user ID to enable the private coin commands. The bot stores optional seizure reasons with their receipts. Stop the process before copying the databases for backup or migration.

To switch to the shared wallet, stop the old bot and back up both SQLite databases. Apply `supabase/discord_shared_wallet.sql` to the current database, then deploy the matching site function before starting this bot. Keep the same `DISCORD_COIN_SYNC_TOKEN` on the site and bot. The bot resolves pending legacy transfers on startup before merging linked members’ wallet and bank balances into their site accounts. Unlinked members keep their local coins. Set `DISCORD_COIN_SYNC_URL` only when targeting another trusted deployment. Keep `games.sqlite` and its wallet outbox when restarting or upgrading the bot.

## Code

- `bot.js` owns the Discord gateway, dispatch, and shutdown.
- `commands.js` validates dot commands and formats Discord replies.
- `casino-rules.js` implements the cards, payout rules, and cryptographic random draws.
- `games.js` atomically reserves stakes and settles rounds once per Discord message ID.
- `free-deck.js` persists each server's free deck independently of the wagered games.
- `result-image.js` renders result images from settled or visible game state.
- `accounts.js` manages verified account links. `atomic-puzzles.js` reads public site data.

Run `npm test` for the focused bot tests.
