import type { AssetType } from "../types";

export interface HistoricalApiResponse {
  success: boolean;
  prices?: number[];
  volumes?: number[];
  labels?: string[];
  timestamps?: number[];
  opens?: number[];
  highs?: number[];
  lows?: number[];
  visibleCount?: number;
  error?: string;
}

const CACHE_TTL_MS = 30_000;
const responseCache = new Map<string, { timestamp: number; data: HistoricalApiResponse }>();
const inFlightRequests = new Map<string, Promise<HistoricalApiResponse>>();

export async function fetchHistoricalCached(
  symbol: string,
  interval: string,
  assetType: AssetType = "crypto"
): Promise<HistoricalApiResponse> {
  const key = `${symbol.toUpperCase()}_${interval}_${assetType}`;
  const now = Date.now();
  const cached = responseCache.get(key);
  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const pending = inFlightRequests.get(key);
  if (pending) {
    return pending;
  }

  const request = fetch(
    `/api/historical?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&assetType=${encodeURIComponent(assetType)}`
  )
    .then((res) => res.json() as Promise<HistoricalApiResponse>)
    .then((data) => {
      if (data?.success && Array.isArray(data.prices) && data.prices.length >= 2) {
        responseCache.set(key, { timestamp: Date.now(), data });
      }
      return data;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, request);
  return request;
}
