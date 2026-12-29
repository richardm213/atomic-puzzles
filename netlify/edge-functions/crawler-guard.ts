// Run before social metadata, SPA rewrites and API functions. Keep robots.txt
// readable so cooperating crawlers can stop making requests altogether.
const highVolumeCrawler = /\b(?:ExaSearchBot|Baiduspider(?:-render)?|ShapBot)\b/i;
const automatedClient = /(?:bot\b|spider|crawler|slurp\b)/i;

export default function crawlerGuard(request: Request): Response | undefined {
  const agent = request.headers.get("user-agent") ?? "";
  const path = new URL(request.url).pathname;
  if (path === "/robots.txt") return;

  // Search engines can index the pages without downloading the chess engines.
  const engineDownload = path.startsWith("/engines/") && automatedClient.test(agent);
  if (!highVolumeCrawler.test(agent) && !engineDownload) return;
  return new Response(null, {
    status: 403,
    headers: { "Cache-Control": "private, no-store", Vary: "User-Agent" },
  });
}

export const config = { path: "/*" };
