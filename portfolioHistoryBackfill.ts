import { fetchWithRetry } from "./fetchUtils";
import { toYahooGpwSymbol } from "./marketData";
import { getTransactions, isPortfolioHistoryBackfilled, saveBackfilledPortfolioHistory } from "./alertsStore";
import { reconstructCashHistory, reconstructDailyHistory, type DailyPrice } from "./src/utils/portfolioHistoryReconstruction";

type AssetType = "crypto" | "gpw" | "eu";

function dayOf(date: string | number): string {
  return new Date(date).toISOString().slice(0, 10);
}

export async function fetchDailyPrices(symbol: string, assetType: AssetType, from: string, through: string): Promise<DailyPrice[]> {
  if (assetType === "gpw" || assetType === "eu") {
    const period1 = Date.parse(`${from}T00:00:00.000Z`) / 1000;
    const period2 = (Date.parse(`${through}T00:00:00.000Z`) + 86400000) / 1000;
    const yahooSymbol = toYahooGpwSymbol(symbol);
    const response = await fetchWithRetry(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&period1=${period1}&period2=${period2}`,
      { headers: { "User-Agent": "Mozilla/5.0 (compatible; KryptoTrends/1.0)" } },
      { timeoutMs: 12000, retries: 2, retryDelayMs: 700 },
    );
    if (!response.ok) throw new Error(`Yahoo Finance ${symbol}: HTTP ${response.status}`);
    const result = ((await response.json()) as any)?.chart?.result?.[0];
    if (!result) throw new Error(`Yahoo Finance ${symbol}: brak danych`);
    const closes: Array<number | null> = result.indicators?.quote?.[0]?.close || [];
    return (result.timestamp || []).flatMap((timestamp: number, index: number) => {
      const price = closes[index];
      return typeof price === "number" && Number.isFinite(price) && price > 0 ? [{ day: dayOf(timestamp * 1000), price }] : [];
    });
  }

  const querySymbol = symbol.toUpperCase().endsWith("USDT") ? symbol.toUpperCase() : `${symbol.toUpperCase()}USDT`;
  if (!/^[A-Z0-9]+$/.test(querySymbol)) throw new Error(`Nieprawidłowy symbol: ${symbol}`);
  const prices: DailyPrice[] = [];
  let startTime = Date.parse(`${from}T00:00:00.000Z`);
  const endTime = Date.parse(`${through}T23:59:59.999Z`);
  while (startTime <= endTime) {
    const url = `https://api.binance.com/api/v3/klines?symbol=${querySymbol}&interval=1d&startTime=${startTime}&endTime=${endTime}&limit=1000`;
    const response = await fetchWithRetry(url, {}, { timeoutMs: 12000, retries: 2, retryDelayMs: 600 });
    if (!response.ok) throw new Error(`Binance ${symbol}: HTTP ${response.status}`);
    const klines = (await response.json()) as unknown;
    if (!Array.isArray(klines)) throw new Error(`Binance ${symbol}: nieprawidłowe dane`);
    if (klines.length === 0) break;
    for (const row of klines) {
      if (!Array.isArray(row)) continue;
      const price = Number(row[4]);
      if (Number.isFinite(price) && price > 0) prices.push({ day: dayOf(Number(row[0])), price });
    }
    const lastOpen = Number(klines[klines.length - 1]?.[0]);
    if (!Number.isFinite(lastOpen) || lastOpen < startTime) break;
    startTime = lastOpen + 86400000;
    if (klines.length < 1000) break;
  }
  return prices;
}

export async function backfillPortfolioHistory(isDemo = false): Promise<string[]> {
  const transactions = getTransactions().filter((tx) => !!tx.isDemo === isDemo);
  const groups = new Map<string, { assetType: AssetType; symbol: string; first: string }>();
  for (const tx of transactions) {
    const assetType = tx.assetType || "crypto";
    const symbol = tx.symbol.toUpperCase();
    const key = `${assetType}:${symbol}`;
    const first = dayOf(tx.date);
    const group = groups.get(key);
    if (!group || first < group.first) groups.set(key, { assetType, symbol, first });
  }
  const yesterday = dayOf(Date.now() - 86400000);
  const errors: string[] = [];
  if (isDemo) {
    for (const assetType of ["crypto", "gpw", "eu"] as const) {
      if (isPortfolioHistoryBackfilled(assetType, "__CASH__", true)) continue;
      const cashPoints = reconstructCashHistory(transactions, assetType, yesterday);
      saveBackfilledPortfolioHistory(assetType, "__CASH__", cashPoints, true);
    }
  }
  for (const group of groups.values()) {
    if (isPortfolioHistoryBackfilled(group.assetType, group.symbol, isDemo)) continue;
    try {
      if (group.first > yesterday) {
        saveBackfilledPortfolioHistory(group.assetType, group.symbol, [], isDemo);
        continue;
      }
      const prices = await fetchDailyPrices(group.symbol, group.assetType, group.first, yesterday);
      if (!prices.length) throw new Error(`Brak historycznych notowań ${group.symbol}`);
      const points = reconstructDailyHistory(transactions, group.symbol, group.assetType, prices, yesterday, isDemo);
      saveBackfilledPortfolioHistory(group.assetType, group.symbol, points, isDemo);
    } catch (error) {
      errors.push(`${group.symbol}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return errors;
}
