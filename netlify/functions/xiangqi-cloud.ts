import { fetchXiangqiCloud } from "../../shared/xiangqiCloud";
import { defineFunction } from "../platform/defineFunction";

export const handler = defineFunction(
  { methods: ["GET"], fallbackMessage: "ChessDB unavailable" },
  async (event) => {
    const response = await fetchXiangqiCloud(event.queryStringParameters?.fen);
    return {
      statusCode: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    };
  },
);
