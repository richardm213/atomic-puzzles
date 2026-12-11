import { randomInt as secureRandomInt } from "node:crypto";

let replay;

export function randomInt(...range) {
  if (!replay) return secureRandomInt(...range);
  const key = `${replay.index++}:${range.join(":")}`;
  if (!replay.draws.has(key)) replay.draws.set(key, secureRandomInt(...range));
  return replay.draws.get(key);
}

// Wallet staging is synchronous. A rejected snapshot can replay the work, but
// should never change a draw that belongs to the same operation.
export function withGameRandomness(draws, work) {
  const previous = replay;
  replay = { draws, index: 0 };
  try {
    return work();
  } finally {
    replay = previous;
  }
}
