import { queryArchiveResource } from "../archive/queries";

export default async () => {
  await queryArchiveResource(new URLSearchParams({ resource: "player_of_day" }));
  return new Response(null, { status: 204 });
};

export const config = { schedule: "@daily" };
