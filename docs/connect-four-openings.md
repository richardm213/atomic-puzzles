# Connect Four opening explorer

The explorer counts continuations and Red wins, draws, and Yellow wins for the first six moves of completed 7×6 games. It matches the move sequence, in order, with the columns in their original orientation.

`public/connect-four-openings/index.json` holds the source and first-move counts. Each of the seven remaining files holds the continuations for one first column. The page fetches the index when the explorer is opened, then fetches and caches only the relevant first-column file. Raw game records are kept outside the browser and the repository. Building the aggregates streams the source and stores only the opening counts in memory.

## Initial corpus

The seed uses 53,138 completed games from Christof Ckal’s [Connect Four teacher corpus](https://huggingface.co/datasets/Chris4K/connect-four-gf256), a search self-play dataset under the [MIT license](https://huggingface.co/datasets/Chris4K/connect-four-gf256/blob/main/LICENSE). The published binary input contains 320,000 legal transcripts, including 266,862 that end before the board reaches a result. The explorer shows only the completed games and identifies them as search self-play. Its figures describe that sample.

To reproduce the seed from the corpus’s `train/corpus_320k.txt`:

```sh
node scripts/build-connect-four-openings.mjs corpus_320k.txt \
  'Search self-play · Christof Ckal' \
  'https://huggingface.co/datasets/Chris4K/connect-four-gf256'
```

The upstream file SHA-256 is `6f9647b4534e392d6543285bb1402738b98d20771f170cca8465bf7bb0fb7019`.

## Rated game exports

The importer also accepts JSON Lines with one game per line. Each record needs a `moves` string of columns `1` through `7`. The importer replays the moves, derives the result, and skips incomplete or invalid games. For player-strength filtering, supply numeric `redRating` and `yellowRating` fields and pass a minimum rating as the fourth argument. Both players must meet the threshold.

```sh
node scripts/build-connect-four-openings.mjs games.jsonl 'Rated games' 'https://example.org/archive' 1600
```

Papergames.io’s [published API](https://papergames.io/api-docs) creates live game sessions. Its [terms](https://papergames.io/en/blog/terms-conditions) prohibit scraping. An authorized archive with move sequences would let us build from the full corpus while keeping the browser payload bounded by the opening depth.
