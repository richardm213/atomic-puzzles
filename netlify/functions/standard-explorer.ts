import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

import { type Client, createClient } from "@libsql/client/web";
import { Chess } from "chessops/chess";
import { makeFen, parseFen } from "chessops/fen";

import { decodePackedMove } from "../../opening-explorer/core/packedPayload";
import { standardPlayers, standardSpeeds } from "../../shared/standardExplorer";
import { defineFunction } from "../platform/defineFunction";
import { HttpError } from "../platform/errors";
import { jsonResponse } from "../platform/response";

type StandardShard = { end: number; url: string; authToken: string };
const generalClients = new Map<string, Client>();
let playerClient: Client | undefined;

const readShards = (): StandardShard[] | undefined => {
  const value = process.env.TURSO_STANDARD_FILTERED_SHARDS;
  if (!value) return undefined;
  const json = value.startsWith("[") ? value : gunzipSync(Buffer.from(value, "base64")).toString();
  return JSON.parse(json) as StandardShard[];
};
const shards = readShards();

const generalDatabase = (key: Buffer) => {
  const config = shards
    ? shards.find(({ end }) => key[0]! >> 2 < end)
    : {
        url: process.env.TURSO_STANDARD_FILTERED_DATABASE_URL,
        authToken: process.env.TURSO_STANDARD_FILTERED_AUTH_TOKEN,
      };
  if (!config?.url || !config.authToken)
    throw new HttpError(503, "Standard opening database unavailable.");
  let client = generalClients.get(config.url);
  if (!client) {
    client = createClient({ url: config.url, authToken: config.authToken });
    generalClients.set(config.url, client);
  }
  return client;
};

const profileDatabase = () => {
  const url = process.env.TURSO_STANDARD_PROFILES_DATABASE_URL;
  const authToken = process.env.TURSO_STANDARD_PROFILES_AUTH_TOKEN;
  if (!url || !authToken) throw new HttpError(503, "Standard opening database unavailable.");
  return (playerClient ??= createClient({ url, authToken }));
};

const positionKey = (fen: string) => {
  if (fen.length > 120) throw new HttpError(400, "Invalid position.");
  const chess = parseFen(fen).chain((setup) => Chess.fromSetup(setup));
  if (chess.isErr) throw new HttpError(400, "Invalid position.");
  // Match the importer, including only legal en passant targets and ignoring move counters.
  const position = makeFen(chess.value.toSetup(), { epd: true });
  return createHash("sha256").update(position).digest().subarray(0, 12);
};

// Each entry is a little-endian move followed by three unsigned variable-length counts.
export const decodeStandardMoves = (payload: Uint8Array) => {
  const moves = [];
  let offset = 0;
  const count = () => {
    let value = 0;
    for (let shift = 0; shift <= 28 && offset < payload.length; shift += 7) {
      const byte = payload[offset++]!;
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new Error("Invalid standard opening count.");
  };
  while (offset < payload.length) {
    if (moves.length === 10 || offset + 2 > payload.length)
      throw new Error("Invalid opening data.");
    const uci = decodePackedMove(payload[offset]! | (payload[offset + 1]! << 8));
    offset += 2;
    const whiteWins = count();
    const draws = count();
    const blackWins = count();
    moves.push({
      uci,
      whiteWins,
      draws,
      blackWins,
      games: whiteWins + draws + blackWins,
      avgOpponentRating: null,
    });
  }
  return moves;
};

export const handler = defineFunction(
  async (event) => {
    const { fen, player, color, speed = "all" } = event.queryStringParameters ?? {};
    const key = positionKey(fen ?? "");
    const speedIndex = standardSpeeds.findIndex((value) => value === speed);
    if (speedIndex < 0) throw new HttpError(400, "Invalid time control.");
    if (
      player &&
      (!standardPlayers.some((name) => name === player) || (color !== "white" && color !== "black"))
    ) {
      throw new HttpError(400, "Invalid player or color.");
    }
    const client = player ? profileDatabase() : generalDatabase(key);
    const result = await client.execute(
      player
        ? {
            sql: "select payload from player_positions where player = ? and color = ? and speed = ? and position_key = ?",
            args: [player, color!, speed, key],
          }
        : {
            sql: "select payload from positions where position_key = ?",
            args: [speedIndex ? Buffer.concat([key, Buffer.from([speedIndex])]) : key],
          },
    );
    const payload = result.rows[0]?.payload;
    const moves =
      payload instanceof ArrayBuffer ? decodeStandardMoves(new Uint8Array(payload)) : [];
    return jsonResponse(
      200,
      { moves, recentGames: [] },
      {
        "Cache-Control": "public, max-age=300, s-maxage=3600",
      },
    );
  },
  { methods: ["GET"], fallbackMessage: "Standard opening database unavailable." },
);
