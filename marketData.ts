import { fetchWithRetry } from "./fetchUtils";
const YAHOO_FETCH_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; KryptoTrends/1.0)",
};

const GPW_YAHOO_SYMBOL_MAP: Record<string, string> = {
  "^WIG": "WIG.WA",
  "^WIG20": "WIG20.WA",
  "^MWIG40": "MWIG40.WA",
  "^SWIG80": "SWIG80.WA",
  "^NCINDEX": "NCINDEX.WA",
  WIG: "WIG.WA",
  WIG20: "WIG20.WA",
  mWIG40: "MWIG40.WA",
  sWIG80: "SWIG80.WA",
  NCIndex: "NCINDEX.WA",
};

export interface HistoricalSeries {
  prices: number[];
  volumes: number[];
  labels: string[];
  opens?: number[];
  highs?: number[];
  lows?: number[];
}

export interface TechnicalMetrics {
  rsi14: number | null;
  minPrice: number;
  maxPrice: number;
  periodChangePercent: number;
  avgVolume: number;
  suggestedSupport: number;
  suggestedResistance: number;
  dataPoints: number;
}

export function buildVerifiedPriceMap(
  prices: Array<{ symbol: string; price: number; isSimulated?: boolean }>
): Map<string, number> {
  return new Map(
    prices
      .filter((item) => !item.isSimulated && Number.isFinite(item.price) && item.price > 0)
      .map((item) => [item.symbol.toUpperCase(), item.price])
  );
}

export function toYahooGpwSymbol(symbol: string): string {
  const direct = GPW_YAHOO_SYMBOL_MAP[symbol];
  if (direct) return direct;
  if (symbol.endsWith(".WA")) return symbol.toUpperCase().replace(/\.wa$/i, ".WA");
  if (symbol.startsWith("^")) {
    const base = symbol.slice(1).toUpperCase();
    return base.endsWith(".WA") ? base : `${base}.WA`;
  }
  return `${symbol.toUpperCase()}.WA`;
}

function getHistoricalParams(interval: string, assetType: "crypto" | "gpw") {
  if (assetType === "gpw") {
    let yahooInterval = "1h";
    let yahooRange = "1d";
    switch (interval) {
      case "1H":
        yahooInterval = "5m";
        yahooRange = "1d";
        break;
      case "24H":
        yahooInterval = "1h";
        yahooRange = "1d";
        break;
      case "7D":
        yahooInterval = "1h";
        yahooRange = "7d";
        break;
      case "30D":
        yahooInterval = "1d";
        yahooRange = "1mo";
        break;
      case "6M":
        yahooInterval = "1wk";
        yahooRange = "6mo";
        break;
      case "1Y":
        yahooInterval = "1wk";
        yahooRange = "1y";
        break;
      case "3Y":
        yahooInterval = "1mo";
        yahooRange = "3y";
        break;
      case "5Y":
        yahooInterval = "1mo";
        yahooRange = "5y";
        break;
    }
    return { yahooInterval, yahooRange };
  }

  let binanceInterval = "1h";
  let limit = 24;
  switch (interval) {
    case "1H":
      binanceInterval = "5m";
      limit = 12;
      break;
    case "24H":
      binanceInterval = "1h";
      limit = 24;
      break;
    case "7D":
      binanceInterval = "4h";
      limit = 42;
      break;
    case "30D":
      binanceInterval = "1d";
      limit = 30;
      break;
    case "6M":
      binanceInterval = "1w";
      limit = 26;
      break;
    case "1Y":
      binanceInterval = "1w";
      limit = 52;
      break;
    case "3Y":
      binanceInterval = "1M";
      limit = 36;
      break;
    case "5Y":
      binanceInterval = "1M";
      limit = 60;
      break;
  }
  return { binanceInterval, limit };
}

async function fetchGpwHistorical(symbol: string, interval: string): Promise<HistoricalSeries | null> {
  const yahooSymbol = toYahooGpwSymbol(symbol);
  const { yahooInterval, yahooRange } = getHistoricalParams(interval, "gpw") as {
    yahooInterval: string;
    yahooRange: string;
  };

  const response = await fetchWithRetry(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${yahooInterval}&range=${yahooRange}`,
    { headers: YAHOO_FETCH_HEADERS },
    { timeoutMs: 8000, retries: 2, retryDelayMs: 600 }
  );
  if (!response.ok) return null;

  const json = (await response.json()) as any;
  const result = json?.chart?.result?.[0];
  if (!result) return null;

  const rawClose = result.indicators?.quote?.[0]?.close || [];
  const rawVolume = result.indicators?.quote?.[0]?.volume || [];
  const rawTimestamps = result.timestamp || [];
  const rawOpen = result.indicators?.quote?.[0]?.open || [];
  const rawHigh = result.indicators?.quote?.[0]?.high || [];
  const rawLow = result.indicators?.quote?.[0]?.low || [];

  const prices: number[] = [];
  const volumes: number[] = [];
  const labels: string[] = [];
  const opens: number[] = [];
  const highs: number[] = [];
  const lows: number[] = [];

  rawClose.forEach((val: unknown, idx: number) => {
    if (val !== null && typeof val === "number" && rawTimestamps[idx]) {
      prices.push(parseFloat(val.toFixed(2)));
      volumes.push(typeof rawVolume[idx] === "number" ? rawVolume[idx] : 0);
      labels.push(new Date(rawTimestamps[idx] * 1000).toISOString());
      
      opens.push(typeof rawOpen[idx] === "number" ? parseFloat(rawOpen[idx].toFixed(2)) : parseFloat(val.toFixed(2)));
      highs.push(typeof rawHigh[idx] === "number" ? parseFloat(rawHigh[idx].toFixed(2)) : parseFloat(val.toFixed(2)));
      lows.push(typeof rawLow[idx] === "number" ? parseFloat(rawLow[idx].toFixed(2)) : parseFloat(val.toFixed(2)));
    }
  });

  return prices.length > 0 ? { prices, volumes, labels, opens, highs, lows } : null;
}

async function fetchCryptoHistorical(symbol: string, interval: string): Promise<HistoricalSeries | null> {
  const { binanceInterval, limit } = getHistoricalParams(interval, "crypto") as {
    binanceInterval: string;
    limit: number;
  };
  const querySymbol = symbol.toUpperCase().endsWith("USDT")
    ? symbol.toUpperCase()
    : `${symbol.toUpperCase()}USDT`;

  const response = await fetchWithRetry(
    `https://api.binance.com/api/v3/klines?symbol=${querySymbol}&interval=${binanceInterval}&limit=${limit}`,
    {},
    { timeoutMs: 8000, retries: 2, retryDelayMs: 500 }
  );
  if (!response.ok) return null;

  const klines = (await response.json()) as any[];
  const prices = klines.map((k) => parseFloat(k[4]));
  const volumes = klines.map((k) => parseFloat(k[5]));
  const labels = klines.map((k) => new Date(k[0]).toISOString());
  const opens = klines.map((k) => parseFloat(k[1]));
  const highs = klines.map((k) => parseFloat(k[2]));
  const lows = klines.map((k) => parseFloat(k[3]));
  return { prices, volumes, labels, opens, highs, lows };
}

export async function fetchHistoricalSeries(
  symbol: string,
  interval: string,
  assetType: "crypto" | "gpw" = "crypto"
): Promise<HistoricalSeries | null> {
  try {
    if (assetType === "gpw") {
      return await fetchGpwHistorical(symbol, interval);
    }
    return await fetchCryptoHistorical(symbol, interval);
  } catch (err) {
    console.error("fetchHistoricalSeries failed:", err);
    return null;
  }
}

export function calculateRSI(prices: number[], period = 14): number | null {
  if (prices.length < period + 1) return null;

  let gains = 0;
  let losses = 0;
  for (let i = prices.length - period; i < prices.length; i++) {
    const delta = prices[i] - prices[i - 1];
    if (delta >= 0) gains += delta;
    else losses += Math.abs(delta);
  }

  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return parseFloat((100 - 100 / (1 + rs)).toFixed(2));
}

export function computeTechnicalMetrics(
  prices: number[],
  volumes: number[] = []
): TechnicalMetrics | null {
  if (prices.length < 2) return null;

  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const startPrice = prices[0];
  const endPrice = prices[prices.length - 1];
  const periodChangePercent =
    startPrice === 0 ? 0 : parseFloat((((endPrice - startPrice) / startPrice) * 100).toFixed(2));

  const cleanVolumes = volumes.filter((v) => typeof v === "number" && v > 0);
  const avgVolume =
    cleanVolumes.length > 0
      ? Math.round(cleanVolumes.reduce((a, b) => a + b, 0) / cleanVolumes.length)
      : 0;

  const recent = prices.slice(-20);
  const recentMin = Math.min(...recent);
  const recentMax = Math.max(...recent);

  return {
    rsi14: calculateRSI(prices),
    minPrice,
    maxPrice,
    periodChangePercent,
    avgVolume,
    suggestedSupport: parseFloat(recentMin.toFixed(2)),
    suggestedResistance: parseFloat(recentMax.toFixed(2)),
    dataPoints: prices.length,
  };
}

export function formatMetricsForPrompt(
  metrics: TechnicalMetrics,
  currencySym: string
): string {
  return [
    `- RSI (14): ${metrics.rsi14 ?? "brak danych (za mało świec)"}`,
    `- Min / Max w okresie: ${metrics.minPrice} / ${metrics.maxPrice} ${currencySym}`,
    `- Zmiana w okresie: ${metrics.periodChangePercent}%`,
    `- Średni wolumen: ${metrics.avgVolume}`,
    `- Sugerowany support (recent low): ${metrics.suggestedSupport} ${currencySym}`,
    `- Sugerowany resistance (recent high): ${metrics.suggestedResistance} ${currencySym}`,
    `- Liczba punktów danych: ${metrics.dataPoints}`,
  ].join("\n");
}
