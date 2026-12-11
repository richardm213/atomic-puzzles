import { shuffledDeck } from "./casino-rules.js";

export function createFreeDecks(db, transaction) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS free_decks (
      guild_id TEXT PRIMARY KEY,
      cards TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS free_deck_actions (
      guild_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      card INTEGER CHECK (card BETWEEN 0 AND 51),
      PRIMARY KEY (guild_id, event_id)
    ) STRICT;
  `);

  const load = db.prepare("SELECT cards FROM free_decks WHERE guild_id = ?");
  const save = db.prepare(`
    INSERT INTO free_decks (guild_id, cards) VALUES (?, ?)
    ON CONFLICT (guild_id) DO UPDATE SET cards = excluded.cards
  `);
  const priorAction = db.prepare(
    "SELECT card FROM free_deck_actions WHERE guild_id = ? AND event_id = ?",
  );
  const recordAction = db.prepare("INSERT INTO free_deck_actions VALUES (?, ?, ?)");

  return {
    previous: (guildId, eventId) => priorAction.get(guildId, eventId)?.card,
    draw(guildId, eventId) {
      return transaction(() => {
        const prior = priorAction.get(guildId, eventId);
        if (prior) return prior.card;

        const current = load.get(guildId);
        const cards = current ? JSON.parse(current.cards) : shuffledDeck();
        const card = cards.pop() ?? null;
        save.run(guildId, JSON.stringify(cards));
        recordAction.run(guildId, eventId, card);
        return card;
      });
    },
    shuffle(guildId, eventId) {
      transaction(() => {
        if (priorAction.get(guildId, eventId)) return;
        save.run(guildId, JSON.stringify(shuffledDeck()));
        recordAction.run(guildId, eventId, null);
      });
    },
  };
}
