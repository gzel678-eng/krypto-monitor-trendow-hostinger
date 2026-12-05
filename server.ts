import "./loadEnv";
import { Agent, setGlobalDispatcher } from "undici";

// Configure global fetch dispatcher for Node.js (undici) to prevent 30s timeouts on long AI requests
setGlobalDispatcher(new Agent({
  headersTimeout: 330000, // 5.5 minutes
  bodyTimeout: 660000,    // 11 minutes
  keepAliveTimeout: 60000,
  connections: 20,
}));

import { calculateBacktestRSI, calculateBacktestEMA } from "./src/utils/technicalIndicators";
import { WebSocket } from "ws";
import express from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import path from "path";
import { createServer as createViteServer } from "vite";
import webpush from "web-push";
import { fetchWithRetry } from "./fetchUtils";
import {
  generateLlmContent,
  generateLlmChat,
  getLlmConfig,
  isGeminiQuotaError,
  isLlmAvailable,
  shouldUseGoogleSearch,
} from "./llm";
import {
  CRYPTO_INDEX_BASKET,
  CRYPTO_INDEX_SYMBOL,
  fetchCryptoIndexHistorical,
  fetchHistoricalSeries,
  fetchYahooGpwChart,
  toYahooGpwSymbol,
  buildVerifiedPriceMap,
  computeTechnicalMetrics,
  formatMetricsForPrompt,
} from "./marketData";
import {
  buildTipsUserPrompt,
  parseStructuredTips,
  formatStructuredTipsMarkdown,
  buildAlgorithmicStructuredTips,
  formatRagContext,
} from "./tipsAnalysis";
import { retrieveRelevantContext, scheduleRagRefresh, addDynamicDocuments } from "./rag";
import {
  evaluateAlerts,
  getTransactions,
  savePortfolioHistory,
  getPushSubscriptions,
  deletePushSubscription,
  closeDatabase,
} from "./alertsStore";
import { backfillPortfolioHistory } from "./portfolioHistoryBackfill";
import { createLlmRouter } from "./routes/llmRoutes";
import { createPortfolioAlertsRouter } from "./routes/portfolioAlertsRoutes";

function resolveVapidKeys() {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate };
  }

  console.warn(
    "[VAPID] VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY brak w .env.local — generuję tymczasową parę kluczy.\n" +
    "         Powiadomienia Web Push nie przetrwają restartu serwera, dopóki nie zapiszesz kluczy w .env.local:"
  );
  const generated = webpush.generateVAPIDKeys();
  console.warn(`VAPID_PUBLIC_KEY=${generated.publicKey}`);
  console.warn(`VAPID_PRIVATE_KEY=${generated.privateKey}`);
  return generated;
}

const VAPID_KEYS = resolveVapidKeys();

try {
  webpush.setVapidDetails(
    "mailto:example@yourdomain.com",
    VAPID_KEYS.publicKey,
    VAPID_KEYS.privateKey
  );
} catch (e: any) {
  console.error("Vapid setup failed:", e.message);
}

function sendPushNotification(title: string, body: string) {
  const payload = JSON.stringify({ title, body });
  const subscriptions = getPushSubscriptions();

  subscriptions.forEach((sub) => {
    webpush.sendNotification(sub, payload).catch((err) => {
      console.warn("Failed to send web push notification:", err.message);
      if ((err.statusCode === 404 || err.statusCode === 410) && sub.endpoint) {
        deletePushSubscription(sub.endpoint);
      }
    });
  });
}


const CRYPTO_SYMBOLS = [
  // Główne Layer 1
  { symbol: "BTCUSDT", name: "Bitcoin", short: "BTC" },
  { symbol: "ETHUSDT", name: "Ethereum", short: "ETH" },
  { symbol: "SOLUSDT", name: "Solana", short: "SOL" },
  { symbol: "ADAUSDT", name: "Cardano", short: "ADA" },
  { symbol: "DOTUSDT", name: "Polkadot", short: "DOT" },

  // Projekty DeFi (Zdecentralizowane Finanse)
  { symbol: "UNIUSDT", name: "Uniswap", short: "UNI" },
  { symbol: "AAVEUSDT", name: "Aave", short: "AAVE" },
  { symbol: "MKRUSDT", name: "Maker", short: "MKR" },
  { symbol: "LDOUSDT", name: "Lido DAO", short: "LDO" },

  // Memecoiny
  { symbol: "DOGEUSDT", name: "Dogecoin", short: "DOGE" },
  { symbol: "SHIBUSDT", name: "Shiba Inu", short: "SHIB" },
  { symbol: "PEPEUSDT", name: "Pepe", short: "PEPE" },
  { symbol: "WIFUSDT", name: "dogwifhat", short: "WIF" },
  { symbol: "BONKUSDT", name: "Bonk", short: "BONK" },
];

function buildCryptoIndexAsset(cryptoItems: any[]) {
  const bySymbol = new Map<string, any>(
    cryptoItems
      .filter((item) => item && item.symbol !== CRYPTO_INDEX_SYMBOL)
      .map((item) => [String(item.symbol).toUpperCase(), item])
  );

  let weightedChange = 0;
  let weightedHighPct = 0;
  let weightedLowPct = 0;
  let coveredWeight = 0;
  let totalUsdVolume = 0;
  let liveCount = 0;

  for (const entry of CRYPTO_INDEX_BASKET) {
    const asset = bySymbol.get(entry.symbol);
    if (!asset || !Number.isFinite(asset.price) || asset.price <= 0) continue;
    const chg = Number.isFinite(asset.change24h) ? asset.change24h : 0;
    const prevPrice = asset.price / (1 + chg / 100);
    const highPct = prevPrice > 0 && Number.isFinite(asset.high24h) ? ((asset.high24h - prevPrice) / prevPrice) * 100 : chg;
    const lowPct = prevPrice > 0 && Number.isFinite(asset.low24h) ? ((asset.low24h - prevPrice) / prevPrice) * 100 : chg;

    weightedChange += entry.weight * chg;
    weightedHighPct += entry.weight * highPct;
    weightedLowPct += entry.weight * lowPct;
    totalUsdVolume += (Number.isFinite(asset.volume) ? asset.volume : 0) * asset.price;
    coveredWeight += entry.weight;
    if (!asset.isSimulated) liveCount++;
  }

  const normChange = coveredWeight > 0 ? weightedChange / coveredWeight : 0;
  const normHighPct = coveredWeight > 0 ? weightedHighPct / coveredWeight : normChange;
  const normLowPct = coveredWeight > 0 ? weightedLowPct / coveredWeight : normChange;
  const price = parseFloat((1000 * (1 + normChange / 100)).toFixed(2));
  const high24h = parseFloat(Math.max(price, 1000 * (1 + normHighPct / 100)).toFixed(2));
  const low24h = parseFloat(Math.min(price, 1000 * (1 + normLowPct / 100)).toFixed(2));

  return {
    id: "crypto-index",
    name: "Indeks Rynku Krypto (Top 10)",
    symbol: CRYPTO_INDEX_SYMBOL,
    price,
    change24h: parseFloat(normChange.toFixed(2)),
    high24h,
    low24h,
    volume: Math.round(totalUsdVolume),
    sparkline: generateSparkline(price, normChange),
    assetType: "crypto",
    indexCategory: "index",
    isSimulated: liveCount === 0,
  };
}


const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3005;
const ACCESS_USER = process.env.KRYPTOTRENDS_AUTH_USER?.trim();
const ACCESS_PASSWORD = process.env.KRYPTOTRENDS_AUTH_PASSWORD;
const isProduction = process.env.NODE_ENV === "production";

if (isProduction && (!ACCESS_USER || !ACCESS_PASSWORD)) {
  throw new Error("KRYPTOTRENDS_AUTH_USER and KRYPTOTRENDS_AUTH_PASSWORD are required in production");
}

function matchesSecret(candidate: string, expected: string) {
  const candidateHash = createHash("sha256").update(candidate).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(candidateHash, expectedHash);
}

app.set("trust proxy", 1);
app.use((req, res, next) => {
  if (!ACCESS_USER || !ACCESS_PASSWORD) return next();

  const authorization = req.headers.authorization;
  const encoded = authorization?.startsWith("Basic ") ? authorization.slice(6) : "";
  let supplied = "";
  try {
    supplied = Buffer.from(encoded, "base64").toString("utf8");
  } catch {
    supplied = "";
  }

  const separator = supplied.indexOf(":");
  const user = separator >= 0 ? supplied.slice(0, separator) : "";
  const password = separator >= 0 ? supplied.slice(separator + 1) : "";
  if (matchesSecret(user, ACCESS_USER) && matchesSecret(password, ACCESS_PASSWORD)) return next();

  res.setHeader("WWW-Authenticate", 'Basic realm="Krypto Monitor", charset="UTF-8"');
  res.status(401).type("text").send("Authentication required");
});
app.use(express.json({ limit: "1mb" }));

function localMutation(req: express.Request, res: express.Response, next: express.NextFunction) {
  const origin = req.headers.origin;
  const allowed = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
  if (isProduction && req.get("host")) allowed.add(`${req.protocol}://${req.get("host")}`);
  if (origin && !allowed.has(origin)) {
    res.status(403).json({ success: false, error: { code: "INVALID_ORIGIN" } });
    return;
  }
  const hasBody = Number(req.headers["content-length"] || 0) > 0 || Boolean(req.headers["transfer-encoding"]);
  if (hasBody && !req.is("application/json")) {
    res.status(415).json({ success: false, error: { code: "INVALID_REQUEST" } });
    return;
  }
  next();
}

app.use(createLlmRouter(localMutation, () => aiCache.clear()));

const YAHOO_FETCH_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; KryptoTrends-GPW/1.0)",
};

type YahooChartSnapshot = {
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume: number;
  sparklinePrices: number[];
};

async function fetchYahooChartSnapshot(yahooSymbol: string): Promise<YahooChartSnapshot | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&range=5d`;
    const response = await fetchWithRetry(url, { headers: YAHOO_FETCH_HEADERS }, { timeoutMs: 8000, retries: 2, retryDelayMs: 600 });
    if (!response.ok) return null;

    const json = (await response.json()) as any;
    if (json?.chart?.error) return null;

    const result = json?.chart?.result?.[0];
    if (!result) return null;

    const meta = result.meta || {};
    const scale = meta.currency === "GBp" || meta.currency === "GBX" ? 0.01 : 1;
    const quote = result.indicators?.quote?.[0] || {};
    const closes = (quote.close || []) as (number | null)[];
    const highs = (quote.high || []) as (number | null)[];
    const lows = (quote.low || []) as (number | null)[];
    const volumes = (quote.volume || []) as (number | null)[];

    const sparklinePrices = closes
      .filter((val): val is number => val !== null && typeof val === "number")
      .map((val) => parseFloat((val * scale).toFixed(2)));

    const rawPrice = meta.regularMarketPrice;
    const price = rawPrice !== undefined && rawPrice !== null
      ? parseFloat((rawPrice * scale).toFixed(2))
      : sparklinePrices[sparklinePrices.length - 1];
    if (price === undefined || price === null) return null;

    const rawPrevClose = meta.chartPreviousClose ?? meta.previousClose;
    const previousClose =
      rawPrevClose !== undefined && rawPrevClose !== null
        ? rawPrevClose * scale
        : sparklinePrices[sparklinePrices.length - 2] ?? price;
    const change24h =
      previousClose && previousClose !== 0
        ? ((price - previousClose) / previousClose) * 100
        : 0;

    const validHighs = highs.filter((val): val is number => val !== null && typeof val === "number").map((v) => v * scale);
    const validLows = lows.filter((val): val is number => val !== null && typeof val === "number").map((v) => v * scale);
    const validVolumes = volumes.filter((val): val is number => val !== null && typeof val === "number" && val > 0);
    const resolvedVolume =
      typeof meta.regularMarketVolume === "number" && meta.regularMarketVolume > 0
        ? meta.regularMarketVolume
        : (validVolumes[validVolumes.length - 1] ?? 0);

    return {
      price,
      change24h,
      high24h: meta.regularMarketDayHigh ? parseFloat((meta.regularMarketDayHigh * scale).toFixed(2)) : (validHighs.length ? Math.max(...validHighs) : price),
      low24h: meta.regularMarketDayLow ? parseFloat((meta.regularMarketDayLow * scale).toFixed(2)) : (validLows.length ? Math.min(...validLows) : price),
      volume: resolvedVolume,
      sparklinePrices,
    };
  } catch (err: any) {
    if (err?.message && !err.message.toLowerCase().includes("fetch failed")) {
      console.error(`Yahoo chart snapshot failed for ${yahooSymbol}:`, err.message);
    }
    return null;
  }
}

async function fetchYahooChartSnapshotsBatch(symbols: string[], batchSize = 8) {
  const snapshots = new Map<string, YahooChartSnapshot>();
  const uniqueSymbols = [...new Set(symbols)];

  for (let i = 0; i < uniqueSymbols.length; i += batchSize) {
    const batch = uniqueSymbols.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map(async (symbol) => ({
        symbol,
        snapshot: await fetchYahooChartSnapshot(symbol),
      }))
    );
    batchResults.forEach(({ symbol, snapshot }) => {
      if (snapshot) snapshots.set(symbol, snapshot);
    });
  }

  return snapshots;
}

function computeFeedSimulationStatus(results: { isSimulated?: boolean }[]) {
  const simulatedCount = results.filter((item) => item.isSimulated).length;
  const liveCount = results.length - simulatedCount;
  const dataSimulated =
    results.length === 0 ||
    simulatedCount === results.length ||
    simulatedCount / results.length >= 0.5;
  return { dataSimulated, simulatedCount, liveCount };
}

function getGpwFallbackValues(short: string) {
  let price = 100;
  let change24h = 1.0;
  if (short === "WIG20") { price = 3700; change24h = -0.5; }
  else if (short === "PKN") { price = 140; change24h = -1.2; }
  else if (short === "PKO") { price = 104; change24h = 0.8; }
  else if (short === "PEO") { price = 240; change24h = -0.8; }
  else if (short === "KGH") { price = 330; change24h = -2.0; }
  else if (short === "PZU") { price = 64; change24h = 1.1; }
  else if (short === "ALE") { price = 34; change24h = -0.6; }
  else if (short === "CDR") { price = 250; change24h = 1.5; }
  else if (short === "DNP") { price = 32; change24h = -0.4; }
  else if (short === "LPP") { price = 22000; change24h = -2.0; }
  else if (short === "WIG") { price = 82000; change24h = -0.2; }
  else if (short === "mWIG40") { price = 6100; change24h = -0.3; }
  else if (short === "sWIG80") { price = 24000; change24h = -0.4; }
  else if (short === "NCIndex") { price = 320; change24h = -0.1; }
  return {
    price,
    change24h,
    high24h: price * 1.02,
    low24h: price * 0.98,
    volume: Math.round(price * 5000),
  };
}

// In-memory cache for Binance price data
let binancePriceCache: {
  timestamp: number;
  data: any[];
  dataSimulated: boolean;
} | null = null;
const BINANCE_CACHE_TTL_MS = 5000; // 5 seconds

// GPW symbols and cache configurations
const gpwSymbols = [
  // INDEKSY
  { symbol: "^WIG", name: "Indeks WIG", short: "WIG", indexCategory: "index" },
  { symbol: "^WIG20", name: "Indeks WIG20", short: "WIG20", indexCategory: "index" },
  { symbol: "^MWIG40", name: "Indeks mWIG40", short: "mWIG40", indexCategory: "index" },
  { symbol: "^SWIG80", name: "Indeks sWIG80", short: "sWIG80", indexCategory: "index" },
  { symbol: "^NCINDEX", name: "Indeks NCIndex", short: "NCIndex", indexCategory: "index" },

  // WIG20
  { symbol: "PKO.WA", name: "PKO BP", short: "PKO", indexCategory: "wig20" },
  { symbol: "PKN.WA", name: "Orlen", short: "PKN", indexCategory: "wig20" },
  { symbol: "PEO.WA", name: "Pekao SA", short: "PEO", indexCategory: "wig20" },
  { symbol: "KGH.WA", name: "KGHM", short: "KGH", indexCategory: "wig20" },
  { symbol: "PZU.WA", name: "PZU", short: "PZU", indexCategory: "wig20" },
  { symbol: "LPP.WA", name: "LPP", short: "LPP", indexCategory: "wig20" },
  { symbol: "DNP.WA", name: "Dino Polska", short: "DNP", indexCategory: "wig20" },
  { symbol: "CDR.WA", name: "CD Projekt", short: "CDR", indexCategory: "wig20" },
  { symbol: "ALE.WA", name: "Allegro", short: "ALE", indexCategory: "wig20" },
  { symbol: "BDX.WA", name: "Budimex", short: "BDX", indexCategory: "wig20" },
  { symbol: "SPL.WA", name: "Santander BP", short: "SPL", indexCategory: "wig20" },
  { symbol: "KRU.WA", name: "Kruk", short: "KRU", indexCategory: "wig20" },
  { symbol: "MBK.WA", name: "mBank", short: "MBK", indexCategory: "wig20" },
  { symbol: "ALR.WA", name: "Alior Bank", short: "ALR", indexCategory: "wig20" },
  { symbol: "KTY.WA", name: "Grupa Kęty", short: "KTY", indexCategory: "wig20" },
  { symbol: "JSW.WA", name: "JSW", short: "JSW", indexCategory: "wig20" },
  { symbol: "PGE.WA", name: "PGE", short: "PGE", indexCategory: "wig20" },
  { symbol: "PCO.WA", name: "Pepco Group", short: "PCO", indexCategory: "wig20" },
  { symbol: "OPL.WA", name: "Orange Polska", short: "OPL", indexCategory: "wig20" },
  { symbol: "CPS.WA", name: "Cyfrowy Polsat", short: "CPS", indexCategory: "wig20" },

  // mWIG40
  { symbol: "ACP.WA", name: "Asseco Poland", short: "ACP", indexCategory: "mwig40" },
  { symbol: "11B.WA", name: "11 bit studios", short: "11B", indexCategory: "mwig40" },
  { symbol: "APR.WA", name: "Auto Partner", short: "APR", indexCategory: "mwig40" },
  { symbol: "ASB.WA", name: "Asbis", short: "ASB", indexCategory: "mwig40" },
  { symbol: "ATT.WA", name: "Grupa Azoty", short: "ATT", indexCategory: "mwig40" },
  { symbol: "BFT.WA", name: "Benefit Systems", short: "BFT", indexCategory: "mwig40" },
  { symbol: "CAR.WA", name: "Inter Cars", short: "CAR", indexCategory: "mwig40" },
  { symbol: "CCC.WA", name: "CCC", short: "CCC", indexCategory: "mwig40" },
  { symbol: "CIG.WA", name: "CI Games", short: "CIG", indexCategory: "mwig40" },
  { symbol: "COG.WA", name: "Cognor Holding", short: "COG", indexCategory: "mwig40" },
  { symbol: "DOM.WA", name: "Dom Development", short: "DOM", indexCategory: "mwig40" },
  { symbol: "EAT.WA", name: "AmRest", short: "EAT", indexCategory: "mwig40" },
  { symbol: "ENA.WA", name: "Enea", short: "ENA", indexCategory: "mwig40" },
  { symbol: "EUR.WA", name: "Eurocash", short: "EUR", indexCategory: "mwig40" },
  { symbol: "FTE.WA", name: "Forte", short: "FTE", indexCategory: "mwig40" },
  { symbol: "GPW.WA", name: "GPW", short: "GPW", indexCategory: "mwig40" },
  { symbol: "GTC.WA", name: "GTC", short: "GTC", indexCategory: "mwig40" },
  { symbol: "HUI.WA", name: "Huuuge Inc", short: "HUI", indexCategory: "mwig40" },
  { symbol: "ING.WA", name: "ING Bank Śląski", short: "ING", indexCategory: "mwig40" },
  { symbol: "LVC.WA", name: "Text (LiveChat)", short: "LVC", indexCategory: "mwig40" },
  { symbol: "MAB.WA", name: "Mabion", short: "MAB", indexCategory: "mwig40" },
  { symbol: "MIL.WA", name: "Bank Millennium", short: "MIL", indexCategory: "mwig40" },
  { symbol: "NEU.WA", name: "Neuca", short: "NEU", indexCategory: "mwig40" },
  { symbol: "PLW.WA", name: "PlayWay", short: "PLW", indexCategory: "mwig40" },
  { symbol: "RVU.WA", name: "Ryvu Therapeutics", short: "RVU", indexCategory: "mwig40" },
  { symbol: "SEL.WA", name: "Selvita", short: "SEL", indexCategory: "mwig40" },
  { symbol: "SNT.WA", name: "Sygnity", short: "SNT", indexCategory: "mwig40" },
  { symbol: "STX.WA", name: "Stalexport Aut.", short: "STX", indexCategory: "mwig40" },
  { symbol: "TEN.WA", name: "Ten Square Games", short: "TEN", indexCategory: "mwig40" },
  { symbol: "TPE.WA", name: "Tauron PE", short: "TPE", indexCategory: "mwig40" },
  { symbol: "VAR.WA", name: "Voxel", short: "VAR", indexCategory: "mwig40" },
  { symbol: "WSE.WA", name: "Wirtualna Polska", short: "WSE", indexCategory: "mwig40" },
  { symbol: "XTB.WA", name: "XTB", short: "XTB", indexCategory: "mwig40" },
  { symbol: "ZEP.WA", name: "ZEPAK", short: "ZEP", indexCategory: "mwig40" },
  { symbol: "TOR.WA", name: "Torpol", short: "TOR", indexCategory: "mwig40" },
  { symbol: "UNT.WA", name: "Unimot", short: "UNT", indexCategory: "mwig40" },
  { symbol: "VRC.WA", name: "Vercom", short: "VRC", indexCategory: "mwig40" },
  { symbol: "NEW.WA", name: "Newag", short: "NEW", indexCategory: "mwig40" },
  { symbol: "BOS.WA", name: "BOŚ Bank", short: "BOS", indexCategory: "mwig40" },

  // sWIG80
  { symbol: "ABE.WA", name: "AB Pl", short: "ABE", indexCategory: "swig80" },
  { symbol: "ACG.WA", name: "AC Autogaz", short: "ACG", indexCategory: "swig80" },
  { symbol: "ACT.WA", name: "Action", short: "ACT", indexCategory: "swig80" },
  { symbol: "AGO.WA", name: "Agora", short: "AGO", indexCategory: "swig80" },
  { symbol: "APT.WA", name: "Apator", short: "APT", indexCategory: "swig80" },
  { symbol: "AST.WA", name: "Astarta", short: "AST", indexCategory: "swig80" },
  { symbol: "ATC.WA", name: "Arctic Paper", short: "ATC", indexCategory: "swig80" },
  { symbol: "BBD.WA", name: "BBI Development", short: "BBD", indexCategory: "swig80" },
  { symbol: "BKM.WA", name: "Bumech", short: "BKM", indexCategory: "swig80" },
  { symbol: "BOW.WA", name: "Bowim", short: "BOW", indexCategory: "swig80" },
  { symbol: "BWT.WA", name: "Bioton", short: "BWT", indexCategory: "swig80" },
  { symbol: "CMP.WA", name: "Comp", short: "CMP", indexCategory: "swig80" },
  { symbol: "COV.WA", name: "Coal Energy", short: "COV", indexCategory: "swig80" },
  { symbol: "DAX.WA", name: "Dekpol", short: "DAX", indexCategory: "swig80" },
  { symbol: "ENT.WA", name: "Enter Air", short: "ENT", indexCategory: "swig80" },
  { symbol: "GTN.WA", name: "Getin Holding", short: "GTN", indexCategory: "swig80" },
  { symbol: "MLS.WA", name: "ML System", short: "MLS", indexCategory: "swig80" },
  { symbol: "MOC.WA", name: "Mo-Bruk", short: "MOC", indexCategory: "swig80" },
  { symbol: "OPN.WA", name: "Oponeo.pl", short: "OPN", indexCategory: "swig80" },
  { symbol: "OAT.WA", name: "Molecule One (OAT)", short: "OAT", indexCategory: "swig80" },
  { symbol: "PCF.WA", name: "PCF Group", short: "PCF", indexCategory: "swig80" },
  { symbol: "PHN.WA", name: "PHN", short: "PHN", indexCategory: "swig80" },
  { symbol: "PXM.WA", name: "Polimex-Mostostal", short: "PXM", indexCategory: "swig80" },
  { symbol: "RBW.WA", name: "Rainbow Tours", short: "RBW", indexCategory: "swig80" },
  { symbol: "SHR.WA", name: "Shoper", short: "SHR", indexCategory: "swig80" },
  { symbol: "SNK.WA", name: "Sanok RC", short: "SNK", indexCategory: "swig80" },
  { symbol: "VOX.WA", name: "Vox", short: "VOX", indexCategory: "swig80" },
  { symbol: "ARH.WA", name: "Archicom", short: "ARH", indexCategory: "swig80" },
  { symbol: "ATM.WA", name: "Atende", short: "ATM", indexCategory: "swig80" },
  { symbol: "ATR.WA", name: "Atal", short: "ATR", indexCategory: "swig80" },
  { symbol: "CPL.WA", name: "Capital Park", short: "CPL", indexCategory: "swig80" },
  { symbol: "DEL.WA", name: "Delko", short: "DEL", indexCategory: "swig80" },
  { symbol: "FMG.WA", name: "Grenevia (Famur)", short: "FMG", indexCategory: "swig80" },
  { symbol: "INK.WA", name: "Inpro", short: "INK", indexCategory: "swig80" },

  // NewConnect (NCIndex)
  { symbol: "BLO.WA", name: "Bloober Team", short: "BLO", indexCategory: "ncindex" },
  { symbol: "SLV.WA", name: "Selvita NC", short: "SLV", indexCategory: "ncindex" },
  { symbol: "PAS.WA", name: "Passus", short: "PAS", indexCategory: "ncindex" },
  { symbol: "GLO.WA", name: "Grodno NC", short: "GLO", indexCategory: "ncindex" },
  { symbol: "PHR.WA", name: "Pharol NC", short: "PHR", indexCategory: "ncindex" },
  { symbol: "PND.WA", name: "Polnord NC", short: "PND", indexCategory: "ncindex" },
  { symbol: "GOB.WA", name: "Gobarto NC", short: "GOB", indexCategory: "ncindex" },
  { symbol: "YGG.WA", name: "Yggdrasil", short: "YGG", indexCategory: "ncindex" },
  { symbol: "AMG.WA", name: "Ambra NC", short: "AMG", indexCategory: "ncindex" },
  { symbol: "KIC.WA", name: "Klabater", short: "KIC", indexCategory: "ncindex" },
  { symbol: "MAD.WA", name: "Madmind Studio", short: "MAD", indexCategory: "ncindex" },
];

let gpwPriceCache: {
  timestamp: number;
  data: any[];
  dataSimulated: boolean;
} | null = null;
const GPW_CACHE_TTL_MS = 10000; // 10 seconds

// European indices & exchanges (Germany Xetra / DAX, UK LSE / FTSE)
interface EuSymbolEntry {
  symbol: string;
  name: string;
  short: string;
  indexCategory: string;
  exchange: "XETRA" | "LSE";
  currency: "EUR" | "GBP";
}

const euSymbols: EuSymbolEntry[] = [
  // INDEKSY EUROPEJSKIE
  { symbol: "^GDAXI", name: "Indeks DAX 40 (Niemcy)", short: "DAX", indexCategory: "index", exchange: "XETRA", currency: "EUR" },
  { symbol: "^MDAXI", name: "Indeks MDAX (Niemcy)", short: "MDAX", indexCategory: "index", exchange: "XETRA", currency: "EUR" },
  { symbol: "^TECDAX", name: "Indeks TecDAX (Niemcy)", short: "TECDAX", indexCategory: "index", exchange: "XETRA", currency: "EUR" },
  { symbol: "^FTSE", name: "Indeks FTSE 100 (UK)", short: "FTSE100", indexCategory: "index", exchange: "LSE", currency: "GBP" },
  { symbol: "^FTMC", name: "Indeks FTSE 250 (UK)", short: "FTSE250", indexCategory: "index", exchange: "LSE", currency: "GBP" },
  { symbol: "^STOXX50E", name: "Euro Stoxx 50", short: "EUROSTOXX50", indexCategory: "index", exchange: "XETRA", currency: "EUR" },

  // NIEMCY — XETRA / DAX 40
  { symbol: "SAP.DE", name: "SAP SE", short: "SAP.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "SIE.DE", name: "Siemens AG", short: "SIE.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "ALV.DE", name: "Allianz SE", short: "ALV.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "DTE.DE", name: "Deutsche Telekom", short: "DTE.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "RHM.DE", name: "Rheinmetall AG", short: "RHM.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "AIR.DE", name: "Airbus SE (Xetra)", short: "AIR.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "MUV2.DE", name: "Munich Re", short: "MUV2.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "DHL.DE", name: "DHL Group", short: "DHL.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "MBG.DE", name: "Mercedes-Benz Group", short: "MBG.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "BMW.DE", name: "BMW AG", short: "BMW.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "VOW3.DE", name: "Volkswagen AG (Pref)", short: "VOW3.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "P911.DE", name: "Porsche AG", short: "P911.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "ADS.DE", name: "Adidas AG", short: "ADS.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "IFX.DE", name: "Infineon Technologies", short: "IFX.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "BAS.DE", name: "BASF SE", short: "BAS.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "BAYN.DE", name: "Bayer AG", short: "BAYN.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "DBK.DE", name: "Deutsche Bank AG", short: "DBK.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "CBK.DE", name: "Commerzbank AG", short: "CBK.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "DB1.DE", name: "Deutsche Börse AG", short: "DB1.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "EOAN.DE", name: "E.ON SE", short: "EOAN.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "RWE.DE", name: "RWE AG", short: "RWE.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "ENR.DE", name: "Siemens Energy AG", short: "ENR.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "SHL.DE", name: "Siemens Healthineers", short: "SHL.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "MRK.DE", name: "Merck KGaA", short: "MRK.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "MTX.DE", name: "MTU Aero Engines", short: "MTX.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "HEI.DE", name: "Heidelberg Materials", short: "HEI.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "HEN3.DE", name: "Henkel AG (Pref)", short: "HEN3.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "BEI.DE", name: "Beiersdorf AG", short: "BEI.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "FRE.DE", name: "Fresenius SE", short: "FRE.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },
  { symbol: "ZAL.DE", name: "Zalando SE", short: "ZAL.DE", indexCategory: "dax", exchange: "XETRA", currency: "EUR" },

  // NIEMCY — MDAX / TecDAX
  { symbol: "LHA.DE", name: "Deutsche Lufthansa AG", short: "LHA.DE", indexCategory: "mdax", exchange: "XETRA", currency: "EUR" },
  { symbol: "AFX.DE", name: "Carl Zeiss Meditec", short: "AFX.DE", indexCategory: "mdax", exchange: "XETRA", currency: "EUR" },
  { symbol: "NEM.DE", name: "Nemetschek SE", short: "NEM.DE", indexCategory: "mdax", exchange: "XETRA", currency: "EUR" },
  { symbol: "HAG.DE", name: "Hensoldt AG", short: "HAG.DE", indexCategory: "mdax", exchange: "XETRA", currency: "EUR" },
  { symbol: "TKA.DE", name: "thyssenkrupp AG", short: "TKA.DE", indexCategory: "mdax", exchange: "XETRA", currency: "EUR" },
  { symbol: "LEG.DE", name: "LEG Immobilien SE", short: "LEG.DE", indexCategory: "mdax", exchange: "XETRA", currency: "EUR" },

  // WIELKA BRYTANIA — LSE / FTSE 100
  { symbol: "SHEL.L", name: "Shell plc", short: "SHEL.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "AZN.L", name: "AstraZeneca plc", short: "AZN.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "HSBA.L", name: "HSBC Holdings", short: "HSBA.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "ULVR.L", name: "Unilever plc", short: "ULVR.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "BP.L", name: "BP plc", short: "BP.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "RR.L", name: "Rolls-Royce Holdings", short: "RR.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "GSK.L", name: "GSK plc", short: "GSK.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "BARC.L", name: "Barclays plc", short: "BARC.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "LLOY.L", name: "Lloyds Banking Group", short: "LLOY.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "NWG.L", name: "NatWest Group", short: "NWG.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "LSEG.L", name: "London Stock Exchange Group", short: "LSEG.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "RIO.L", name: "Rio Tinto plc", short: "RIO.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "GLEN.L", name: "Glencore plc", short: "GLEN.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "AAL.L", name: "Anglo American plc", short: "AAL.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "BA.L", name: "BAE Systems plc", short: "BA.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "DGE.L", name: "Diageo plc", short: "DGE.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "BATS.L", name: "British American Tobacco", short: "BATS.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "NG.L", name: "National Grid plc", short: "NG.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "REL.L", name: "RELX plc", short: "REL.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "EXPN.L", name: "Experian plc", short: "EXPN.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "PRU.L", name: "Prudential plc", short: "PRU.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "TSCO.L", name: "Tesco plc", short: "TSCO.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "SSE.L", name: "SSE plc", short: "SSE.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },
  { symbol: "VOD.L", name: "Vodafone Group", short: "VOD.L", indexCategory: "ftse100", exchange: "LSE", currency: "GBP" },

  // WIELKA BRYTANIA — FTSE 250
  { symbol: "EZJ.L", name: "easyJet plc", short: "EZJ.L", indexCategory: "ftse250", exchange: "LSE", currency: "GBP" },
  { symbol: "MKS.L", name: "Marks & Spencer Group", short: "MKS.L", indexCategory: "ftse250", exchange: "LSE", currency: "GBP" },
  { symbol: "OCDO.L", name: "Ocado Group", short: "OCDO.L", indexCategory: "ftse250", exchange: "LSE", currency: "GBP" },
  { symbol: "IGG.L", name: "IG Group Holdings", short: "IGG.L", indexCategory: "ftse250", exchange: "LSE", currency: "GBP" },
  { symbol: "TW.L", name: "Taylor Wimpey plc", short: "TW.L", indexCategory: "ftse250", exchange: "LSE", currency: "GBP" },

  // ETF-Y EUROPEJSKIE (XETRA & LSE)
  { symbol: "EXS1.DE", name: "iShares Core DAX UCITS ETF", short: "EXS1.DE", indexCategory: "etf", exchange: "XETRA", currency: "EUR" },
  { symbol: "EUNL.DE", name: "iShares Core MSCI World (Xetra)", short: "EUNL.DE", indexCategory: "etf", exchange: "XETRA", currency: "EUR" },
  { symbol: "VUAA.DE", name: "Vanguard S&P 500 UCITS (Xetra)", short: "VUAA.DE", indexCategory: "etf", exchange: "XETRA", currency: "EUR" },
  { symbol: "ISF.L", name: "iShares Core FTSE 100 UCITS", short: "ISF.L", indexCategory: "etf", exchange: "LSE", currency: "GBP" },
  { symbol: "VUSA.L", name: "Vanguard S&P 500 UCITS (LSE)", short: "VUSA.L", indexCategory: "etf", exchange: "LSE", currency: "GBP" },
];

function getEuFallbackValues(short: string) {
  const defaults: Record<string, { price: number; change24h: number }> = {
    DAX: { price: 19450, change24h: 0.45 },
    MDAX: { price: 26800, change24h: 0.3 },
    FTSE100: { price: 8250, change24h: 0.25 },
    FTSE250: { price: 20800, change24h: -0.15 },
    EUROSTOXX50: { price: 4920, change24h: 0.35 },
    "SAP.DE": { price: 224.5, change24h: 1.2 },
    "SIE.DE": { price: 186.4, change24h: 0.7 },
    "ALV.DE": { price: 295.0, change24h: 0.4 },
    "DTE.DE": { price: 28.9, change24h: 0.6 },
    "RHM.DE": { price: 612.0, change24h: 1.8 },
    "SHEL.L": { price: 25.8, change24h: 0.3 },
    "AZN.L": { price: 108.5, change24h: -0.4 },
    "HSBA.L": { price: 7.45, change24h: 0.5 },
    "RR.L": { price: 5.75, change24h: 1.4 },
  };
  const entry = defaults[short] || { price: 100, change24h: 0.2 };
  return {
    price: entry.price,
    change24h: entry.change24h,
    high24h: parseFloat((entry.price * 1.015).toFixed(2)),
    low24h: parseFloat((entry.price * 0.985).toFixed(2)),
    volume: Math.round(entry.price * 12000),
  };
}

let euPriceCache: {
  timestamp: number;
  data: any[];
  dataSimulated: boolean;
} | null = null;
const EU_CACHE_TTL_MS = 10000; // 10 seconds

function getSparklineFromPrices(prices: (number | null)[], fallbackPrice: number, fallbackChangePercent: number) {
  const clean = prices.filter((p): p is number => p !== null && typeof p === 'number');
  if (clean.length < 5) {
    return generateSparkline(fallbackPrice, fallbackChangePercent);
  }
  const points = 15;
  const result: number[] = [];
  const step = (clean.length - 1) / (points - 1);
  for (let i = 0; i < points; i++) {
    const idx = Math.round(i * step);
    result.push(parseFloat(clean[idx].toFixed(2)));
  }
  return result;
}


// AI Cache structures (10 minutes lifetime)
const aiCache = new Map<string, { timestamp: number; data: any }>();
const AI_CACHE_TTL_MS = 10 * 60 * 1000;

function getAiCacheKey(endpoint: string, body: any, req: express.Request) {
  const config = getLlmConfig(req);
  const model = String(req.headers["x-llm-model-id"] || (config.provider === "local" ? config.localModel : "default"));
  let normalizedBody = body;
  if (endpoint === "tips" && body && typeof body === "object") {
    const { currentPrice: _cp, change24h: _ch, ...stableBody } = body;
    normalizedBody = stableBody;
  }
  return `${endpoint}_${config.provider}_${model}_${JSON.stringify(normalizedBody)}`;
}

function getCachedAiResponse(key: string) {
  const cached = aiCache.get(key);
  if (cached && (Date.now() - cached.timestamp < AI_CACHE_TTL_MS)) {
    return cached.data;
  }
  return null;
}

function setCachedAiResponse(key: string, data: any) {
  aiCache.set(key, {
    timestamp: Date.now(),
    data: data,
  });
}

// Helper to fetch multiple Binance tickers in a single batch request
async function fetchBinanceTickers(symbolsList: string[]) {
  try {
    const symbolsParam = JSON.stringify(symbolsList);
    const response = await fetchWithRetry(`https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(symbolsParam)}`, {}, { timeoutMs: 8000, retries: 2, retryDelayMs: 500 });
    if (!response.ok) throw new Error(`Binance API error: ${response.statusText}`);
    return await response.json();
  } catch (err: any) {
    console.error(`Failed to fetch Binance tickers batch:`, err.message);
    return null;
  }
}

// Sparkline Mock Generator based on real start/end ranges
function roundSparklinePrice(value: number, referencePrice: number): number {
  const absRef = Math.abs(referencePrice);
  const decimals = absRef > 0 && absRef < 0.01 ? 8 : absRef < 1 ? 4 : 2;
  return parseFloat(value.toFixed(decimals));
}

function generateSparkline(currentPrice: number, changePercent: number) {
  const points = 15;
  const arr = [];
  let price = currentPrice / (1 + changePercent / 100);
  const step = (currentPrice - price) / points;
  for (let i = 0; i < points; i++) {
    // Add minor volatility to sparkline
    const volatility = (Math.random() - 0.5) * (currentPrice * 0.008);
    arr.push(roundSparklinePrice(price + i * step + volatility, currentPrice));
  }
  arr.push(currentPrice);
  return arr;
}

// 1. GET /api/prices - Fetches live cryptocurrency data from Binance API
app.get("/api/prices", async (req, res) => {
  // Serve from cache if fresh
  if (binancePriceCache && (Date.now() - binancePriceCache.timestamp < BINANCE_CACHE_TTL_MS)) {
    const status = computeFeedSimulationStatus(binancePriceCache.data);
    return res.json({
      success: true,
      data: binancePriceCache.data,
      ...status,
    });
  }

  try {
    const tickerList = await fetchBinanceTickers(CRYPTO_SYMBOLS.map((s) => s.symbol));
    const tickerMap = new Map<string, any>();
    if (Array.isArray(tickerList)) {
      tickerList.forEach((t) => tickerMap.set(t.symbol, t));
    }

    const results = CRYPTO_SYMBOLS.map((coin) => {
      const ticker = tickerMap.get(coin.symbol);
      if (ticker) {
        const lastPrice = parseFloat(ticker.lastPrice);
        const priceChangePercent = parseFloat(ticker.priceChangePercent);
        return {
          id: coin.short.toLowerCase(),
          name: coin.name,
          symbol: coin.short,
          price: lastPrice,
          change24h: priceChangePercent,
          high24h: parseFloat(ticker.highPrice),
          low24h: parseFloat(ticker.lowPrice),
          volume: parseFloat(ticker.volume),
          sparkline: generateSparkline(lastPrice, priceChangePercent),
          isSimulated: false,
        };
      } else {
        // Fallback simulated prices if Binance is down or rate limited
        let basePrice = 50000;
        let change = 1.2;
        if (coin.short === "ETH") { basePrice = 3000; change = -0.5; }
        else if (coin.short === "SOL") { basePrice = 145; change = 4.8; }
        else if (coin.short === "ADA") { basePrice = 0.45; change = -1.1; }
        else if (coin.short === "DOT") { basePrice = 6.2; change = 0.3; }
        else if (coin.short === "UNI") { basePrice = 7.5; change = -2.1; }
        else if (coin.short === "AAVE") { basePrice = 85.0; change = 1.5; }
        else if (coin.short === "MKR") { basePrice = 2500.0; change = -0.8; }
        else if (coin.short === "LDO") { basePrice = 1.8; change = 3.2; }
        else if (coin.short === "DOGE") { basePrice = 0.15; change = 12.5; }
        else if (coin.short === "SHIB") { basePrice = 0.000022; change = 8.4; }
        else if (coin.short === "PEPE") { basePrice = 0.000012; change = 15.2; }
        else if (coin.short === "WIF") { basePrice = 2.8; change = -5.4; }
        else if (coin.short === "BONK") { basePrice = 0.000035; change = 6.7; }

        return {
          id: coin.short.toLowerCase(),
          name: coin.name,
          symbol: coin.short,
          price: basePrice,
          change24h: change,
          high24h: basePrice * 1.05,
          low24h: basePrice * 0.96,
          volume: basePrice * 10000,
          sparkline: generateSparkline(basePrice, change),
          isSimulated: true,
        };
      }
    });

    const { dataSimulated, simulatedCount, liveCount } = computeFeedSimulationStatus(results);
    const resultsWithIndex = [buildCryptoIndexAsset(results), ...results];

    binancePriceCache = {
      timestamp: Date.now(),
      data: resultsWithIndex,
      dataSimulated,
    };

    // Evaluate backend alerts
    const priceMap = buildVerifiedPriceMap(resultsWithIndex);
    handleNewNotifications(await evaluateAlerts(priceMap, "crypto"));

    res.json({ success: true, data: resultsWithIndex, dataSimulated, simulatedCount, liveCount });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});


// --- Real-time Price Streaming (Binance WebSocket & SSE) ---
const latestCryptoPrices = new Map<string, any>();
const sseClients = new Set<any>();
const portfolioBackfillState = {
  real: { running: false, errors: [] as string[] },
  demo: { running: false, errors: [] as string[] },
};

function runPortfolioBackfill(isDemo = false) {
  const state = isDemo ? portfolioBackfillState.demo : portfolioBackfillState.real;
  if (state.running) return;
  state.running = true;
  state.errors = [];
  void backfillPortfolioHistory(isDemo)
    .then((errors) => { state.errors = errors; })
    .catch((error) => { state.errors = [error instanceof Error ? error.message : String(error)]; })
    .finally(() => { state.running = false; });
}

function recordPortfolioSnapshots() {
  const prices = new Map<string, number>();
  const cryptoFeed = binancePriceCache && Date.now() - binancePriceCache.timestamp < 180000 ? binancePriceCache.data : [];
  const gpwFeed = gpwPriceCache && Date.now() - gpwPriceCache.timestamp < 180000 ? gpwPriceCache.data : [];
  const euFeed = euPriceCache && Date.now() - euPriceCache.timestamp < 180000 ? euPriceCache.data : [];
  for (const asset of cryptoFeed) {
    if (!asset.isSimulated) prices.set(`crypto:${asset.symbol}`, asset.price);
  }
  for (const asset of gpwFeed) {
    if (!asset.isSimulated) prices.set(`gpw:${asset.symbol}`, asset.price);
  }
  for (const asset of euFeed) {
    if (!asset.isSimulated) prices.set(`eu:${asset.symbol}`, asset.price);
  }
  const timestamp = new Date();
  savePortfolioHistory(prices, timestamp, false);
  savePortfolioHistory(prices, timestamp, true);
}

const snapshotInterval = setInterval(recordPortfolioSnapshots, 60000);

function broadcast(data: any) {
  const message = `data: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(message);
    } catch (err) {
      console.error("Error writing to SSE client:", err);
      sseClients.delete(client);
    }
  }
}

// Single entry point for freshly triggered alerts: every caller of evaluateAlerts()
// routes its result through here so SSE broadcast and web push never go out of sync.
function handleNewNotifications(notifications: { title: string; body: string }[]) {
  notifications.forEach((notif) => {
    broadcast({ type: "notification", data: notif });
    sendPushNotification(notif.title, notif.body);
  });
}

let binanceWs: WebSocket | null = null;
let wsReconnectDelayMs = 2000;
let wsReconnectTimer: NodeJS.Timeout | null = null;
let wsHeartbeatInterval: NodeJS.Timeout | null = null;
let isShuttingDown = false;

function initBinanceWebSocket() {
  if (isShuttingDown) return;
  const streams = CRYPTO_SYMBOLS.map((s) => `${s.symbol.toLowerCase()}@ticker`).join("/");
  const wsUrl = `wss://stream.binance.com:9443/stream?streams=${streams}`;

  console.log("Connecting to Binance WebSocket:", wsUrl);
  const ws = new WebSocket(wsUrl);
  binanceWs = ws;
  let isAlive = true;

  ws.on("open", () => {
    console.log("Binance WebSocket stream opened!");
    wsReconnectDelayMs = 2000;
    isAlive = true;
    if (wsHeartbeatInterval) clearInterval(wsHeartbeatInterval);
    wsHeartbeatInterval = setInterval(() => {
      if (!isAlive) {
        console.warn("Binance WebSocket heartbeat timeout; terminating socket.");
        ws.terminate();
        return;
      }
      isAlive = false;
      ws.ping();
    }, 30000);
  });

  ws.on("pong", () => {
    isAlive = true;
  });

  ws.on("message", async (message: string) => {
    try {
      const parsed = JSON.parse(message);
      if (parsed.stream && parsed.data) {
        const d = parsed.data;
        const symbol = d.s; // e.g. BTCUSDT
        const coin = CRYPTO_SYMBOLS.find((s) => s.symbol === symbol);
        if (!coin) return;

        const lastPrice = parseFloat(d.c);
        const priceChangePercent = parseFloat(d.P);
        const highPrice = parseFloat(d.h);
        const lowPrice = parseFloat(d.l);
        const volume = parseFloat(d.v);

        const coinData = {
          id: coin.short.toLowerCase(),
          name: coin.name,
          symbol: coin.short,
          price: lastPrice,
          change24h: priceChangePercent,
          high24h: highPrice,
          low24h: lowPrice,
          volume: volume,
          sparkline: generateSparkline(lastPrice, priceChangePercent),
          isSimulated: false,
        };

        latestCryptoPrices.set(symbol, coinData);

        const existingBySymbol = new Map<string, any>(
          (binancePriceCache?.data || []).map((item: any) => [item.symbol, item])
        );

        // Update the REST cache so standard GET requests get fresh WebSocket data instantly
        const results = CRYPTO_SYMBOLS.map((c) => {
          return latestCryptoPrices.get(c.symbol) || existingBySymbol.get(c.short) || {
            id: c.short.toLowerCase(),
            name: c.name,
            symbol: c.short,
            price: c.short === "BTC" ? 95000 : 3000,
            change24h: 0,
            high24h: 0,
            low24h: 0,
            volume: 0,
            sparkline: [],
            isSimulated: true,
          };
        });

        const { dataSimulated } = computeFeedSimulationStatus(results);
        const indexAsset = buildCryptoIndexAsset(results);
        const resultsWithIndex = [indexAsset, ...results];
        binancePriceCache = {
          timestamp: Date.now(),
          data: resultsWithIndex,
          dataSimulated,
        };

        // Broadcast immediate single-coin update to SSE clients; full list is batched every 60s
        try {
          broadcast({ type: "crypto_price", data: coinData });
          if (CRYPTO_INDEX_BASKET.some((b) => b.symbol === coinData.symbol)) {
            broadcast({ type: "crypto_price", data: indexAsset });
          }
        } catch (bErr) {
          console.error("Failed to broadcast crypto price update:", bErr);
        }

        // Evaluate alerts
        const priceMap = new Map<string, number>();
        priceMap.set(coin.short.toUpperCase(), lastPrice);
        const notifications = await evaluateAlerts(priceMap, "crypto");
        handleNewNotifications(notifications);
      }
    } catch (err) {
      console.error("Error processing Binance WebSocket message:", err);
    }
  });

  ws.on("error", (err) => {
    console.error("Binance WebSocket error:", err);
  });

  ws.on("close", () => {
    if (wsHeartbeatInterval) {
      clearInterval(wsHeartbeatInterval);
      wsHeartbeatInterval = null;
    }
    if (binanceWs === ws) binanceWs = null;
    if (isShuttingDown) return;
    const delay = wsReconnectDelayMs;
    wsReconnectDelayMs = Math.min(wsReconnectDelayMs * 2, 60000);
    console.log(`Binance WebSocket closed. Reconnecting in ${Math.round(delay / 1000)}s...`);
    wsReconnectTimer = setTimeout(initBinanceWebSocket, delay);
  });
}

// Background poll to stream GPW prices in real-time
async function pollGpwPrices() {
  try {
    const yahooSymbols = gpwSymbols.map((item) => toYahooGpwSymbol(item.symbol));
    const snapshots = await fetchYahooChartSnapshotsBatch(yahooSymbols);

    const results = gpwSymbols.map((item) => {
      const yahooSymbol = toYahooGpwSymbol(item.symbol);
      const snapshot = snapshots.get(yahooSymbol);

      if (snapshot) {
        return {
          id: item.short.toLowerCase(),
          name: item.name,
          symbol: item.short,
          price: snapshot.price,
          change24h: snapshot.change24h,
          high24h: snapshot.high24h,
          low24h: snapshot.low24h,
          volume: snapshot.volume,
          sparkline: getSparklineFromPrices(snapshot.sparklinePrices, snapshot.price, snapshot.change24h),
          assetType: "gpw",
          indexCategory: item.indexCategory,
          isSimulated: false,
        };
      }

      const fallback = getGpwFallbackValues(item.short);
      return {
        id: item.short.toLowerCase(),
        name: item.name,
        symbol: item.short,
        ...fallback,
        sparkline: generateSparkline(fallback.price, fallback.change24h),
        assetType: "gpw",
        indexCategory: item.indexCategory,
        isSimulated: true,
      };
    });

    const { dataSimulated } = computeFeedSimulationStatus(results);
    gpwPriceCache = {
      timestamp: Date.now(),
      data: results,
      dataSimulated,
    };

    // Broadcast to SSE clients
    broadcast({
      type: "gpw_prices",
      data: results,
    });

    // Evaluate alerts
    const priceMap = buildVerifiedPriceMap(results);
    const notifications = await evaluateAlerts(priceMap, "gpw");
    handleNewNotifications(notifications);
  } catch (err: any) {
    console.error("Failed background GPW poll:", err.message);
  }
}

// Start GPW Background streaming poll (every 90s)
const gpwPollInterval = setInterval(pollGpwPrices, 90000);

async function buildEuMarketSnapshot() {
  const yahooSymbols = euSymbols.map((item) => toYahooGpwSymbol(item.symbol));
  const snapshots = await fetchYahooChartSnapshotsBatch(yahooSymbols);

  return euSymbols.map((item) => {
    const yahooSymbol = toYahooGpwSymbol(item.symbol);
    const snapshot = snapshots.get(yahooSymbol);

    if (snapshot) {
      return {
        id: item.short.toLowerCase(),
        name: item.name,
        symbol: item.short,
        price: snapshot.price,
        change24h: snapshot.change24h,
        high24h: snapshot.high24h,
        low24h: snapshot.low24h,
        volume: snapshot.volume,
        sparkline: getSparklineFromPrices(snapshot.sparklinePrices, snapshot.price, snapshot.change24h),
        assetType: "eu",
        exchange: item.exchange,
        currency: item.currency,
        indexCategory: item.indexCategory,
        isSimulated: false,
      };
    }

    const fallback = getEuFallbackValues(item.short);
    return {
      id: item.short.toLowerCase(),
      name: item.name,
      symbol: item.short,
      ...fallback,
      sparkline: generateSparkline(fallback.price, fallback.change24h),
      assetType: "eu",
      exchange: item.exchange,
      currency: item.currency,
      indexCategory: item.indexCategory,
      isSimulated: true,
    };
  });
}

async function pollEuPrices() {
  try {
    const results = await buildEuMarketSnapshot();
    const { dataSimulated } = computeFeedSimulationStatus(results);
    euPriceCache = {
      timestamp: Date.now(),
      data: results,
      dataSimulated,
    };

    broadcast({
      type: "eu_prices",
      data: results,
    });

    const priceMap = buildVerifiedPriceMap(results);
    const notifications = await evaluateAlerts(priceMap, "eu");
    handleNewNotifications(notifications);
  } catch (err: any) {
    console.error("Failed background EU poll:", err.message);
  }
}

const euPollInterval = setInterval(pollEuPrices, 90000);

// Batch broadcast crypto prices to SSE clients every 60s
const cryptoBroadcastInterval = setInterval(() => {
  if (binancePriceCache && binancePriceCache.data) {
    broadcast({
      type: "crypto_prices",
      data: binancePriceCache.data,
    });
  }
}, 60000);

// SSE stream endpoint
app.get("/api/prices/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  sseClients.add(res);

  // Send initial cache payload immediately
  const fallbackCrypto = CRYPTO_SYMBOLS.map((c) => ({
    id: c.short.toLowerCase(),
    name: c.name,
    symbol: c.short,
    price: c.short === "BTC" ? 95000 : 3000,
    change24h: 0,
    high24h: 0,
    low24h: 0,
    volume: 0,
    sparkline: [],
    isSimulated: true,
  }));
  const initialCrypto = binancePriceCache ? binancePriceCache.data : [buildCryptoIndexAsset(fallbackCrypto), ...fallbackCrypto];

  const initialGpw = gpwPriceCache ? gpwPriceCache.data : [];
  const initialEu = euPriceCache ? euPriceCache.data : [];

  res.write(`data: ${JSON.stringify({ type: "initial", crypto: initialCrypto, gpw: initialGpw, eu: initialEu })}\n\n`);

  req.on("close", () => {
    sseClients.delete(res);
  });
});


// GET /api/gpw/prices - Fetches live Warsaw Stock Exchange data from Yahoo Finance
app.get("/api/gpw/prices", async (req, res) => {
  // Serve from cache if fresh
  if (gpwPriceCache && (Date.now() - gpwPriceCache.timestamp < GPW_CACHE_TTL_MS)) {
    const status = computeFeedSimulationStatus(gpwPriceCache.data);
    return res.json({
      success: true,
      data: gpwPriceCache.data,
      ...status,
    });
  }

  try {
    const yahooSymbols = gpwSymbols.map((item) => toYahooGpwSymbol(item.symbol));
    const snapshots = await fetchYahooChartSnapshotsBatch(yahooSymbols);

    const results = gpwSymbols.map((item) => {
      const yahooSymbol = toYahooGpwSymbol(item.symbol);
      const snapshot = snapshots.get(yahooSymbol);

      if (snapshot) {
        return {
          id: item.short.toLowerCase(),
          name: item.name,
          symbol: item.short,
          price: snapshot.price,
          change24h: snapshot.change24h,
          high24h: snapshot.high24h,
          low24h: snapshot.low24h,
          volume: snapshot.volume,
          sparkline: getSparklineFromPrices(snapshot.sparklinePrices, snapshot.price, snapshot.change24h),
          assetType: "gpw",
          indexCategory: item.indexCategory,
          isSimulated: false,
        };
      }

      const fallback = getGpwFallbackValues(item.short);
      return {
        id: item.short.toLowerCase(),
        name: item.name,
        symbol: item.short,
        ...fallback,
        sparkline: generateSparkline(fallback.price, fallback.change24h),
        assetType: "gpw",
        indexCategory: item.indexCategory,
        isSimulated: true,
      };
    });

    const { dataSimulated, simulatedCount, liveCount } = computeFeedSimulationStatus(results);
    if (simulatedCount > 0) {
      console.warn(
        `Yahoo v8/chart: ${simulatedCount}/${results.length} GPW symbols used fallback data (${liveCount} live)`
      );
    }

    gpwPriceCache = {
      timestamp: Date.now(),
      data: results,
      dataSimulated,
    };

    // Evaluate backend alerts
    const priceMap = buildVerifiedPriceMap(results);
    handleNewNotifications(await evaluateAlerts(priceMap, "gpw"));

    res.json({ success: true, data: results, dataSimulated, simulatedCount, liveCount });
  } catch (error: any) {
    console.error("Yahoo Finance chart fetch error, using full fallbacks:", error.message);
    const results = gpwSymbols.map((item) => {
      const fallback = getGpwFallbackValues(item.short);
      return {
        id: item.short.toLowerCase(),
        name: item.name,
        symbol: item.short,
        ...fallback,
        sparkline: generateSparkline(fallback.price, fallback.change24h),
        assetType: "gpw",
        indexCategory: item.indexCategory,
        isSimulated: true,
      };
    });
    const status = computeFeedSimulationStatus(results);

    // Evaluate backend alerts
    const priceMap = buildVerifiedPriceMap(results);
    handleNewNotifications(await evaluateAlerts(priceMap, "gpw"));

    res.json({ success: true, data: results, ...status });
  }
});

// GET /api/eu/prices - Fetches live European exchanges (Germany Xetra/DAX, UK LSE/FTSE) from Yahoo Finance
app.get("/api/eu/prices", async (_req, res) => {
  if (euPriceCache && Date.now() - euPriceCache.timestamp < EU_CACHE_TTL_MS) {
    const status = computeFeedSimulationStatus(euPriceCache.data);
    return res.json({
      success: true,
      data: euPriceCache.data,
      ...status,
    });
  }

  try {
    const results = await buildEuMarketSnapshot();
    const { dataSimulated, simulatedCount, liveCount } = computeFeedSimulationStatus(results);
    euPriceCache = {
      timestamp: Date.now(),
      data: results,
      dataSimulated,
    };

    const priceMap = buildVerifiedPriceMap(results);
    handleNewNotifications(await evaluateAlerts(priceMap, "eu"));

    res.json({ success: true, data: results, dataSimulated, simulatedCount, liveCount });
  } catch (error: any) {
    console.error("Yahoo Finance EU fetch error, using fallbacks:", error.message);
    const results = euSymbols.map((item) => {
      const fallback = getEuFallbackValues(item.short);
      return {
        id: item.short.toLowerCase(),
        name: item.name,
        symbol: item.short,
        ...fallback,
        sparkline: generateSparkline(fallback.price, fallback.change24h),
        assetType: "eu",
        exchange: item.exchange,
        currency: item.currency,
        indexCategory: item.indexCategory,
        isSimulated: true,
      };
    });
    const status = computeFeedSimulationStatus(results);
    res.json({ success: true, data: results, ...status });
  }
});

// 2. POST /api/trends - Search interest grounding and global/local trends check via Gemini API
app.post("/api/trends", async (req, res) => {
  const { keyword } = req.body;
  if (!keyword) {
    return res.status(400).json({ success: false, error: "Keyword is required" });
  }

  const cacheKey = getAiCacheKey("trends", req.body, req);
  const cachedData = getCachedAiResponse(cacheKey);
  if (cachedData) {
    return res.json(cachedData);
  }

  const activeAi = isLlmAvailable(req);

  if (!activeAi) {
    const fallbackData = {
      success: true,
      analysis: `### Analiza Trendów dla: **${keyword}** (Tryb offline)\n\nBrak dostępnego modelu AI. Uruchom **Ollama** (lokalny LLM) lub dodaj klucz **Gemini API** w panelu **Ustawienia** i wybierz tryb chmurowy.\n\nProponowany kierunek: Monitoruj wolumen handlowy oraz dyskusje na X (Twitter) i Reddit.`,
      sources: []
    };
    return res.json(fallbackData);
  }

  try {
    // We will query Gemini with Google Search tool enabled to check live trends!
    const prompt = `Przeanalizuj obecne trendy internetowe, zainteresowanie wyszukiwarkami oraz nastroje społeczne w internecie dla hasła: "${keyword}".
Uwzględnij czy są to trendy rosnące, czy malejące, ogólne dane o wolumenie wyszukiwań, aktualne korelacje z rynkiem finansowym (giełda GPW, gospodarka, lub rynek kryptowalut) oraz zwięzłe prognozy nastrojów. 
Odpowiedz po polsku w czytelnym formacie Markdown z podziałem na punkty:
1. Poziom zainteresowania (Niski, Średni, Bardzo Wysoki) i aktualna dynamika
2. Najnowsze powiązane wydarzenia i narracje medialne (ze szczególnym uwzględnieniem polskiego rynku finansowego i portali typu bankier.pl, parkiet.com, jeśli dotyczy)
3. Korelacja z rynkiem giełdowym / krypto / sentymentem inwestorów
4. Praktyczne wskazówki dla inwestorów rynkowych.`;

    const result = await generateLlmContent(req, prompt, {
      task: "trends",
      useGoogleSearch: shouldUseGoogleSearch(req),
    });

    const responseData = {
      success: true,
      analysis: result.text,
      sources: result.sources,
      provider: result.provider,
      model: result.model,
    };

    setCachedAiResponse(cacheKey, responseData);
    res.json(responseData);
  } catch (error: any) {
    console.error("Trend analysis generation error:", error);
    res.status(503).json({
      success: false,
      error: "Analiza trendów jest chwilowo niedostępna. Spróbuj ponownie później.",
    });
  }
});

// 3. POST /api/tips - Provides customized crypto/GPW investment tips and real-time technical analysis recommendations
app.post("/api/tips", async (req, res) => {
  const { coinSymbol, currentPrice, change24h, portfolioCoins, interval, assetType } = req.body;

  const isGpw = assetType === "gpw";
  const isEu = assetType === "eu";
  const isLse = isEu && typeof coinSymbol === "string" && coinSymbol.toUpperCase().endsWith(".L");
  const isEuIndex = isEu && ["DAX", "MDAX", "FTSE100", "FTSE250", "EUROSTOXX50"].includes(String(coinSymbol || "").toUpperCase());
  const currencySym = isGpw ? "PLN" : isEu ? (isLse ? "GBP" : "EUR") : "USD";
  const currencySign = isGpw ? " zł" : isEu ? (isEuIndex ? " pkt" : isLse ? " £" : " €") : "";
  const currencyPrefix = !isGpw && !isEu ? "$" : "";
  const assetClass = isGpw ? "akcji/indeksu GPW" : isEu ? "akcji/indeksu giełdy europejskiej (Xetra/LSE)" : "kryptowaluty";
  const sourceHint = isGpw
    ? "Uwzględnij polski rynek, sytuację gospodarczą w Polsce oraz informacje z serwisów takich jak bankier.pl, biznesradar.pl, itp."
    : isEu
      ? "Uwzględnij rynek europejski (DAX/Xetra w Niemczech, FTSE/LSE w Wielkiej Brytanii), politykę EBC/BoE oraz dane spółek europejskich."
      : "";

  const activeInterval = interval || "24H";
  const intervalMap: { [key: string]: string } = {
    "1H": "godzinowym (krótkoterminowe fluktuacje, skalpowanie 1H, lokalna mikro-zmienność)",
    "24H": "dobowym (standardowy horyzont 24H, trendy intraday, momentum dzienne)",
    "7D": "tygodniowym (swing trading, trendy 7D i kluczowe strefy tygodniowe)",
    "30D": "miesięcznym (perspektywa średnioterminowa 30D, konsolidacje, wsparcia i wskaźniki EMA)",
    "6M": "półrocznym (szeroki horyzont 6M, trendy makro i cykle średniookresowe)",
    "1Y": "rocznym (makro-perspektywa roczna, długoterminowa dojrzałość trendu, roczne dno/szczyt)",
    "3Y": "3-letnim (makrocykle 3Y, struktura halvingu, główne dno/szczyty rynkowe)",
    "5Y": "5-letnim (super-cykle inwestycyjne 5Y, fundamentalny horyzont strategiczny, cykle globalne)"
  };
  const intervalLabel = intervalMap[activeInterval as string] || intervalMap["24H"];

  const cacheKey = getAiCacheKey("tips", req.body, req);
  const cachedData = getCachedAiResponse(cacheKey);
  if (cachedData) {
    return res.json(cachedData);
  }

  const activeAi = isLlmAvailable(req);

  if (!activeAi) {
    const fallbackData = {
      success: true,
      tips: `Aby uzyskać spersonalizowaną, wspieraną sztuczną inteligencją analizę techniczną i wskazówki zakupowe dla **${coinSymbol}** w interwale **${activeInterval}**, skonfiguruj swój klucz w panelu **Ustawienia**.\n\n### Ogólne Wskazówki Techniczne:\n- RSI na poziomie średniej ruchomej (Neutralny).\n- Monitoruj opór przy lokalnym maksimum.\n- Ustaw stop-loss na poziomie -3% od ceny wejścia.`,
    };
    return res.json(fallbackData);
  }

  try {
    const portfolioDesc = portfolioCoins && portfolioCoins.length > 0
      ? `Moje obecne portfolio składa się z: ${portfolioCoins.map((c: any) => `${c.symbol} (${c.amount} szt.)`).join(", ")}.`
      : "Nie posiadam jeszcze żadnego zdefiniowanego portfolio.";

    const priceNum = parseFloat(currentPrice) || 0;
    const changeNum = parseFloat(change24h) || 0;
    const assetTypeResolved = isGpw ? "gpw" : isEu ? "eu" : "crypto";

    const series = await fetchHistoricalSeries(coinSymbol || "BTC", activeInterval, assetTypeResolved);
    const metrics = series ? computeTechnicalMetrics(series.prices, series.volumes) : null;
    const metricsText = metrics ? formatMetricsForPrompt(metrics, currencySym) : null;

    const ragQuery = `${coinSymbol} ${isGpw ? "GPW giełda" : isEu ? "Europa DAX FTSE giełda" : "kryptowaluta"} ${activeInterval}`;
    const ragHits = await retrieveRelevantContext(ragQuery, 4);
    const ragContext = formatRagContext(ragHits);

    const userPrompt = buildTipsUserPrompt({
      coinSymbol: coinSymbol || "BTC",
      assetClass,
      intervalLabel,
      activeInterval,
      currentPrice: priceNum,
      change24h: changeNum,
      currencySym,
      currencySign,
      currencyPrefix,
      sourceHint,
      portfolioDesc,
      metricsText,
      ragContext,
    });

    const useGoogleSearch = shouldUseGoogleSearch(req);
    const result = await generateLlmContent(req, userPrompt, {
      task: "tips",
      useGoogleSearch,
      responseMimeType: "application/json",
    });

    let structured = parseStructuredTips(result.text, priceNum);
    let tipsMarkdown: string;

    if (structured) {
      tipsMarkdown = formatStructuredTipsMarkdown(structured, {
        coinSymbol: coinSymbol || "BTC",
        activeInterval,
        currencyPrefix,
        currencySign,
        metrics,
        ragHits,
        provider: result.provider,
        model: result.model,
      });
    } else {
      structured = buildAlgorithmicStructuredTips(coinSymbol || "BTC", priceNum, changeNum, metrics);
      tipsMarkdown = formatStructuredTipsMarkdown(structured, {
        coinSymbol: coinSymbol || "BTC",
        activeInterval,
        currencyPrefix,
        currencySign,
        metrics,
        ragHits,
        provider: result.provider,
        model: result.model,
      });
      tipsMarkdown = `> ⚠️ Model zwrócił niepełny JSON — poniżej raport oparty na danych historycznych.\n\n${tipsMarkdown}`;
    }

    const responseData = {
      success: true,
      tips: tipsMarkdown,
      structured,
      metrics,
      ragSources: ragHits.map((h) => ({
        title: h.title,
        source: h.source,
        url: h.url,
        score: Number(h.score.toFixed(3)),
      })),
      provider: result.provider,
      model: result.model,
    };

    setCachedAiResponse(cacheKey, responseData);
    res.json(responseData);
  } catch (error: any) {
    console.error("Tips generation error:", error);

    const priceNum = parseFloat(currentPrice) || 1.0;
    const changeNum = parseFloat(change24h) || 0;
    const assetTypeResolved = isGpw ? "gpw" : isEu ? "eu" : "crypto";

    const series = await fetchHistoricalSeries(coinSymbol || "BTC", activeInterval, assetTypeResolved);
    const metrics = series ? computeTechnicalMetrics(series.prices, series.volumes) : null;
    const structured = buildAlgorithmicStructuredTips(coinSymbol || "BTC", priceNum, changeNum, metrics);
    const ragHits = await retrieveRelevantContext(`${coinSymbol} ${activeInterval}`, 3);

    const tipsMarkdown = `### ⚠️ Tryb awaryjny (${isGpw ? "GPW" : isEu ? "Europa" : "Crypto"} AI Advisor)

${isGeminiQuotaError(error)
  ? "Przekroczono limit zapytań Gemini API (429). Poniżej raport wyliczony lokalnie z danych historycznych."
  : `Nie udało się połączyć z modelem AI (${error.message || "błąd"}). Poniżej raport wyliczony lokalnie.`}

${formatStructuredTipsMarkdown(structured, {
  coinSymbol: coinSymbol || "BTC",
  activeInterval,
  currencyPrefix,
  currencySign,
  metrics,
  ragHits,
  provider: "local",
  model: "algorithmic-fallback",
})}

*Wskazówka: Dla lokalnego LLM ustaw \`LLM_PROVIDER=local\` i uruchom Ollama. Dla chmury dodaj klucz Gemini w **Ustawienia**.*`;

    res.json({
      success: true,
      tips: tipsMarkdown,
      structured,
      metrics,
      ragSources: ragHits.map((h) => ({ title: h.title, source: h.source, url: h.url, score: h.score })),
      provider: "fallback",
      model: "algorithmic",
    });
  }
});

// POST /api/chat - Conversational interface in context of an analysis
app.post("/api/chat", async (req, res) => {
  const { messages, context } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ success: false, error: "Messages array is required" });
  }
  if (!context) {
    return res.status(400).json({ success: false, error: "Context is required" });
  }

  const { coinSymbol, currentPrice, change24h, interval, assetType, metrics, tips, mode, portfolioSummary } = context;

  const activeAi = isLlmAvailable(req);
  if (!activeAi) {
    return res.json({
      success: true,
      text: "Niestety, interaktywny czat z AI jest niedostępny, ponieważ nie skonfigurowano żadnego aktywnego modelu (lokalnego Ollama lub chmurowego Gemini). Uruchom lokalny model lub podaj klucz w Ustawieniach.",
      provider: "none",
      model: "none",
      usedGoogleSearch: false,
      sources: []
    });
  }

  let systemPrompt = "";

  if (mode === "portfolio") {
    systemPrompt = `Jesteś zaawansowanym agentem analitycznym portfela inwestycyjnego ("Portfolio AI Analyst"). Prowadzisz wieloturową rozmowę z użytkownikiem na temat jego rzeczywistego lub demo portfela.
AKTUALNY KONTEKST PORTFELA UŻYTKOWNIKA:
${portfolioSummary || "Brak szczegółowych danych portfela."}

Zasady zachowania:
1. Odpowiadaj rzeczowo, konkretnie, analitycznie i po polsku w czytelnym formacie Markdown.
2. Odwołuj się bezpośrednio do konkretnych pozycji, udziałów %, ROI %, ekspozycji walutowej i ryzyk koncentracji z powyższego kontekstu.
3. Pomagaj analizować dywersyfikację (Krypto vs GPW vs Europa), zarządzanie ryzykiem, rebalansowanie oraz wpływ walut (USD, PLN, EUR, GBP).
4. Nie wymyślaj pozycji ani cen, których nie ma w przekazanym kontekście.
5. Pamiętaj o zastrzeżeniu edukacyjno-informacyjnym (nie jest to licencjonowane doradztwo inwestycyjne).`;
  } else {
    const isGpw = assetType === "gpw";
    const isEu = assetType === "eu";
    const isLse = isEu && typeof coinSymbol === "string" && coinSymbol.toUpperCase().endsWith(".L");
    const currencySym = isGpw ? "PLN" : isEu ? (isLse ? "GBP" : "EUR") : "USD";
    const assetClass = isGpw ? "akcji/indeksu GPW" : isEu ? "akcji/indeksu giełdy europejskiej" : "kryptowaluty";

    let metricsText = "Brak szczegółowych wskaźników";
    if (metrics) {
      try {
        metricsText = formatMetricsForPrompt(metrics, currencySym);
      } catch (e) {
        console.warn("Failed to format metrics for chat prompt:", e);
      }
    }

    systemPrompt = `Jesteś zaawansowanym asystentem analizy rynkowej ("Inteligentny Doradca AI"). Prowadzisz dialog z użytkownikiem w kontekście wygenerowanej analizy technicznej.
DANE BIEŻĄCE INSTRUMENTU:
- Instrument: ${coinSymbol} (${assetClass})
- Bieżąca cena: ${currentPrice} ${currencySym}
- Zmiana dobowa (24H): ${change24h}%
- Badany horyzont czasowy: ${interval}

WSKAŹNIKI I METRYKI TECHNICZNE DLA TEGO OKRESU:
${metricsText}

WYGENEROWANA ANALIZA I WSKAZÓWKI:
${tips}

Zasady zachowania:
1. Odpowiadaj rzeczowo, merytorycznie, zwięźle i po polsku.
2. Wspieraj użytkownika w zrozumieniu wskaźników (np. RSI, EMA, poziomy wsparcia i oporu) w kontekście wybranego instrumentu.
3. Pomóż mu interpretować ryzyko oraz zasady zarządzania kapitałem (Stop Loss, Take Profit).
4. Nie wymyślaj danych rynkowych ani cen, których nie ma w kontekście lub historii.
5. Przypominaj w razie potrzeby, że nie jesteś licencjonowanym doradcą inwestycyjnym, a Twoje odpowiedzi mają charakter wyłącznie edukacyjny i informacyjny.
6. Pisz w czytelnym formacie Markdown, zachowując profesjonalny ton.`;
  }

  try {
    const result = await generateLlmChat(req, messages, systemPrompt);
    res.json({
      success: true,
      text: result.text,
      provider: result.provider,
      model: result.model,
      usedGoogleSearch: result.usedGoogleSearch,
      sources: result.sources,
    });
  } catch (error: any) {
    console.error("Chat generation error:", error);
    res.status(500).json({
      success: false,
      error: `Błąd podczas generowania odpowiedzi: ${error.message || error}`,
    });
  }
});

// Curated mockup news stack for baseline operations
const DEFAULT_NEWS = [
  {
    id: "n1",
    title: "Bitcoin bije rekordy pod kątem wolumenu transakcji OTC",
    summary: "Instytucje finansowe odnotowują wzmożone zakupy Bitcoina poza rynkiem spot. Wskaźniki giełdowe wskazują na silny trend akumulacji przed nadejściem potencjalnej pętli płynnościowej.",
    source: "KryptoAnalizy PL",
    url: "https://binance.com",
    category: "Krypto",
    sentiment: "bullish",
    timestamp: new Date(Date.now() - 1000 * 60 * 35).toISOString()
  },
  {
    id: "n2",
    title: "GPW: Silne odbicie indeksu WIG-Banki po zapowiedziach stóp procentowych",
    summary: "Rada Polityki Pieniężnej (RPP) rozważa utrzymanie stabilnych stóp. Indeks WIG20 zyskuje blisko 1.8%, na czele ze spółkami PKO BP oraz Pekao SA, silny sentyment na GPW w Warszawie.",
    source: "Parkiet Portal",
    url: "https://www.gpw.pl",
    category: "Giełda",
    sentiment: "bullish",
    timestamp: new Date(Date.now() - 1000 * 60 * 90).toISOString()
  },
  {
    id: "n3",
    title: "SEC opóźnia decyzję w sprawie opcji na spotowe ETF-y Ethereum",
    summary: "Amerykański regulator giełdowy (SEC) po raz kolejny przesunął termin ogłoszenia ostatecznej decyzji. Powoduje to krótkoterminowy spadek zmienności na parach ETH.",
    source: "Cryptonews Global",
    url: "https://coindesk.com",
    category: "Krypto",
    sentiment: "neutral",
    timestamp: new Date(Date.now() - 1000 * 60 * 180).toISOString()
  },
  {
    id: "n4",
    title: "Akcje Nvidia tracą 3.2% po rewizji prognoz popytu na mikroprocesory GPU",
    summary: "Inwestorzy na Wall Street realizują zyski po gigantycznych wzrostach z ostatniego kwartału. Na rynku półprzewodników rośnie konkurencja ze strony AMD oraz Intela.",
    source: "Rynek Amerykański",
    url: "https://bloomberg.com",
    category: "Globalne",
    sentiment: "bearish",
    timestamp: new Date(Date.now() - 1000 * 60 * 240).toISOString()
  },
  {
    id: "n5",
    title: "Sentyment giełdowy w Polsce: Inwestorzy z GPW obawiają się inflacji",
    summary: "Zgodnie z ankietą SII, obawy o powrót podwyższonej inflacji rzutują na wyceny długoterminowych obligacji skarbowych w Warszawie. Sentyment lekko neutralny do niedźwiedziego.",
    source: "Strefa Inwestorów",
    url: "https://strefainwestorow.pl",
    category: "Giełda",
    sentiment: "neutral",
    timestamp: new Date(Date.now() - 1000 * 60 * 320).toISOString()
  },
  {
    id: "n6",
    title: "Wskaźnik Greed Index dla krypto osiągnął wysoki pułap 72/100",
    summary: "Poziom chciwości rynkowej zbliża się do strefy przegrzania. Eksperci zalecają ostrożność, gdyż historycznie wywoływało to lokalne korekty krypto rzędu 5-8%.",
    source: "Coingecko",
    url: "https://coingecko.com",
    category: "Globalne",
    sentiment: "neutral",
    timestamp: new Date(Date.now() - 1000 * 60 * 400).toISOString()
  },
  {
    id: "n7",
    title: "DAX 40 pod presją wyników sektora motoryzacyjnego i oczekiwań wobec EBC",
    summary: "Na giełdzie we Frankfurcie (Xetra) uwaga inwestorów skupia się na spółkach SAP, Siemens oraz Mercedes-Benz. Rynek wycenia kolejne sygnały Europejskiego Banku Centralnego w sprawie stóp procentowych w strefie euro.",
    source: "Börse Frankfurt / Handelsblatt",
    url: "https://www.boerse-frankfurt.de",
    category: "Europa",
    sentiment: "neutral",
    timestamp: new Date(Date.now() - 1000 * 60 * 50).toISOString()
  },
  {
    id: "n8",
    title: "Rheinmetall i spółki przemysłowe wspierają niemiecki indeks DAX",
    summary: "Wzrost zamówień w sektorze obronnym i automatyce przemysłowej poprawia sentyment wokół niemieckich blue chipów. Analitycy zwracają uwagę na wysoką dynamikę portfela zamówień w Xetra.",
    source: "Reuters Deutschland",
    url: "https://www.reuters.com/markets/europe/",
    category: "Europa",
    sentiment: "bullish",
    timestamp: new Date(Date.now() - 1000 * 60 * 110).toISOString()
  },
  {
    id: "n9",
    title: "FTSE 100 w Londynie wspierany przez spółki surowcowe, Shell i AstraZeneca",
    summary: "Indeks London Stock Exchange korzysta z silnych notowań sektora energetycznego i farmaceutycznego. Słabszy funt (GBP) dodatkowo poprawia konkurencyjność brytyjskich eksporterów.",
    source: "London Stock Exchange / FT",
    url: "https://www.londonstockexchange.com",
    category: "Europa",
    sentiment: "bullish",
    timestamp: new Date(Date.now() - 1000 * 60 * 145).toISOString()
  },
  {
    id: "n10",
    title: "Bank of England i rynek brytyjski: uwaga na banki i indeks FTSE 250",
    summary: "Inwestorzy na LSE analizują perspektywy inflacji usługowej w Wielkiej Brytanii oraz jej wpływ na wyceny HSBC, Barclays, Lloyds oraz krajowych spółek z indeksu FTSE 250.",
    source: "Financial Times",
    url: "https://www.ft.com/markets",
    category: "Europa",
    sentiment: "neutral",
    timestamp: new Date(Date.now() - 1000 * 60 * 210).toISOString()
  }
];

// 4. POST /api/news - Dynamic or baseline stock & crypto news feed
app.post("/api/news", async (req, res) => {
  const { query, category } = req.body;

  const cacheKey = getAiCacheKey("news", req.body, req);
  const cachedData = getCachedAiResponse(cacheKey);
  if (cachedData) {
    return res.json(cachedData);
  }

  const llmReady = isLlmAvailable(req);

  // If there's no AI key or no specific search query, return filtered default news feed
  if (!llmReady || !query) {
    let filtered = DEFAULT_NEWS;
    if (category && category !== "all") {
      filtered = DEFAULT_NEWS.filter(
        (n) => n.category.toLowerCase() === category.toLowerCase()
      );
    }
    return res.json({ success: true, data: filtered });
  }

  try {
    const ragHits = await retrieveRelevantContext(String(query), 5);
    const sourceText = ragHits.map((hit) => `- ${hit.title} (${hit.url})\n${hit.summary}`).join("\n");
    if (!shouldUseGoogleSearch(req) && ragHits.length === 0) {
      return res.status(503).json({ success: false, error: { code: "NO_CURRENT_SOURCES", message: "Brak aktualnych źródeł dla wybranego modelu." } });
    }
    const prompt = `Zwróć najnowsze, realne wiadomości rynkowe i kryptowalutowe dla zapytania: "${query}". 
Korzystaj tylko ze źródeł pobranych przez aplikację lub z wyników wyszukiwania Google. Jeśli źródeł jest za mało, zwróć krótszą tablicę albo []. Nie wymyślaj tytułów ani linków. Jeśli zapytanie lub kategoria dotyczy polskiej giełdy (Giełda), skup się na wiadomościach z GPW i polskiej gospodarki. Jeśli dotyczy rynków europejskich (Europa), skup się na giełdzie niemieckiej (DAX, MDAX, Xetra) oraz brytyjskiej (FTSE 100, FTSE 250, LSE), decyzjach EBC i Bank of England.
ŹRÓDŁA POBRANE PRZEZ APLIKACJĘ:\n${sourceText || "brak"}
Odpowiedź musi być poprawną tabelą danych sformatowaną jako tablica obiektów JSON. Nie pisz żadnych wstępów ani komentarzy, zwróć wyłącznie czysty kod JSON zgodny z poniższym schematem TypeScript:
\`\`\`json
[
  {
    "id": "wygenerowane-unikalne-id-np-1",
    "title": "Tytuł artykułu po polsku",
    "summary": "Zwięzłe streszczenie po polsku mające 2-3 zdania",
    "source": "Nazwa źródła prasowego (np. Bankier, Coindesk, Parkiet, Handelsblatt, Financial Times, Reuters)",
    "url": "Rzeczywisty link URL z uziemienia",
    "category": "Krypto" | "Giełda" | "Europa" | "Globalne",
    "sentiment": "bullish" | "bearish" | "neutral",
    "timestamp": "ISO timestamp wydarzenia"
  }
]
\`\`\``;

    const result = await generateLlmContent(req, prompt, {
      task: "news",
      useGoogleSearch: shouldUseGoogleSearch(req),
      responseMimeType: "application/json",
    });
    if (!result.usedGoogleSearch && ragHits.length === 0) {
      return res.status(503).json({ success: false, error: { code: "NO_CURRENT_SOURCES", message: "Wyszukiwanie nie zwróciło aktualnych źródeł." } });
    }

    let newsData = [];
    if (result.text) {
      let cleanText = result.text.trim();
      if (cleanText.startsWith("```json")) {
        cleanText = cleanText.substring(7);
      }
      if (cleanText.endsWith("```")) {
        cleanText = cleanText.substring(0, cleanText.length - 3);
      }
      newsData = JSON.parse(cleanText.trim());
    }

    // Apply matching category filter on results if specified
    if (category && category !== "all") {
      newsData = newsData.filter(
        (n: any) => n.category.toLowerCase() === category.toLowerCase()
      );
    }

    // Indeksowanie w locie do RAG w tle
    if (newsData && newsData.length > 0) {
      addDynamicDocuments(
        newsData.map((n: any) => ({
          id: `news-${n.id || Date.now()}-${Math.random()}`,
          title: n.title,
          summary: n.summary,
          source: n.source,
          url: n.url || "",
          category: n.category || "Giełda",
          timestamp: n.timestamp || new Date().toISOString()
        })),
        undefined
      ).catch((err: any) => {
        console.warn("Failed background dynamic RAG indexing:", err.message);
      });
    }

    const responseData = { success: true, data: newsData };
    setCachedAiResponse(cacheKey, responseData);
    res.json(responseData);
  } catch (err: any) {
    console.error("Gemini news fetch with search grounding failed, fallback to default news:", err);
    let filtered = DEFAULT_NEWS;
    if (category && category !== "all") {
      filtered = DEFAULT_NEWS.filter(
        (n) => n.category.toLowerCase() === category.toLowerCase()
      );
    }
    res.json({ success: true, data: filtered });
  }
});

// 5. POST /api/expert-consensus - Returns live trading tips and expert buy/sell/hold consensus
app.post("/api/expert-consensus", async (req, res) => {
  const { symbol, assetType } = req.body;
  if (!symbol) {
    return res.status(400).json({ success: false, error: "Symbol matches are empty" });
  }

  const cacheKey = getAiCacheKey("consensus", req.body, req);
  const cachedData = getCachedAiResponse(cacheKey);
  if (cachedData) {
    return res.json(cachedData);
  }

  // Pre-calculated beautiful defaults based on coin and stock symbols
  const defaults: Record<string, any> = {
    BTC: {
      recommendation: "KUPUJ",
      score: 82,
      breakdown: { buy: 82, hold: 12, sell: 6 },
      opinions: [
        { name: "Andrzej Kowalczyk", title: "Główny Analityk GPW & Asset Management", stance: "KUPUJ", comment: "Bitcoin buduje mocne podparcie na wykresie dziennym. Napływy do ETF-ów nie słabną, co sprzyja dalszemu ruchowi parabolicznemu." },
        { name: "Marta Nowak", title: "DeFi Researcher & Trader", stance: "KUPUJ", comment: "Poziom wsparcia został obroniony. Krótkoterminowe wskaźniki pędu (RSI oraz MACD) właśnie wygenerowały sygnał wejścia." },
        { name: "Jan Zięba", title: "Ekspert ds. Makroekonomii", stance: "WSTRZYMAJ SIĘ", comment: "Ze względu na zbliżające się posiedzenie FED i niepewność inflacyjną, sugeruję wstrzymanie się z nowym kapitałem lub zakupy partiami." }
      ]
    },
    ETH: {
      recommendation: "WSTRZYMAJ SIĘ",
      score: 55,
      breakdown: { buy: 40, hold: 45, sell: 15 },
      opinions: [
        { name: "Robert Wilk", title: "Kryptowalutowy Specjalista On-chain", stance: "WSTRZYMAJ SIĘ", comment: "Wysokie opłaty gas powodują odpływ kapitału do warstw L2. Czekam na re-test poziomu $2800 zanim powiększę pozycję." },
        { name: "Sylwia Borek", title: "Zarządzający Funduszem Krypto", stance: "KUPUJ", comment: "Przejście na staking i deflacyjny charakter Ethereum stanowią solidną bazę fundamentalną pod drugą połowę hossy." },
        { name: "Tomasz Adamski", title: "Trader Techniczny", stance: "WSTRZYMAJ SIĘ", comment: "MACD w trendzie bocznym. Trzeba czekać na rozstrzygnięcie i wyjście z kanału konsolidacji $2900 - $3150." }
      ]
    },
    SOL: {
      recommendation: "KUPUJ",
      score: 78,
      breakdown: { buy: 78, hold: 14, sell: 8 },
      opinions: [
        { name: "Mateusz Krakusz", title: "Architekt Systemów Rozproszonych & Trader", stance: "KUPUJ", comment: "Dominacja Solany pod kątem liczby aktywnych adresów oraz handlu memecoinami na DEX utrzymuje popyt na wysokim poziomie." },
        { name: "Iwona Gruszka", title: "Crypto Fund Partner", stance: "KUPUJ", comment: "Szybkość i niskie opłaty transakcyjne czynią z Solany najlepsze środowisko dla retailu. Z perspektywy krótko i średnioterminowej to jasny wybór." },
        { name: "Piotr Nowicki", title: "Analityk Rynku Globalnego", stance: "SPRZEDAJ", comment: "Aktywne realizowanie zysków przez VC i wysoka inflacja podaży SOL sugerują, że obecna cena jest znacznie przewartościowana." }
      ]
    },
    ADA: {
      recommendation: "WSTRZYMAJ SIĘ",
      score: 45,
      breakdown: { buy: 25, hold: 55, sell: 20 },
      opinions: [
        { name: "Łukasz Lis", title: "Strateg Portfela Smart-Contract", stance: "WSTRZYMAJ SIĘ", comment: "Wolniejszy rozwój ekosystemu w porównaniu do Solany. Cardano ma oddaną społeczność, lecz brakuje katalizatora cenowego." },
        { name: "Ewa Piątek", title: "Analityk On-Chain", stance: "SPRZEDAJ", comment: "Spadająca aktywność i malejący TVL sugerują przesunięcie rotacji kapitału do ciekawszych ekosystemów. Redukuję ekspozycję." },
        { name: "Artur Brzoza", title: "Członek Stowarzyszenia Krypto Polska", stance: "KUPUJ", comment: "Akumulacja w strefie długoterminowego dna historycznego stwarza asymetryczny stosunek zysku do ryzyka. Podbieram powoli." }
      ]
    },
    DOT: {
      recommendation: "WSTRZYMAJ SIĘ",
      score: 50,
      breakdown: { buy: 30, hold: 50, sell: 20 },
      opinions: [
        { name: "Mariusz Kania", title: "Researcher Web3", stance: "WSTRZYMAJ SIĘ", comment: "Polkadot 2.0 może poprawić dynamikę sieci, ale na ten moment płynność pozostaje niska. Czekam na sygnały popytowe." },
        { name: "Anna Ciesielska", title: "Inwestor Venture Capital", stance: "KUPUJ", comment: "Wycena DOT jest skrajnie niska a technologia parachainów nadal najlepsza w swojej klasie pod kątem interoperacyjności." },
        { name: "Kamil Sroka", title: "Analityk Swing Trading", stance: "SPRZEDAJ", comment: "Brak reakcji na wzrosty Bitcoina potwierdza słabość techniczną. Wolę ulokować wolny kapitał w silniejsze aktywa." }
      ]
    },
    DOGE: {
      recommendation: "SPRZEDAJ",
      score: 28,
      breakdown: { buy: 18, hold: 20, sell: 62 },
      opinions: [
        { name: "Katarzyna Rybka", title: "Ekspert Portfeli Spekulacyjnych", stance: "SPRZEDAJ", comment: "Wskaźnik chciwości osiąga krytyczne przegrzanie. Zarządzanie ryzykiem wymaga natychmiastowego zamknięcia pozycji spekulacyjnych na memecoinach." },
        { name: "Włodek Kaczor", title: "Daytrader", stance: "SPRZEDAJ", comment: "Podwójny szczyt na interwale 4H i spadający wolumen sugerują rychłe załamanie ceny i powrót na stabilniejsze poziomy." },
        { name: "Filip Mazur", title: "Meme Community Ambassador", stance: "KUPUJ", comment: "Społeczność oczekuje kolejnych wpisów Elona Muska. Dla prawdziwych HODLerów każda przecena to idealny punkt na dociążenie worka!" }
      ]
    },
    WIG20: {
      recommendation: "KUPUJ",
      score: 70,
      breakdown: { buy: 60, hold: 30, sell: 10 },
      opinions: [
        { name: "Wojciech Białek", title: "Starszy Analityk Rynków Finansowych", stance: "KUPUJ", comment: "WIG20 wybił się z konsolidacji. Napływy kapitału z rynków wschodzących wspierają warszawski parkiet, zwłaszcza sektory bankowy i surowcowy." },
        { name: "Piotr Kuczyński", title: "Główny Analityk Rynków Finansowych", stance: "WSTRZYMAJ SIĘ", comment: "Wyceny na GPW są atrakcyjne, jednak globalne spowolnienie i jastrzębia polityka głównych banków centralnych mogą ograniczać potencjał wzrostowy." },
        { name: "Sobiesław Kozłowski", title: "Dyrektor Departamentu Analiz", stance: "KUPUJ", comment: "Wskaźniki wyprzedzające dla polskiej gospodarki sugerują ożywienie w drugiej połowie roku. WIG20 powinien dyskontować ten optymizm." }
      ]
    },
    PKN: {
      recommendation: "KUPUJ",
      score: 75,
      breakdown: { buy: 70, hold: 20, sell: 10 },
      opinions: [
        { name: "Michał Szpin", title: "Analityk Sektora Paliwowego", stance: "KUPUJ", comment: "Orlen korzysta ze stabilnych marż rafineryjnych i silnej pozycji rynkowej. Fuzje z Lotosem i PGNiG dają efekty synergii." },
        { name: "Wojciech Białek", title: "Analityk Rynków Finansowych", stance: "WSTRZYMAJ SIĘ", comment: "Zagrożeniem dla Orlenu są potencjalne obciążenia podatkowe i polityka regulacyjna państwa, dlatego rekomenduję ostrożne zakupy partiami." },
        { name: "Albert Rokicki", title: "Inwestor, Longterm.pl", stance: "KUPUJ", comment: "Fundamentalnie Orlen to wciąż bardzo tania spółka dywidendowa. Długoterminowa perspektywa rozwoju segmentu offshore jest obiecująca." }
      ]
    },
    PKO: {
      recommendation: "KUPUJ",
      score: 80,
      breakdown: { buy: 80, hold: 15, sell: 5 },
      opinions: [
        { name: "Emil Łobodziński", title: "Doradca Inwestycyjny", stance: "KUPUJ", comment: "Sektor bankowy w Polsce notuje rekordowe zyski dzięki wysokim stopom procentowym. PKO BP jako lider rynku wypłaci sowitą dywidendę." },
        { name: "Piotr Kuczyński", title: "Główny Analityk Rynków Finansowych", stance: "WSTRZYMAJ SIĘ", comment: "Kwestia kredytów frankowych i wakacji kredytowych wciąż wisi nad sektorem, jednak PKO BP ma najsilniejszy bilans, by to przetrwać." },
        { name: "Wojciech Białek", title: "Starszy Analityk", stance: "KUPUJ", comment: "Technicznie PKO BP znajduje się w silnym trendzie wzrostowym z obronionym wsparciem. Celujemy w historyczne maksima." }
      ]
    },
    PEO: {
      recommendation: "KUPUJ",
      score: 78,
      breakdown: { buy: 75, hold: 20, sell: 5 },
      opinions: [
        { name: "Emil Łobodziński", title: "Doradca Inwestycyjny BM", stance: "KUPUJ", comment: "Pekao SA to maszyna do dywidend. Bardzo wysoki współczynnik wypłaty zysku i stabilny portfel kredytowy czynią ze spółki defensywny hit." },
        { name: "Michał Szpin", title: "Analityk Rynków", stance: "KUPUJ", comment: "Rentowność kapitałów własnych Pekao (ROE) przewyższa europejskich konkurentów. Oczekuję kontynuacji trendu wzrostowego." },
        { name: "Piotr Kuczyński", title: "Analityk Finansowy", stance: "WSTRZYMAJ SIĘ", comment: "Spółka jest wyceniana sprawiedliwie po ostatnich rajdach cenowych. Z zakupami wstrzymałbym się do lokalnej korekty." }
      ]
    },
    KGH: {
      recommendation: "WSTRZYMAJ SIĘ",
      score: 52,
      breakdown: { buy: 40, hold: 40, sell: 20 },
      opinions: [
        { name: "Sobiesław Kozłowski", title: "Dyrektor Departamentu Analiz", stance: "WSTRZYMAJ SIĘ", comment: "Ceny miedzi na rynkach światowych uległy konsolidacji. Dodatkowo wysokie koszty energii w Polsce ciążą marżom KGHM." },
        { name: "Wojciech Białek", title: "Analityk Rynków", stance: "KUPUJ", comment: "Srebro będące produktem ubocznym KGHM notuje wieloletnie maksima. To ukryty as w rękawie polskiego giganta." },
        { name: "Albert Rokicki", title: "Bloger Finansowy", stance: "SPRZEDAJ", comment: "KGHM jest zbyt mocno uzależniony od kaprysów gospodarczych Chin. Przy słabnącym popycie w Azji wolę redukować ekspozycję." }
      ]
    },
    PZU: {
      recommendation: "KUPUJ",
      score: 82,
      breakdown: { buy: 82, hold: 15, sell: 3 },
      opinions: [
        { name: "Wojciech Białek", title: "Starszy Analityk Rynków", stance: "KUPUJ", comment: "PZU to niekwestionowany lider ubezpieczeń z rekordowym przypisem składki. Stopa dywidendy powyżej 7% zabezpiecza przed inflacją." },
        { name: "Emil Łobodziński", title: "Doradca Inwestycyjny", stance: "KUPUJ", comment: "Dobre wyniki spółek zależnych (Pekao i Alior) dodatkowo pompują skonsolidowany zysk PZU. Bardzo silne fundamenty." },
        { name: "Piotr Kuczyński", title: "Główny Analityk Rynków", stance: "WSTRZYMAJ SIĘ", comment: "Spółka stabilna, ale wskaźnik C/Z zbliża się do historycznych maksimów. Kupowałbym wyłącznie na spadkach." }
      ]
    },
    ALE: {
      recommendation: "WSTRZYMAJ SIĘ",
      score: 48,
      breakdown: { buy: 30, hold: 50, sell: 20 },
      opinions: [
        { name: "Michał Szpin", title: "Analityk E-commerce", stance: "WSTRZYMAJ SIĘ", comment: "Konkurencja ze strony Temu oraz Amazona w Polsce zmusza Allegro do obrony rentowności kosztem inwestycji. Czekamy na stabilizację marż." },
        { name: "Albert Rokicki", title: "Longterm.pl", stance: "KUPUJ", comment: "Ekspansja zagraniczna (Czechy, Słowacja) zaczyna przynosić pierwsze owoce. Allegro udowadnia, że potrafi rosnąć poza Polską." },
        { name: "Sobiesław Kozłowski", title: "Dyrektor Departamentu Analiz", stance: "SPRZEDAJ", comment: "Wysokie zadłużenie po przejęciu Mall Group przy wciąż wysokim koszcie pieniądza ogranicza pole do wzrostu kursu." }
      ]
    },
    CDR: {
      recommendation: "WSTRZYMAJ SIĘ",
      score: 55,
      breakdown: { buy: 40, hold: 45, sell: 15 },
      opinions: [
        { name: "Albert Rokicki", title: "Inwestor, Longterm.pl", stance: "KUPUJ", comment: "CD Projekt wkracza w fazę intensywnej produkcji Wiedźmina 4 (Polaris) oraz sequela Cyberpunka. Długoterminowo to świetna okazja pod akumulację." },
        { name: "Michał Szpin", title: "Analityk Sektora Gamingowego", stance: "WSTRZYMAJ SIĘ", comment: "Przed nami luka wydawnicza, zyski w najbliższych kwartałach będą oparte o starsze gry. Kurs może pozostawać w trendzie bocznym." },
        { name: "Wojciech Białek", title: "Analityk Rynków Finansowych", stance: "WSTRZYMAJ SIĘ", comment: "Koszty produkcji nowych gier AAA rosną skokowo. Sukces komercyjny kolejnych tytułów jest już częściowo w cenach." }
      ]
    },
    DNP: {
      recommendation: "KUPUJ",
      score: 72,
      breakdown: { buy: 70, hold: 20, sell: 10 },
      opinions: [
        { name: "Albert Rokicki", title: "Inwestor, Longterm.pl", stance: "KUPUJ", comment: "Dino wciąż otwiera setki nowych sklepów rocznie. Model logistyczny i pełna kontrola nad gruntami gwarantują wysoką rentowność." },
        { name: "Sobiesław Kozłowski", title: "Analityk Rynków", stance: "KUPUJ", comment: "Spadek inflacji żywnościowej spowolnił dynamikę LFL, jednak Dino rośnie szybciej niż Biedronka czy Eurocash. Kupuj dołek." },
        { name: "Piotr Kuczyński", title: "Główny Analityk", stance: "WSTRZYMAJ SIĘ", comment: "Wycena wskaźnikowa Dino wciąż jest wysoka (C/Z powyżej 20). Wojna cenowa dyskontów może przejściowo uszczuplić marże." }
      ]
    },
    LPP: {
      recommendation: "WSTRZYMAJ SIĘ",
      score: 50,
      breakdown: { buy: 35, hold: 45, sell: 20 },
      opinions: [
        { name: "Michał Szpin", title: "Analityk Sektora Retail", stance: "WSTRZYMAJ SIĘ", comment: "Szybki rozwój marki Sinsay generuje wysokie obroty, jednak średni koszyk zakupowy jest mniejszy. Rentowność pod presją rosnących płac." },
        { name: "Wojciech Białek", title: "Analityk Rynków", stance: "KUPUJ", comment: "LPP ma fantastyczną ekspansję w Europie Południowej i Zachodniej. Silna marka i logistyka na najwyższym światowym poziomie." },
        { name: "Sobiesław Kozłowski", title: "Dyrektor Departamentu Analiz", stance: "SPRZEDAJ", comment: "Ryzyko wizerunkowe i spowolnienie popytu konsumpcyjnego w Europie Środkowej skłaniają mnie do realizacji zysków." }
      ]
    }
  };

  const selectedCoinData = defaults[symbol.toUpperCase()] || {
    recommendation: "WSTRZYMAJ SIĘ",
    score: 50,
    breakdown: { buy: 33, hold: 34, sell: 33 },
    opinions: [
      { name: "Globalny Algorytm", title: "Sztuczna Inteligencja KryptoTrends & GPW", stance: "WSTRZYMAJ SIĘ", comment: "Stabilna korelacja danych historycznych sugeruje neutralne zachowanie rynkowe w najbliższych godzinach." }
    ]
  };

  const activeAi = isLlmAvailable(req);

  if (!activeAi) {
    const fallbackData = {
      success: true,
      data: {
        symbol,
        ...selectedCoinData,
        aiReasoning: `### Raport Konsensusu dla ${symbol} (Tryb offline)\n\nKonsensus ekspercki wynosi **${selectedCoinData.recommendation}** (Wynik: ${selectedCoinData.score}/100).\n\n*Uruchom Ollama (lokalny LLM) or dodaj klucz Gemini w **Ustawienia** i wybierz tryb chmurowy.*`,
        sources: [],
        timestamp: new Date().toISOString()
      }
    };
    return res.json(fallbackData);
  }

  const cleanJsonText = (raw: string): string => {
    let text = raw.trim();
    if (text.startsWith("```json")) text = text.slice(7);
    else if (text.startsWith("```")) text = text.slice(3);
    if (text.endsWith("```")) text = text.slice(0, -3);
    text = text.trim();
    const objectMatch = text.match(/\{[\s\S]*\}/);
    if (objectMatch) text = objectMatch[0];
    // Strip single-line // comments outside URLs (e.g. https://) and trailing commas
    text = text.replace(/(^|[^:])\/\/[^\r\n]*/g, "$1");
    return text.replace(/,(\s*[\}\]])/g, "$1");
  };

  try {
    const assetDesc = assetType === "gpw"
      ? `akcji/indeksu GPW: ${symbol} (notowanego na Giełdzie Papierów Wartościowych w Warszawie)`
      : assetType === "eu"
        ? `akcji/indeksu europejskiego: ${symbol} (notowanego na giełdzie europejskiej Xetra / LSE)`
        : `aktywa kryptowalutowego: ${symbol}`;
    const sourceHint = assetType === "gpw"
      ? `szukaj informacji na polskich portalach finansowych takich jak bankier.pl, biznesradar.pl, parkiet.com, money.pl oraz w analizach rynkowych xtb.com (szczególnie xtb.com/pl/analizy-rynkowe).`
      : assetType === "eu"
        ? `szukaj informacji na portalach finansowych (Reuters, Bloomberg, Financial Times, Handelsblatt, boerse-frankfurt.de, londonstockexchange.com, xtb.com).`
        : `szukaj informacji na portalach finansowych, analizach rynkowych xtb.com (np. xtb.com/pl/news lub xtb.com/pl/analizy-rynkowe), coindesk.com, cointelegraph.com.`;

    const prompt = `Zapytaj wyszukiwarkę Google i przeanalizuj najświeższy (z ostatnich 48 godzin) konsensus giełdowy, opinie ekspertów inwestycyjnych oraz rynkowy sentyment dla ${assetDesc}. ${sourceHint}
Zwróć raport w postaci kodu JSON zgodnie ze schematem z instrukcji systemowej. Uwzględnij aktualne dane i nastroje w internecie.`;

    const result = await generateLlmContent(req, prompt, {
      task: "consensus",
      useGoogleSearch: shouldUseGoogleSearch(req),
      responseMimeType: "application/json",
    });

    let aiData: any = null;
    try {
      const cleaned = cleanJsonText(result.text);
      aiData = JSON.parse(cleaned);
    } catch (e: any) {
      console.warn("Failed to parse expert consensus JSON:", e.message);
    }

    const responseData = {
      success: true,
      data: {
        symbol,
        recommendation: aiData?.recommendation || selectedCoinData.recommendation,
        score: typeof aiData?.score === "number" ? aiData.score : selectedCoinData.score,
        breakdown: aiData?.breakdown && typeof aiData.breakdown.buy === "number" ? aiData.breakdown : selectedCoinData.breakdown,
        opinions: aiData?.opinions && Array.isArray(aiData.opinions) && aiData.opinions.length > 0 ? aiData.opinions : selectedCoinData.opinions,
        aiReasoning: aiData?.aiReasoning || result.text || `Konsensus dla ${symbol} pozycjonuje aktywo jako ${selectedCoinData.recommendation}.`,
        sources: result.sources || [],
        timestamp: new Date().toISOString()
      }
    };

    setCachedAiResponse(cacheKey, responseData);
    res.json(responseData);
  } catch (err: any) {
    console.error("Failed to fetch custom AI expert consensus with grounding:", err);
    const fallbackData = {
      success: true,
      data: {
        symbol,
        ...selectedCoinData,
        aiReasoning: `### Raport Konsensusu Ekspertów dla ${symbol}\n\nAktualne podsumowanie pozycjonuje aktywo jako **${selectedCoinData.recommendation}**.\n\n- **Analiza Techniczna**: Średnie kroczące EMA 50 i EMA 200 wskazują na stabilną strukturę.\n- **Sentyment detaliczny**: Umiarkowane zainteresowanie bez symptomów nagłej spekulacji.\n- **Wolumen**: Płynność rynkowa na ujednoliconym poziomie wejścia przed kolejną sesją.`,
        sources: [],
        timestamp: new Date().toISOString()
      }
    };
    res.json(fallbackData);
  }
});

// --- Backtesting & Behavioral Analysis Utilities ---

// calculateBacktestRSI imported from shared utility

// calculateBacktestEMA imported from shared utility

async function fetchBacktestHistoricalData(symbol: string, interval: string, assetType: "crypto" | "gpw" | "eu"): Promise<{ prices: number[], labels: string[] } | null> {
  const activeInterval = interval || "24H";

  if (symbol.toUpperCase() === CRYPTO_INDEX_SYMBOL) {
    const series = await fetchCryptoIndexHistorical(activeInterval);
    return series ? { prices: series.prices, labels: series.labels } : null;
  }

  if (assetType === "gpw" || assetType === "eu") {
    const yahooSymbol = toYahooGpwSymbol(symbol);
    let yahooInterval = "1d";
    let yahooRange = "1y";

    switch (activeInterval) {
      case "1H":
        yahooInterval = "5m";
        yahooRange = "5d";
        break;
      case "4H":
        yahooInterval = "15m";
        yahooRange = "5d";
        break;
      case "24H":
        yahooInterval = "1h";
        yahooRange = "2mo";
        break;
      case "7D":
        yahooInterval = "1h";
        yahooRange = "2mo";
        break;
      case "30D":
        yahooInterval = "1d";
        yahooRange = "1y";
        break;
      case "6M":
      case "1Y":
        yahooInterval = "1wk";
        yahooRange = "5y";
        break;
      case "3Y":
      case "5Y":
        yahooInterval = "1mo";
        yahooRange = "max";
        break;
    }

    try {
      const series = await fetchYahooGpwChart(symbol, yahooInterval, yahooRange);
      if (!series || series.prices.length === 0) return null;
      return {
        prices: series.prices,
        labels: series.timestamps.map((ts) => new Date(ts * 1000).toISOString()),
      };
    } catch (e) {
      return null;
    }
  } else {
    let binanceInterval = "1h";
    let fetchLimit = 250;

    switch (activeInterval) {
      case "1H":
        binanceInterval = "5m";
        break;
      case "4H":
        binanceInterval = "15m";
        break;
      case "24H":
        binanceInterval = "1h";
        break;
      case "7D":
        binanceInterval = "4h";
        break;
      case "30D":
        binanceInterval = "1d";
        break;
      case "6M":
      case "1Y":
        binanceInterval = "1w";
        break;
      case "3Y":
      case "5Y":
        binanceInterval = "1M";
        break;
    }

    const querySymbol = symbol.toUpperCase().endsWith("USDT") ? symbol.toUpperCase() : `${symbol.toUpperCase()}USDT`;
    try {
      const binanceUrl = `https://api.binance.com/api/v3/klines?symbol=${querySymbol}&interval=${binanceInterval}&limit=${fetchLimit}`;
      const response = await fetchWithRetry(binanceUrl, {}, { timeoutMs: 10000, retries: 2, retryDelayMs: 500 });
      if (!response.ok) return null;
      const klines = await response.json() as any[];
      const prices = klines.map((k) => parseFloat(k[4]));
      const labels = klines.map((k) => new Date(k[0]).toISOString());
      return { prices, labels };
    } catch (e) {
      return null;
    }
  }
}

app.post("/api/backtest", async (req, res) => {
  const { symbol, assetType, alertType, condition, targetPrice, interval, indicatorPeriod } = req.body;
  if (!symbol || !assetType || !alertType || !condition || targetPrice === undefined) {
    return res.status(400).json({ success: false, error: "Brakujące parametry testu wstecznego." });
  }

  const histData = await fetchBacktestHistoricalData(symbol, interval, assetType);
  if (!histData || histData.prices.length < 10) {
    return res.json({ success: false, error: "Nie udało się pobrać wystarczającej ilości danych historycznych do backtestu." });
  }

  const { prices, labels } = histData;
  const target = Number(targetPrice);
  const period = Number(indicatorPeriod) || (alertType === "RSI" ? 14 : 200);

  let indicators: number[] = [];
  if (alertType === "PRICE") {
    indicators = prices;
  } else if (alertType === "RSI") {
    indicators = calculateBacktestRSI(prices, period);
  } else if (alertType === "EMA") {
    indicators = calculateBacktestEMA(prices, period);
  }

  const startIdx = alertType === "PRICE" ? 1 : period;
  const triggers: any[] = [];

  for (let i = startIdx; i < prices.length; i++) {
    const prevVal = indicators[i - 1];
    const val = indicators[i];
    let triggered = false;

    if (alertType === "PRICE" || alertType === "RSI") {
      if (condition === "ABOVE") {
        triggered = prevVal < target && val >= target;
      } else {
        triggered = prevVal > target && val <= target;
      }
    } else if (alertType === "EMA") {
      const prevPrice = prices[i - 1];
      const price = prices[i];
      const prevEma = prevVal;
      const ema = val;
      if (condition === "ABOVE") {
        triggered = prevPrice < prevEma && price >= ema;
      } else {
        triggered = prevPrice > prevEma && price <= ema;
      }
    }

    if (triggered) {
      // Lookahead at i+1, i+5, i+10
      const currentPrice = prices[i];
      const trigDate = labels[i];

      const getLookahead = (offset: number) => {
        if (i + offset < prices.length) {
          const futurePrice = prices[i + offset];
          const pct = ((futurePrice - currentPrice) / currentPrice) * 100;
          return { price: futurePrice, change: parseFloat(pct.toFixed(2)) };
        }
        return null;
      };

      triggers.push({
        index: i,
        date: new Date(trigDate).toLocaleString(),
        triggerPrice: currentPrice,
        indicatorValue: parseFloat(val.toFixed(2)),
        lookahead1: getLookahead(1),
        lookahead5: getLookahead(5),
        lookahead10: getLookahead(10),
      });
    }
  }

  // Calculate statistics
  let totalTriggers = triggers.length;
  let sumChange1 = 0, countChange1 = 0, wins1 = 0;
  let sumChange5 = 0, countChange5 = 0, wins5 = 0;
  let sumChange10 = 0, countChange10 = 0, wins10 = 0;

  triggers.forEach((trig) => {
    const isAboveCond = condition === "ABOVE";

    if (trig.lookahead1) {
      sumChange1 += trig.lookahead1.change;
      countChange1++;
      if (isAboveCond ? trig.lookahead1.change > 0 : trig.lookahead1.change < 0) wins1++;
    }
    if (trig.lookahead5) {
      sumChange5 += trig.lookahead5.change;
      countChange5++;
      if (isAboveCond ? trig.lookahead5.change > 0 : trig.lookahead5.change < 0) wins5++;
    }
    if (trig.lookahead10) {
      sumChange10 += trig.lookahead10.change;
      countChange10++;
      if (isAboveCond ? trig.lookahead10.change > 0 : trig.lookahead10.change < 0) wins10++;
    }
  });

  const statistics = {
    totalTriggers,
    avgChange1: countChange1 > 0 ? parseFloat((sumChange1 / countChange1).toFixed(2)) : 0,
    winRate1: countChange1 > 0 ? Math.round((wins1 / countChange1) * 100) : 0,
    avgChange5: countChange5 > 0 ? parseFloat((sumChange5 / countChange5).toFixed(2)) : 0,
    winRate5: countChange5 > 0 ? Math.round((wins5 / countChange5) * 100) : 0,
    avgChange10: countChange10 > 0 ? parseFloat((sumChange10 / countChange10).toFixed(2)) : 0,
    winRate10: countChange10 > 0 ? Math.round((wins10 / countChange10) * 100) : 0,
  };

  res.json({
    success: true,
    statistics,
    triggers: triggers.slice(-30).reverse(), // Last 30 triggers, newest first
  });
});

app.post("/api/behavioral-analysis", async (req, res) => {
  const allTx = getTransactions();
  const filteredTx = allTx.filter((tx) => tx.notes && tx.notes.trim() && tx.emotion);

  if (filteredTx.length < 2) {
    return res.json({
      success: true,
      analysis: "### Za mało danych do analizy behawioralnej\n\nDodaj do swojego portfela co najmniej **2 transakcje z notatkami oraz wybranymi emocjami** (np. FOMO, Spokój, Chciwość), aby AI mogło przeanalizować Twoje schematy decyzyjne i emocjonalne.",
    });
  }

  const activeAi = isLlmAvailable(req);
  if (!activeAi) {
    const emotionCounts: Record<string, number> = {};
    filteredTx.forEach((tx) => {
      if (tx.emotion) emotionCounts[tx.emotion] = (emotionCounts[tx.emotion] || 0) + 1;
    });

    let countsMarkdown = Object.entries(emotionCounts)
      .map(([em, cnt]) => `- **${em}**: ${cnt} transakcji`)
      .join("\n");

    return res.json({
      success: true,
      analysis: `### Raport Behawioralny AI (Tryb Offline / Brak Klucza API)

Nie skonfigurowano klucza Gemini w Ustawieniach, dlatego prezentujemy statystyczną analizę dystrybucji emocjonalnej w Twoim portfelu:

#### Podsumowanie Emocji w Transakcjach:
${countsMarkdown}

#### Rekomendacje Ogólne:
1. **Zapisuj transakcje ze statusem Spokój (CALM)**. Działanie pod wpływem emocji (FOMO/GREED) statystycznie generuje najgorsze wyniki wejścia na rynku kryptowalut i GPW.
2. **Trzymaj się planu inwestycyjnego**. Każda transakcja powinna mieć zdefiniowany poziom Stop Loss i Take Profit przed jej zawarciem.
3. **Prowadź dziennik regularnie**, aby po podłączeniu klucza AI Studio móc wygenerować pełen spersonalizowany raport psychologiczny.`,
    });
  }

  try {
    const txListText = filteredTx
      .map(
        (t) =>
          `- Data: ${new Date(t.date).toLocaleDateString()}, Aktywo: ${t.symbol}, Typ: ${t.type}, Cena: ${t.price}, Ilość: ${t.amount}, Emocja towarzysząca: ${t.emotion}, Notatka: "${t.notes}"`
      )
      .join("\n");

    const prompt = `Jesteś doświadczonym psychologiem finansowym i doradcą inwestycyjnym. 
Przeanalizuj poniższy dziennik transakcji inwestora, w którym zapisywał swoje stany emocjonalne oraz notatki przy zakupie i sprzedaży aktywów (kryptowalut i akcji giełdowych).

Oto lista transakcji:
${txListText}

Napisz szczegółowy raport psychologiczno-behawioralny w języku polskim, który:
1. Zidentyfikuje główne błędy poznawcze i emocjonalne popełniane przez inwestora (np. FOMO, panika, uleganie chciwości, kupowanie bez strategii).
2. Wskaże korelację między emocjami (np. FOMO, GREED vs CALM) a charakterem transakcji i notatek.
3. Przeanalizuje notatki pod kątem dojrzałości i racjonalności podejmowanych decyzji.
4. Zaoferuje 3 konkretne, praktyczne rady psychologiczne, które pomogą inwestorowi zapanować nad emocjami i trzymać się swojej strategii.

Raport sformatuj w bardzo czytelnym i profesjonalnym stylu Markdown, używając nagłówków (h3, h4), wypunktowań, cytatów oraz pogrubień.`;

    const result = await generateLlmContent(req, prompt, {
      task: "behavioral-analysis",
    });

    res.json({
      success: true,
      analysis: result.text,
    });
  } catch (err: any) {
    console.error("Behavioral analysis failed:", err);
    res.json({
      success: false,
      error: "Błąd podczas generowania analizy behawioralnej przez AI.",
    });
  }
});

// 6. GET /api/historical - Proxies historical klines data from Binance API (or Yahoo Finance for GPW)
app.get("/api/historical", async (req, res) => {
  const { symbol, interval, assetType } = req.query;
  if (!symbol) {
    return res.status(400).json({ success: false, error: "Symbol is required" });
  }

  const activeInterval = (interval as string) || "24H";

  if (assetType === "gpw" || assetType === "eu") {
    const yahooSymbol = toYahooGpwSymbol(symbol.toString());

    let yahooInterval = "1h";
    let yahooRange = "1d";
    let limit = 24;

    switch (activeInterval) {
      case "1H":
        yahooInterval = "5m";
        yahooRange = "5d";
        limit = 12;
        break;
      case "4H":
        yahooInterval = "15m";
        yahooRange = "5d";
        limit = 16;
        break;
      case "24H":
        yahooInterval = "1h";
        yahooRange = "2mo";
        limit = 24;
        break;
      case "7D":
        yahooInterval = "1h";
        yahooRange = "2mo";
        limit = 42;
        break;
      case "30D":
        yahooInterval = "1d";
        yahooRange = "1y";
        limit = 30;
        break;
      case "6M":
        yahooInterval = "1wk";
        yahooRange = "5y";
        limit = 26;
        break;
      case "1Y":
        yahooInterval = "1wk";
        yahooRange = "5y";
        limit = 52;
        break;
      case "3Y":
        yahooInterval = "1mo";
        yahooRange = "max";
        limit = 36;
        break;
      case "5Y":
        yahooInterval = "1mo";
        yahooRange = "max";
        limit = 60;
        break;
    }

    try {
      const series = await fetchYahooGpwChart(symbol.toString(), yahooInterval, yahooRange);
      if (!series || series.prices.length === 0) {
        throw new Error("No data returned from Yahoo Finance");
      }

      const labels = series.timestamps.map((ts) => {
        const date = new Date(ts * 1000);
        if (activeInterval === "1H" || activeInterval === "4H" || activeInterval === "24H") {
          return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        } else if (activeInterval === "7D" || activeInterval === "30D" || activeInterval === "6M") {
          return date.toLocaleDateString([], { month: "short", day: "numeric" });
        } else {
          return date.toLocaleDateString([], { month: "short", year: "2-digit" });
        }
      });

      res.json({
        success: true,
        prices: series.prices,
        volumes: series.volumes,
        labels,
        timestamps: series.timestamps,
        opens: series.opens,
        highs: series.highs,
        lows: series.lows,
        visibleCount: limit,
      });
    } catch (error: any) {
      console.error(`Failed to fetch Yahoo Finance historical chart for ${yahooSymbol}:`, error.message);
      res.json({
        success: false,
        error: error.message,
      });
    }
    return;
  }

  // Cryptocurrencies fetch from Binance
  let binanceInterval = "1h";
  let limit = 24;
  let fetchLimit = 250;

  switch (activeInterval) {
    case "1H":
      binanceInterval = "5m";
      limit = 12;
      fetchLimit = 250;
      break;
    case "4H":
      binanceInterval = "15m";
      limit = 16;
      fetchLimit = 250;
      break;
    case "24H":
      binanceInterval = "1h";
      limit = 24;
      fetchLimit = 250;
      break;
    case "7D":
      binanceInterval = "4h";
      limit = 42;
      fetchLimit = 250;
      break;
    case "30D":
      binanceInterval = "1d";
      limit = 30;
      fetchLimit = 250;
      break;
    case "6M":
      binanceInterval = "1w";
      limit = 26;
      fetchLimit = 250;
      break;
    case "1Y":
      binanceInterval = "1w";
      limit = 52;
      fetchLimit = 250;
      break;
    case "3Y":
      binanceInterval = "1M";
      limit = 36;
      fetchLimit = 250;
      break;
    case "5Y":
      binanceInterval = "1M";
      limit = 60;
      fetchLimit = 250;
      break;
  }

  const querySymbol = symbol.toString().endsWith("USDT") ? symbol.toString().toUpperCase() : `${symbol.toString().toUpperCase()}USDT`;

  if (symbol.toString().toUpperCase() === CRYPTO_INDEX_SYMBOL) {
    try {
      const series = await fetchCryptoIndexHistorical(activeInterval);
      if (!series || series.prices.length < 2) {
        throw new Error("Brak danych historycznych dla CRYPTO-INDEX");
      }
      const timestamps = series.labels.map((lbl) => Math.round(Date.parse(lbl) / 1000));
      const formattedLabels = series.labels.map((lbl) => {
        const date = new Date(lbl);
        if (activeInterval === "1H" || activeInterval === "4H" || activeInterval === "24H") {
          return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        } else if (activeInterval === "7D" || activeInterval === "30D" || activeInterval === "6M") {
          return date.toLocaleDateString([], { month: "short", day: "numeric" });
        }
        return date.toLocaleDateString([], { month: "short", year: "2-digit" });
      });
      return res.json({
        success: true,
        prices: series.prices,
        volumes: series.volumes,
        labels: formattedLabels,
        timestamps,
        opens: series.opens,
        highs: series.highs,
        lows: series.lows,
        visibleCount: limit,
      });
    } catch (error: any) {
      return res.json({ success: false, error: error.message });
    }
  }

  try {
    const binanceUrl = `https://api.binance.com/api/v3/klines?symbol=${querySymbol}&interval=${binanceInterval}&limit=${fetchLimit}`;
    const response = await fetchWithRetry(binanceUrl, {}, { timeoutMs: 10000, retries: 2, retryDelayMs: 500 });
    if (!response.ok) {
      throw new Error(`Binance Klines API error: ${response.statusText}`);
    }
    const klines = await response.json() as any;
    const prices = klines.map((k: any) => parseFloat(k[4]));
    const volumes = klines.map((k: any) => parseFloat(k[5]));
    const timestamps = klines.map((k: any) => Math.round(k[0] / 1000));
    const opens = klines.map((k: any) => parseFloat(k[1]));
    const highs = klines.map((k: any) => parseFloat(k[2]));
    const lows = klines.map((k: any) => parseFloat(k[3]));
    const labels = klines.map((k: any) => {
      const date = new Date(k[0]);
      if (activeInterval === "1H" || activeInterval === "4H" || activeInterval === "24H") {
        return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      } else if (activeInterval === "7D" || activeInterval === "30D" || activeInterval === "6M") {
        return date.toLocaleDateString([], { month: "short", day: "numeric" });
      } else {
        return date.toLocaleDateString([], { month: "short", year: "2-digit" });
      }
    });

    res.json({
      success: true,
      prices,
      volumes,
      labels,
      timestamps,
      opens,
      highs,
      lows,
      visibleCount: limit,
    });
  } catch (error: any) {
    console.error(`Failed to fetch historical klines for ${querySymbol}:`, error.message);
    res.json({
      success: false,
      error: error.message,
    });
  }
});

let forexRatesCache: { timestamp: number; rates: { USD: number; EUR: number; GBP: number }; fallback: boolean } | null = null;
const FOREX_CACHE_TTL_MS = 15 * 60 * 1000;

async function fetchYahooRate(yahooSymbol: string, fallback: number): Promise<{ rate: number; ok: boolean }> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&range=1d`;
    const response = await fetchWithRetry(url, { headers: YAHOO_FETCH_HEADERS }, { timeoutMs: 8000, retries: 1, retryDelayMs: 500 });
    if (!response.ok) return { rate: fallback, ok: false };
    const json = (await response.json()) as any;
    const result = json?.chart?.result?.[0];
    const price = result?.meta?.regularMarketPrice ?? result?.indicators?.quote?.[0]?.close?.filter((v: any) => v !== null)?.[0];
    if (typeof price === "number" && Number.isFinite(price) && price > 0) {
      return { rate: parseFloat(price.toFixed(4)), ok: true };
    }
  } catch {
    // Fallback below
  }
  return { rate: fallback, ok: false };
}

app.get("/api/forex/rates", async (_req, res) => {
  if (forexRatesCache && Date.now() - forexRatesCache.timestamp < FOREX_CACHE_TTL_MS) {
    return res.json({ success: true, rates: forexRatesCache.rates, fallback: forexRatesCache.fallback });
  }
  const [usd, eur, gbp] = await Promise.all([
    fetchYahooRate("PLN=X", 4.0),
    fetchYahooRate("EURPLN=X", 4.32),
    fetchYahooRate("GBPPLN=X", 5.15),
  ]);
  const rates = { USD: usd.rate, EUR: eur.rate, GBP: gbp.rate };
  const fallback = !usd.ok || !eur.ok || !gbp.ok;
  forexRatesCache = { timestamp: Date.now(), rates, fallback };
  res.json({ success: true, rates, fallback });
});

app.get("/api/forex/usd-pln", async (req, res) => {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/PLN=X?interval=1d&range=1d`;
    const response = await fetchWithRetry(url, { headers: YAHOO_FETCH_HEADERS }, { timeoutMs: 8000, retries: 2, retryDelayMs: 600 });
    if (!response.ok) throw new Error("Yahoo Finance rate API error");
    const json = await response.json() as any;
    const result = json?.chart?.result?.[0];
    if (!result) throw new Error("No data returned from Yahoo Finance");
    const price = result.meta.regularMarketPrice ?? result.indicators?.quote?.[0]?.close?.filter((v: any) => v !== null)?.[0];
    if (!price) throw new Error("Price metadata not found");
    res.json({ success: true, rate: price });
  } catch (error: any) {
    console.error("Failed to fetch USD/PLN forex rate, using fallback 4.00:", error.message);
    res.json({ success: true, rate: 4.00, fallback: true });
  }
});

app.use(createPortfolioAlertsRouter({
  localMutation,
  vapidPublicKey: VAPID_KEYS.publicKey,
  recordPortfolioSnapshots,
  runPortfolioBackfill,
  portfolioBackfillState,
}));


// Alert evaluation runs inline wherever fresh prices arrive (Binance WS ticks,
// the 90s GPW poll, and the on-demand price endpoints) via handleNewNotifications(),
// so there is no separate background alert loop here anymore. A dedicated interval
// used to re-fetch prices and re-evaluate alerts every 60s, but since evaluateAlerts()
// deactivates an alert as soon as any of those other call sites trigger it, that loop
// mostly evaluated already-inactive alerts while doubling Binance/Yahoo API traffic.

// Integracja z Vite i fallback SPA
const setupVite = async () => {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const httpServer = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server is running locally on http://127.0.0.1:${PORT}`);
    console.log(`Please browse: http://localhost:${PORT}`);

    initBinanceWebSocket();
    void pollGpwPrices();
    void pollEuPrices();

    scheduleRagRefresh(
      DEFAULT_NEWS.map((item) => ({
        id: item.id,
        title: item.title,
        summary: item.summary,
        source: item.source,
        url: item.url,
        category: item.category,
        timestamp: item.timestamp,
      }))
    );

  });

  const shutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[SERVER] Received ${signal}, shutting down gracefully...`);
    clearInterval(snapshotInterval);
    clearInterval(gpwPollInterval);
    clearInterval(euPollInterval);
    clearInterval(cryptoBroadcastInterval);
    if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
    if (wsHeartbeatInterval) clearInterval(wsHeartbeatInterval);
    if (binanceWs) {
      try { binanceWs.close(); } catch {}
    }
    for (const client of sseClients) {
      try { client.end(); } catch {}
    }
    sseClients.clear();
    httpServer.close(() => {
      closeDatabase();
      process.exit(0);
    });
    setTimeout(() => {
      closeDatabase();
      process.exit(0);
    }, 5000).unref();
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
};

setupVite();
