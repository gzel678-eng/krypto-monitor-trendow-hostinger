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

const EU_YAHOO_SYMBOL_MAP: Record<string, string> = {
  "^GDAXI": "^GDAXI",
  "^MDAXI": "^MDAXI",
  "^TECDAX": "^TECDAX",
  "^FTSE": "^FTSE",
  "^FTMC": "^FTMC",
  "^STOXX50E": "^STOXX50E",
  "^FCHI": "^FCHI",
  DAX: "^GDAXI",
  DAX40: "^GDAXI",
  MDAX: "^MDAXI",
  TECDAX: "^TECDAX",
  FTSE: "^FTSE",
  FTSE100: "^FTSE",
  FTSE250: "^FTMC",
  EUROSTOXX50: "^STOXX50E",
  CAC40: "^FCHI",
};

const YAHOO_EXCHANGE_SUFFIX_RE = /\.(WA|DE|L|PA|AS|MI|SW|MC|F|BE)$/i;

export interface HistoricalSeries {
  prices: number[];
  volumes: number[];
  labels: string[];
  opens?: number[];
  highs?: number[];
  lows?: number[];
}

export interface YahooOhlcvSeries {
  prices: number[];
  volumes: number[];
  timestamps: number[];
  opens: number[];
  highs: number[];
  lows: number[];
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
  const direct = GPW_YAHOO_SYMBOL_MAP[symbol] || EU_YAHOO_SYMBOL_MAP[symbol] || EU_YAHOO_SYMBOL_MAP[symbol.toUpperCase()];
  if (direct) return direct;
  if (YAHOO_EXCHANGE_SUFFIX_RE.test(symbol)) {
    return symbol.replace(YAHOO_EXCHANGE_SUFFIX_RE, (m) => m.toUpperCase());
  }
  if (symbol.startsWith("^")) {
    return symbol.toUpperCase();
  }
  return `${symbol.toUpperCase()}.WA`;
}

export function toYahooEquitySymbol(symbol: string): string {
  return toYahooGpwSymbol(symbol);
}

function getHistoricalParams(interval: string, assetType: "crypto" | "gpw" | "eu") {
  if (assetType === "gpw" || assetType === "eu") {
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

function parseYahooChartResult(result: any): YahooOhlcvSeries {
  const currency = result?.meta?.currency;
  const scale = currency === "GBp" || currency === "GBX" ? 0.01 : 1;
  const rawClose = result?.indicators?.quote?.[0]?.close || [];
  const rawVolume = result?.indicators?.quote?.[0]?.volume || [];
  const rawTimestamps = result?.timestamp || [];
  const rawOpen = result?.indicators?.quote?.[0]?.open || [];
  const rawHigh = result?.indicators?.quote?.[0]?.high || [];
  const rawLow = result?.indicators?.quote?.[0]?.low || [];

  const prices: number[] = [];
  const volumes: number[] = [];
  const timestamps: number[] = [];
  const opens: number[] = [];
  const highs: number[] = [];
  const lows: number[] = [];

  rawClose.forEach((val: unknown, idx: number) => {
    if (val !== null && typeof val === "number" && Number.isFinite(val) && rawTimestamps[idx]) {
      const closeVal = parseFloat((val * scale).toFixed(2));
      prices.push(closeVal);
      volumes.push(typeof rawVolume[idx] === "number" && Number.isFinite(rawVolume[idx]) ? rawVolume[idx] : 0);
      timestamps.push(rawTimestamps[idx]);
      opens.push(typeof rawOpen[idx] === "number" && Number.isFinite(rawOpen[idx]) ? parseFloat((rawOpen[idx] * scale).toFixed(2)) : closeVal);
      highs.push(typeof rawHigh[idx] === "number" && Number.isFinite(rawHigh[idx]) ? parseFloat((rawHigh[idx] * scale).toFixed(2)) : closeVal);
      lows.push(typeof rawLow[idx] === "number" && Number.isFinite(rawLow[idx]) ? parseFloat((rawLow[idx] * scale).toFixed(2)) : closeVal);
    }
  });

  return { prices, volumes, timestamps, opens, highs, lows };
}

function getBucketKey(timestampSec: number, targetInterval: "1d" | "1wk" | "1mo"): string {
  const warsawDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date(timestampSec * 1000));
  if (targetInterval === "1d") return warsawDate;
  if (targetInterval === "1mo") return warsawDate.slice(0, 7);
  // 1wk: Monday of the Warsaw calendar week
  const [y, m, d] = warsawDate.split("-").map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = (utcDay.getUTCDay() + 6) % 7; // Monday = 0
  utcDay.setUTCDate(utcDay.getUTCDate() - dayOfWeek);
  return utcDay.toISOString().slice(0, 10);
}

export function aggregateHourlyOhlcv(hourly: YahooOhlcvSeries, targetInterval: "1d" | "1wk" | "1mo"): YahooOhlcvSeries {
  const buckets = new Map<string, { open: number; high: number; low: number; close: number; volume: number; timestamp: number }>();

  for (let i = 0; i < hourly.prices.length; i++) {
    const key = getBucketKey(hourly.timestamps[i], targetInterval);
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        open: hourly.opens[i],
        high: hourly.highs[i],
        low: hourly.lows[i],
        close: hourly.prices[i],
        volume: hourly.volumes[i],
        timestamp: hourly.timestamps[i],
      });
    } else {
      existing.high = Math.max(existing.high, hourly.highs[i]);
      existing.low = Math.min(existing.low, hourly.lows[i]);
      existing.close = hourly.prices[i];
      existing.volume += hourly.volumes[i];
      existing.timestamp = hourly.timestamps[i];
    }
  }

  const prices: number[] = [];
  const volumes: number[] = [];
  const timestamps: number[] = [];
  const opens: number[] = [];
  const highs: number[] = [];
  const lows: number[] = [];

  for (const b of buckets.values()) {
    prices.push(b.close);
    volumes.push(b.volume);
    timestamps.push(b.timestamp);
    opens.push(b.open);
    highs.push(b.high);
    lows.push(b.low);
  }

  return { prices, volumes, timestamps, opens, highs, lows };
}

export async function fetchYahooGpwChart(
  symbol: string,
  yahooInterval: string,
  yahooRange: string
): Promise<YahooOhlcvSeries | null> {
  const yahooSymbol = toYahooGpwSymbol(symbol);
  const fetchChart = async (iv: string, rng: string): Promise<YahooOhlcvSeries | null> => {
    const response = await fetchWithRetry(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${iv}&range=${rng}`,
      { headers: YAHOO_FETCH_HEADERS },
      { timeoutMs: 10000, retries: 2, retryDelayMs: 600 }
    );
    if (!response.ok) return null;
    const json = (await response.json()) as any;
    const result = json?.chart?.result?.[0];
    if (!result) return null;
    return parseYahooChartResult(result);
  };

  const primary = await fetchChart(yahooInterval, yahooRange);
  if (primary && primary.prices.length >= 2) {
    return primary;
  }

  // Yahoo Finance returns only 1 point for 1d/1wk/1mo on several GPW indices (WIG20.WA, WIG.WA, etc.).
  // Fall back to 1h candles (available up to 2y) and aggregate them into daily/weekly/monthly bars.
  if (yahooInterval === "1d" || yahooInterval === "1wk" || yahooInterval === "1mo") {
    const hourly = await fetchChart("1h", "2y");
    if (hourly && hourly.prices.length >= 2) {
      const aggregated = aggregateHourlyOhlcv(hourly, yahooInterval);
      if (aggregated.prices.length >= 2) {
        return aggregated;
      }
      return hourly;
    }
  }

  return primary && primary.prices.length > 0 ? primary : null;
}

async function fetchGpwHistorical(symbol: string, interval: string): Promise<HistoricalSeries | null> {
  const { yahooInterval, yahooRange } = getHistoricalParams(interval, "gpw") as {
    yahooInterval: string;
    yahooRange: string;
  };

  const series = await fetchYahooGpwChart(symbol, yahooInterval, yahooRange);
  if (!series || series.prices.length === 0) return null;

  return {
    prices: series.prices,
    volumes: series.volumes,
    labels: series.timestamps.map((ts) => new Date(ts * 1000).toISOString()),
    opens: series.opens,
    highs: series.highs,
    lows: series.lows,
  };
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

export const CRYPTO_INDEX_SYMBOL = "CRYPTO-INDEX";

export const CRYPTO_INDEX_BASKET: Array<{ symbol: string; weight: number }> = [
  { symbol: "BTC", weight: 0.25 },
  { symbol: "ETH", weight: 0.15 },
  { symbol: "SOL", weight: 0.12 },
  { symbol: "ADA", weight: 0.08 },
  { symbol: "DOT", weight: 0.08 },
  { symbol: "UNI", weight: 0.08 },
  { symbol: "AAVE", weight: 0.08 },
  { symbol: "MKR", weight: 0.06 },
  { symbol: "LDO", weight: 0.05 },
  { symbol: "DOGE", weight: 0.05 },
];

export async function fetchCryptoIndexHistorical(interval: string): Promise<HistoricalSeries | null> {
  const seriesResults = await Promise.all(
    CRYPTO_INDEX_BASKET.map(async (item) => ({
      symbol: item.symbol,
      weight: item.weight,
      series: await fetchCryptoHistorical(item.symbol, interval),
    }))
  );

  const valid = seriesResults.filter(
    (item): item is { symbol: string; weight: number; series: HistoricalSeries } =>
      Boolean(item.series && item.series.prices.length >= 2)
  );
  if (valid.length === 0) return null;

  // Use the longest constituent series (usually BTC) as the time spine
  const spine = valid.reduce((best, cur) =>
    cur.series.labels.length > best.series.labels.length ? cur : best
  ).series;

  const totalWeight = valid.reduce((sum, item) => sum + item.weight, 0) || 1;
  const labelMaps = valid.map((item) => {
    const map = new Map<string, number>();
    item.series.labels.forEach((lbl, idx) => map.set(lbl, idx));
    const basePrice = item.series.prices[0] || 1;
    return { item, map, basePrice };
  });

  const prices: number[] = [];
  const volumes: number[] = [];
  const labels: string[] = [];
  const opens: number[] = [];
  const highs: number[] = [];
  const lows: number[] = [];

  for (let i = 0; i < spine.labels.length; i++) {
    const lbl = spine.labels[i];
    let sumClose = 0;
    let sumOpen = 0;
    let sumHigh = 0;
    let sumLow = 0;
    let sumUsdVol = 0;
    let coveredWeight = 0;

    for (const { item, map, basePrice } of labelMaps) {
      const idx = map.get(lbl);
      if (idx === undefined || basePrice <= 0) continue;
      const s = item.series;
      const c = s.prices[idx];
      const o = s.opens?.[idx] ?? c;
      const h = s.highs?.[idx] ?? c;
      const l = s.lows?.[idx] ?? c;
      const v = s.volumes[idx] ?? 0;

      sumClose += item.weight * (c / basePrice);
      sumOpen += item.weight * (o / basePrice);
      sumHigh += item.weight * (h / basePrice);
      sumLow += item.weight * (l / basePrice);
      sumUsdVol += v * c;
      coveredWeight += item.weight;
    }

    if (coveredWeight <= 0) continue;
    const normFactor = 1000 / coveredWeight;
    const closeVal = parseFloat((sumClose * normFactor).toFixed(2));
    const openVal = parseFloat((sumOpen * normFactor).toFixed(2));
    const highVal = parseFloat(Math.max(openVal, closeVal, sumHigh * normFactor).toFixed(2));
    const lowVal = parseFloat(Math.min(openVal, closeVal, sumLow * normFactor).toFixed(2));

    prices.push(closeVal);
    opens.push(openVal);
    highs.push(highVal);
    lows.push(lowVal);
    volumes.push(Math.round(sumUsdVol * (totalWeight / coveredWeight)));
    labels.push(lbl);
  }

  return prices.length >= 2 ? { prices, volumes, labels, opens, highs, lows } : null;
}

export async function fetchHistoricalSeries(
  symbol: string,
  interval: string,
  assetType: "crypto" | "gpw" | "eu" = "crypto"
): Promise<HistoricalSeries | null> {
  try {
    if (symbol.toUpperCase() === CRYPTO_INDEX_SYMBOL) {
      return await fetchCryptoIndexHistorical(interval);
    }
    if (assetType === "gpw" || assetType === "eu") {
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
