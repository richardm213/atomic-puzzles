import { fetchXiangqiCloud } from "../../shared/xiangqiCloud";
import { defineFunction } from "../platform/defineFunction";

export const handler = defineFunction(
  async (event) => {
    const { fen, action } = event.queryStringParameters ?? {};
    const response = await fetchXiangqiCloud(fen, action);
    return {
      statusCode: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    };
  },
  { methods: ["GET"], fallbackMessage: "ChessDB unavailable" },
);
