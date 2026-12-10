export function coinEmoji() {
  const id = process.env.DISCORD_COIN_EMOJI_ID;
  return /^\d{17,20}$/.test(id ?? "") ? `<:atomic_coin:${id}>` : "🪙";
}
