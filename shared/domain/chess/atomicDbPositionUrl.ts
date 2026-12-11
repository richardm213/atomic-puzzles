export const atomicDbPositionUrl = (key: string): string =>
  `https://belzedar.duckdns.org/atomicdb/explore/${encodeURIComponent(key)}/`;

export const atomicDbQueryUrl = (fen: string): string =>
  `https://belzedar.duckdns.org/atomicdb/api/query?${new URLSearchParams({ fen })}`;
