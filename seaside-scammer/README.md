# Seaside Scammer

A dot-command Discord bot for Atomic Puzzles. The Discord gateway lets it run locally without a public webhook. If a command is misspelled or a bet is formatted incorrectly, the bot can suggest the right syntax without executing it.

| Command | What it does |
| --- | --- |
| `.help [page]` | Browses command categories with Previous and Next buttons. |
| `.$` or `.cur` | Coin balance. |
| `.curtrs` | Shows your last 10 transactions on the linked Atomic Puzzles wallet. |
| `.bets` | Shows your open Atomic Puzzles bets, the amount in each bet, and the payout if correct. |
| `.timely` | Claims 2 spendable coins every 2 hours. |
| `.lb [page]` | Ranks Atomic Puzzles players by net worth, ten per page. |
| `.plb [page]` | Ranks realized site prediction P&L, ten per page. |
| `.glb [page]` | Ranks net results from settled Discord casino games, ten per page. |
| `.betstats [me or @member] [game]` or `.bs` | Shows settled house-game betting stats across all players by default. Use `me` or a mention for personal stats, including poker. ROI is coins returned divided by coins wagered. A 100% return breaks even. |
| `.bank d <amount>`, `.bank w <amount>`, `.bank b` | Deposits, withdraws, or shows banked coins for unlinked members. |
| `.give <amount> @member [note]` | Gives a server member Discord coins. |
| `.award <amount> @member` | Adds new coins to a member’s wallet. Requires Moderate Members or Manage Server. |
| `.raffle <amount> <time>` | Funds a raffle in the current channel. Use a time like `30s`, `5m`, or `1h`. |
| `.join [game] [amount] [bet]` | Join the open lobby, accept a duel, or enter a raffle. Use `.join` for a listed stake, `.join 10 red` to place a group roulette bet, or `.join 10` for a mixed raffle. |
| `.rafflecur [mixed] [amount]` | Start or join a 30-second currency raffle. Fixed entries use the same stake. Mixed entries have odds proportional to their stake. The winner takes the pot. Omit the amount to see the current pot and closing time. |
| `.markets` | Opens the site's prediction markets. |
| `.stop` / `.end` | Ends an active quiz, table, personal hand, or raffle. Add the game name to select it when games overlap. Only the host can end a quiz, group table, or raffle. Unstarted table wagers are refunded. Once a Hold’em hand is dealt, it plays out. |
| `.fish` / `.fi` | Cast for free at this channel’s fishing spot. Each new level pays its number in coins, up to level 35. Rare, spot-specific treasures pay 200–4,000 coins. Use `.fi catalog` for catches and unlock levels, `.filvl` for your level and XP bar, or `.fi odds` for your per-cast odds. |
| `.fishspot` / `.fisp` | Shows the channel’s spot, fishing time, current weather, and forecast. Rename a channel to include Ocean, Lake, River, Swamp, or Reef to select its spot. Moderators with Manage Channels can also use `.fisp <spot>` or `.fisp auto`. |
| `.fishlist [page]` / `.fili` | Your fishing log. Each page shows nine fish or salvage slots, with counts and conditions for catches you’ve discovered. |
| `.fipreview <exact catch name>` / `.fip` | Shows the catch artwork and any coin reward. |
| `.fishlb [page]` / `.filb` | Fishing leaderboard ranked by distinct catches, then total catches. |
| `.flip [count]` | Flips up to 20 coins for free and shows the combined result. |
| `.draw` | Draws one card from the server deck for free. During your own open poker hand it replaces all five cards instead. |
| `.shuffle` | Restores and shuffles all 52 cards in the server's free draw deck. |
| `.betflip <stake> <heads\|tails>` | Calls a side. A win pays 1.96× the stake, rounded up to a whole coin. |
| `.betdraw <stake> <red\|black\|high\|low> [second guess]` | Guesses the color, rank range, or both. Single matches pay 2.075× and combined matches pay 4.15×, rounded down to whole coins. Aces are low, sevens lose, and the Joker always pays 2×. Average return is 97.74% before rounding. |
| `.bjg [stake]` | Opens a shared blackjack table with 20 seconds to enter via `.join` at the listed stake or `.join <stake>`. Each wager buys a seat. Use `.hit`, `.stand`, `.double`, or `.split` on that seat’s turn. |
| `.fg <stake> <heads\|tails>` or `.bfg <stake> <heads\|tails>` | Joins or opens a group coin flip. |
| `.rg <stake> <bet>` | Joins or opens a shared roulette spin. |
| `.bf duel [@member] <stake> <heads\|tails>` | Offers an equal-stake coin flip. The named opponent or any other player can accept an open offer with `.join`. |
| `.r duel [@member] <stake> <red\|black\|high\|low>` | Offers a roulette duel on pockets 1–36. Low is 1–18 and high is 19–36. |
| `.bac duel [@member] <stake> <player\|banker>` or `.bd duel [@member] <stake> <red\|black\|high\|low>` | Offers an equal-stake baccarat or Bet Draw duel. Baccarat ties and Bet Draw sevens return both stakes. |
| `.bacg <stake> <bet>` | Joins or opens a shared baccarat deal with a 20-second lobby. |
| `.blackjack <stake>` | Plays blackjack against the dealer. Use `.hit`, `.stand`, `.double`, or `.split` on a matching pair. One split is allowed per player. The dealer stands on soft 17 and natural blackjack pays 3:2, with payouts rounded down to whole coins. |
| `.poker solo <stake>` | Plays five-card draw against the dealer. Use `.hold 1 3 5` to keep those card positions or `.draw` to replace all cards. |
| `.poker <ante> [bet cap]` or `.p <ante>` | Opens Texas Hold’em for 2–6 players. Join with `.join` or the table button. |
| `.start [game]` | Starts the channel’s waiting group game when enough players have joined. |
| `.poker duel @member <ante> [bet cap]` | Invites one player to a heads-up hand. The table deals when the invited player joins. |
| `.poker rules` | Shows Hold’em controls. |
| `.gte duel [@member] <stake> [filters]` | Opens an Elo duel. The challenger uses `.join`. Both players stake the same amount and guess privately. |
| `.gteg <stake> [filters]` | Opens an equal-stake Elo group. Join with `.join`, then have the host use `.start`. The highest-ranked guess takes the pot. A tie for first returns the stakes. |
| `.baccarat <stake> <bet>` | Bets on a baccarat hand and reveals one card at a time. Accepts Player, Banker, Tie, and pair bets. |
| `.bac fast`, `.betmode fast`, `.bm slow` | Set the reveal speed for wagers. Fast skips automated reveal delays. Shared games use the host’s setting. |
| `.gte [mode or clock] [time]` / `.guess <white Elo> <black Elo> [White player] [Black player]` | Replay a rated Atomic game from the Turso archive and guess both players’ pregame ratings. Use `.g` or `.gte` with both ratings to submit. Filter by player (`.gte blitz playername` or `-p playername`), year (`-y 2023`), opening (`-o nh3d4` or `-o g4g5`), or tournament (`-t awc 2026`). Set a mode or exact clock with `-tc`, for example `.gte -o nh3d4 -tc hyper`. Optional names accept archived aliases and small, unambiguous misspellings. The default deadline is the replay length plus 45 seconds. Override it with `--time 90s` or a positional duration. The starter can reveal scores early with `.gte stop`. |
| `.gtm`, `.gtm <move>` | Guess the archived move. Uses the same archive filters as GTE. |
| `.gtt`, `.gtt nh3d4 white`, `.gtt <move>` | Guess a ranked move in a random archived position. Bare `.gtt` mixes both colors. Specify an opening or add `white` or `black` to practice that side. A new start replaces the old round. Add an optional evaluation from White’s point of view, such as `Nf3 12.3`. The answer compares it with the evaluation of the guessed move. A legal guess reveals the answer and advances automatically on the same side. The round ends after one minute without a guess. Recently shown positions are skipped. Uses the same archive filters as GTE. Prefers AtomicDB, with a two-second Atomic Stockfish search as a fallback. The fallback uses the workspace Playwright Chromium installation (`npx playwright install chromium` from the project root). |
| `.gttg`, `.gttg -t 45` | Group Guess the Theory. Each position gives players 30 seconds by default, or a custom time in seconds. Group guesses take the same optional evaluation. A warning posts with 10 seconds left. The group ends after revealing the first top-move guess or after an unanswered position, and otherwise advances. |
| `Nf3`, `.g <move>`, `.gc` | Submit a legal move by itself or with `.g`, or continue to the next turn for the same side. A position evaluated at −6.00 or worse ends the run. Atomic Stockfish can cover positions without AtomicDB data. |
| `.slots <stake>` or `.slot <stake>` | Spins three independent reels. Two jackpot symbols pay 2× and other pairs return the bet. All styles use the same six triple payouts from 10× to 30× and return about 99.54% of wagers on average. Use `.slots style [classic|emotes|players]` to view payouts or switch artwork. |
| `.r <stake> <bet>` | Spins a single-zero wheel. Bet on 0–36, red, black, odd, even, low, high, or the 1st, 2nd, or 3rd dozen. |
| `.r history [mine] [page]` | Shows recent spins across channels, or your personal results. |
| `.last` | Replays your last game result. |
| `.alias <name or @member>` | Shows a linked player’s nickname and archived alts. |
| `.account suggest @member` | Sends the server owner possible account matches in a DM. |
| `.account link @member <username>` | Confirms a one-to-one Atomic Puzzles link. Server owner only. |
| `.account unlink @member` | Removes an account link. Server owner only. |

Results include a PNG generated from the actual cards, coin, or wheel result. Linked members use their Atomic Puzzles balance for bot games, rewards, and site purchases. Discord rewards are handled manually. The site lists shop receipts and shared coin activity. Enter a whole-coin wager within your spendable balance, up to 5,000 coins per player per round. Use `all` to wager your spendable balance when it fits the cap. All-in wagers above 1,000 coins require confirmation. Blackjack automatically stands after 30 seconds of inactivity. Poker keeps the original cards after five minutes.

Baccarat uses an eight-deck shoe for each deal. Player pays 1:1, Banker pays 0.95:1, and Tie pays 8:1. Ties refund Player and Banker wagers. Banker payouts round down to whole coins. Before rounding, expected return is 98.76% for Player, 98.94% for Banker, and 85.64% for Tie.

| Pair bet | Winning condition | Profit per coin | Expected ROI |
| --- | --- | ---: | ---: |
| `player pair` | Player’s first two cards match in rank | 11 | 89.64% |
| `banker pair` | Banker’s first two cards match in rank | 11 | 89.64% |
| `either pair` | At least one hand’s first two cards match in rank | 5 | 86.29% |
| `perfect pair` | A hand’s first two cards match in both rank and suit | 25 for one hand, 200 for both | 91.95% |

Hold’em uses a shared pot with no house cut. Each player posts the ante on joining. The default cap is 10× the ante per betting round. Players can raise as often as legal bets allow within the cap. Use **My cards** to see your hole cards privately, and the table buttons or `.poker check`, `.poker call`, `.poker fold`, `.poker bet <total>`, and `.poker raise <total>` to play. A short call goes all-in with side pots. After 60 seconds of inactivity, the table checks for you if it can and folds otherwise. A lobby with fewer than two players refunds its antes after 60 seconds.

## Run in a test guild

1. Create the app in the [Discord Developer Portal](https://discord.com/developers/applications) and enable **Message Content Intent**.
2. Install it in the test server with permission to view the test channel, send messages, and attach files. Leave Interactions Endpoint URL empty.
3. Copy `.env.example` to `.env`, set the bot token and the guild IDs (comma-separated in `DISCORD_GUILD_IDS`), and run these commands with Node 24 or newer.

```sh
npm ci
node --env-file=.env bot.js
```

The process handles messages in the configured guilds. Account linking is managed by the owner of the guild set in `DISCORD_ACCOUNT_GUILD_ID`, or the first configured guild if that variable is omitted. It stores game results and owner-approved account links in two local SQLite files under `data/`. Stop the process before copying the databases for backup or migration.

Use `.ud <term>` to browse Urban Dictionary definitions and `.trans <from> <to> <text>` for a
translation, for example `.trans en es Where is the station?`. Both work in DMs.

In DMs, players can check `.$` and `.bank b`, run chess quizzes and fishing, browse `.shop`, and view or claim daily bonuses and quests. Shop purchases, wagers, raffles, bank transfers, and account management require a configured server.

For custom fishing spot icons, create application emojis named `fishspot_ocean`, `fishspot_river`, `fishspot_lake`, `fishspot_swamp`, and `fishspot_reef`. Set `DISCORD_FISHING_SPOT_EMOJIS` to comma-separated `spot:id` pairs. Spots without a configured application emoji use Unicode icons.

To switch to the shared wallet, stop the old bot and back up both SQLite databases. Apply `supabase/discord_shared_wallet.sql` to the current database, then deploy the matching site function before starting this bot. Keep the same `DISCORD_COIN_SYNC_TOKEN` on the site and bot. Reconcile any pending returns in an old backup before starting this bot. The bot finishes queued legacy deposits on startup before merging linked members’ wallet and bank balances into their site accounts. Unlinked members keep their local coins. Set `DISCORD_COIN_SYNC_URL` only when targeting another trusted deployment. Keep `games.sqlite` and its wallet outbox when restarting or upgrading the bot.

For `.daily`, apply `supabase/discord_daily_claim.sql` to the current database. Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` to the site's public Supabase settings. Generate 32 random bytes encoded as lowercase hex for `DISCORD_DAILY_CLAIM_TOKEN` and store the hex SHA-256 hash of that token string in Supabase Vault as `discord_daily_claim_sha256`. The command uses the site's existing daily claim and credits the shared balance.

For `.quests`, apply `supabase/discord_global_quests.sql`. Configure a separate 32-byte lowercase hex token in `DISCORD_QUEST_CLAIM_TOKEN` and store its hex SHA-256 hash in Vault as `discord_quest_claim_sha256`. Submissions must be played after the quest opens on the linked Lichess account or one of its archived Lichess aliases. The claim limits are shared across every server the bot runs in.

For `.shop` and `.buy`, apply `supabase/discord_shop.sql`. Configure a separate 32-byte lowercase hex token in `DISCORD_SHOP_TOKEN` and store its hex SHA-256 hash in Vault as `discord_shop_sha256`. `.shop` shows the numbered site catalog. Use a number such as `.buy 3`, then confirm the quoted price. Numbered opening listings use your latest catalog for ten minutes.

Use `.modules` to browse features, `.commands <module>` to list a feature’s commands, and `.help <command>` for usage, aliases, and examples.

## Code

- `bot.js` connects to Discord and starts and stops each module’s scheduled work.
- `commands.js` dispatches dot commands using `command-registry.js`.
- Each feature in `modules/` keeps its command metadata in `manifest.js` alongside the handlers. Help, aliases, and argument advice use those manifests.
- `games.js` wires the feature stores together, reserves stakes, and settles rounds once per Discord message ID. `atomic-puzzles.js` reads public site data.

Run `npm test` for the focused bot tests.
