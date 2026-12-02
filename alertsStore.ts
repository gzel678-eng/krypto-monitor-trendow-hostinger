import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { fetchHistoricalSeries } from "./marketData";
import { calculateRSI, calculateEMA } from "./src/utils/technicalIndicators";
import { normalizeTransactionInput } from "./portfolioValidation";

export interface PriceAlert {
  id: string;
  symbol: string;
  targetPrice: number;
  condition: "ABOVE" | "BELOW";
  isActive: boolean;
  createdAt: string;
  triggeredAt?: string;
  assetType?: "crypto" | "gpw" | "eu";

  // Advanced indicator alert fields
  alertType?: "PRICE" | "RSI" | "EMA";
  interval?: string; // e.g. "1H", "24H", "7D"
  indicatorPeriod?: number; // e.g. 14, 50, 200
  triggerValue?: number; // price or indicator value at trigger time
}

export interface NotificationLog {
  id: string;
  title: string;
  body: string;
  timestamp: string;
  type: "price_alert" | "portfolio" | "trend" | "system" | "news";
}

export interface Transaction {
  id: string;
  symbol: string;
  type: "BUY" | "SELL";
  amount: number;
  price: number;
  fee: number;
  date: string;
  assetType?: "crypto" | "gpw" | "eu";
  isDemo?: boolean;
  notes?: string;
  emotion?: "CALM" | "FOMO" | "GREED" | "FEAR" | "PANIC";
}

export interface PortfolioCoin {
  symbol: string;
  amount: number;
  averageBuyPrice: number;
  assetType?: "crypto" | "gpw" | "eu";
}

export interface ScrapedArticle {
  url: string;
  fullText: string;
  scrapedAt: string;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  subscription: any;
  createdAt: string;
  updatedAt: string;
}

// In-Memory cache for background checks to prevent API rate limiting (429)
interface CacheEntry {
  timestamp: number;
  prices: number[];
}
const historicalCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes cache TTL

async function getCachedPrices(symbol: string, interval: string, assetType: "crypto" | "gpw" | "eu"): Promise<number[]> {
  const key = `${symbol.toUpperCase()}_${interval}_${assetType}`;
  const now = Date.now();
  const cached = historicalCache.get(key);
  if (cached && (now - cached.timestamp < CACHE_TTL_MS)) {
    return cached.prices;
  }
  
  const series = await fetchHistoricalSeries(symbol, interval, assetType);
  if (series && series.prices && series.prices.length > 0) {
    historicalCache.set(key, {
      timestamp: now,
      prices: series.prices
    });
    return series.prices;
  }
  
  return [];
}

// Inicjalizacja SQLite
const DB_FILE = path.join(process.cwd(), "db.json");
const ARTICLES_FILE = path.join(process.cwd(), "scraped_articles.json");
const SQLITE_FILE = process.env.KRYPTOTRENDS_DB_PATH || path.join(process.cwd(), "db.sqlite");

const sqlDb = new Database(SQLITE_FILE);
sqlDb.pragma("journal_mode = WAL");
sqlDb.pragma("busy_timeout = 5000");

// Tworzenie tabel
sqlDb.exec(`
  CREATE TABLE IF NOT EXISTS alerts (
    id TEXT PRIMARY KEY,
    symbol TEXT,
    targetPrice REAL,
    condition TEXT,
    isActive INTEGER,
    createdAt TEXT,
    triggeredAt TEXT,
    assetType TEXT,
    alertType TEXT,
    interval TEXT,
    indicatorPeriod INTEGER,
    triggerValue REAL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    title TEXT,
    body TEXT,
    timestamp TEXT,
    type TEXT
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    symbol TEXT,
    type TEXT,
    amount REAL,
    price REAL,
    fee REAL,
    date TEXT,
    assetType TEXT,
    isDemo INTEGER,
    notes TEXT,
    emotion TEXT
  );

  CREATE TABLE IF NOT EXISTS portfolio_tracking (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    startedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS portfolio_history (
    timestamp TEXT NOT NULL,
    assetType TEXT NOT NULL,
    symbol TEXT NOT NULL,
    amount REAL NOT NULL,
    price REAL NOT NULL,
    portfolioSize INTEGER NOT NULL,
    PRIMARY KEY (timestamp, assetType, symbol)
  );

  CREATE TABLE IF NOT EXISTS portfolio_history_backfill (
    assetType TEXT NOT NULL,
    symbol TEXT NOT NULL,
    completedAt TEXT NOT NULL,
    PRIMARY KEY (assetType, symbol)
  );

  CREATE TABLE IF NOT EXISTS portfolio_tracking_modes (
    isDemo INTEGER PRIMARY KEY,
    startedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS portfolio_history_backfill_modes (
    isDemo INTEGER NOT NULL,
    assetType TEXT NOT NULL,
    symbol TEXT NOT NULL,
    completedAt TEXT NOT NULL,
    PRIMARY KEY (isDemo, assetType, symbol)
  );

  CREATE TABLE IF NOT EXISTS portfolio_history_modes (
    timestamp TEXT NOT NULL,
    assetType TEXT NOT NULL,
    symbol TEXT NOT NULL,
    amount REAL NOT NULL,
    price REAL NOT NULL,
    portfolioSize INTEGER NOT NULL,
    isDemo INTEGER NOT NULL,
    PRIMARY KEY (isDemo, timestamp, assetType, symbol)
  );

  CREATE TABLE IF NOT EXISTS scraped_articles (
    url TEXT PRIMARY KEY,
    fullText TEXT,
    scrapedAt TEXT
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    subscription TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_alerts_active_asset ON alerts(isActive, assetType);
  CREATE INDEX IF NOT EXISTS idx_transactions_filter ON transactions(isDemo, assetType, symbol, date);
  CREATE INDEX IF NOT EXISTS idx_portfolio_history_ts ON portfolio_history(timestamp);
  CREATE INDEX IF NOT EXISTS idx_portfolio_history_modes_ts ON portfolio_history_modes(isDemo, timestamp);
`);

if (!sqlDb.prepare("PRAGMA table_info(portfolio_history_modes)").all().some((column: any) => column.name === "source")) {
  sqlDb.exec("ALTER TABLE portfolio_history_modes ADD COLUMN source TEXT");
}

sqlDb.exec(`
  INSERT OR IGNORE INTO portfolio_history_modes (timestamp, assetType, symbol, amount, price, portfolioSize, isDemo)
  SELECT timestamp, assetType, symbol, amount, price, portfolioSize, 0 FROM portfolio_history;
  INSERT OR IGNORE INTO portfolio_tracking_modes (isDemo, startedAt)
  SELECT 0, startedAt FROM portfolio_tracking WHERE id = 1;
  INSERT OR IGNORE INTO portfolio_history_backfill_modes (isDemo, assetType, symbol, completedAt)
  SELECT 0, assetType, symbol, completedAt FROM portfolio_history_backfill;
`);

// Migracja danych z db.json (jesli istnieje)
if (fs.existsSync(DB_FILE)) {
  try {
    const data = fs.readFileSync(DB_FILE, "utf-8");
    const parsed = JSON.parse(data) as any;
    
    // Alerty aktywne
    if (parsed.alerts && parsed.alerts.length > 0) {
      const insertAlert = sqlDb.prepare(`
        INSERT OR IGNORE INTO alerts (id, symbol, targetPrice, condition, isActive, createdAt, triggeredAt, assetType, alertType, interval, indicatorPeriod, triggerValue)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      parsed.alerts.forEach((a: any) => {
        insertAlert.run(a.id, a.symbol, a.targetPrice, a.condition, a.isActive ? 1 : 0, a.createdAt, a.triggeredAt || null, a.assetType || "crypto", a.alertType || "PRICE", a.interval || "24H", a.indicatorPeriod || null, a.triggerValue || null);
      });
    }

    // Historia alertow
    if (parsed.alertsHistory && parsed.alertsHistory.length > 0) {
      const insertAlert = sqlDb.prepare(`
        INSERT OR IGNORE INTO alerts (id, symbol, targetPrice, condition, isActive, createdAt, triggeredAt, assetType, alertType, interval, indicatorPeriod, triggerValue)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      parsed.alertsHistory.forEach((a: any) => {
        insertAlert.run(a.id, a.symbol, a.targetPrice, a.condition, 0, a.createdAt, a.triggeredAt || null, a.assetType || "crypto", a.alertType || "PRICE", a.interval || "24H", a.indicatorPeriod || null, a.triggerValue || null);
      });
    }

    // Powiadomienia
    if (parsed.notifications && parsed.notifications.length > 0) {
      const insertNotif = sqlDb.prepare(`
        INSERT OR IGNORE INTO notifications (id, title, body, timestamp, type)
        VALUES (?, ?, ?, ?, ?)
      `);
      parsed.notifications.forEach((n: any) => {
        insertNotif.run(n.id, n.title, n.body, n.timestamp, n.type);
      });
    }

    // Transakcje
    if (parsed.transactions && parsed.transactions.length > 0) {
      const insertTx = sqlDb.prepare(`
        INSERT OR IGNORE INTO transactions (id, symbol, type, amount, price, fee, date, assetType, isDemo, notes, emotion)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      parsed.transactions.forEach((t: any) => {
        insertTx.run(t.id, t.symbol, t.type, t.amount, t.price, t.fee, t.date, t.assetType || "crypto", t.isDemo ? 1 : 0, t.notes || "", t.emotion || "CALM");
      });
    }

    // Zmiana nazwy pliku, aby nie przeprowadzac migracji ponownie
    fs.renameSync(DB_FILE, DB_FILE + ".old");
    console.log("[SQLITE] Dane z db.json zostaly pomyślnie przeniesione do db.sqlite");
  } catch (e: any) {
    console.error("[SQLITE] Blad migracji danych z db.json:", e.message);
  }
}

// Migracja z scraped_articles.json (jesli istnieje)
if (fs.existsSync(ARTICLES_FILE)) {
  try {
    const data = fs.readFileSync(ARTICLES_FILE, "utf-8");
    const parsed = JSON.parse(data) as any[];
    if (parsed && parsed.length > 0) {
      const insertArticle = sqlDb.prepare(`
        INSERT OR IGNORE INTO scraped_articles (url, fullText, scrapedAt)
        VALUES (?, ?, ?)
      `);
      parsed.forEach((a: any) => {
        insertArticle.run(a.url, a.fullText, a.scrapedAt);
      });
    }
    fs.renameSync(ARTICLES_FILE, ARTICLES_FILE + ".old");
    console.log("[SQLITE] Artykuly z scraped_articles.json zostaly przeniesione do db.sqlite");
  } catch (e: any) {
    console.error("[SQLITE] Blad migracji scraped_articles.json:", e.message);
  }
}

const notificationsCount = sqlDb.prepare("SELECT count(*) as count FROM notifications").get() as { count: number };
if (notificationsCount.count === 0) {
  sqlDb.prepare(`
    INSERT INTO notifications (id, title, body, timestamp, type)
    VALUES (?, ?, ?, ?, ?)
  `).run("init", "System Uruchomiony", "Monitorowanie trendów i cen krypto zostało pomyślnie aktywowane.", new Date().toISOString(), "system");
}

// Funkcje eksportowane bazy danych
export function getAlerts(): PriceAlert[] {
  const rows = sqlDb.prepare("SELECT * FROM alerts WHERE isActive = 1 ORDER BY createdAt DESC").all() as any[];
  return rows.map((r) => ({
    ...r,
    isActive: !!r.isActive,
  }));
}

export function addAlert(alert: Omit<PriceAlert, "id" | "createdAt" | "isActive">): PriceAlert {
  const newAlert: PriceAlert = {
    ...alert,
    id: Date.now().toString(),
    createdAt: new Date().toISOString(),
    isActive: true,
  };
  sqlDb.prepare(`
    INSERT INTO alerts (id, symbol, targetPrice, condition, isActive, createdAt, assetType, alertType, interval, indicatorPeriod)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newAlert.id,
    newAlert.symbol,
    newAlert.targetPrice,
    newAlert.condition,
    1,
    newAlert.createdAt,
    newAlert.assetType || "crypto",
    newAlert.alertType || "PRICE",
    newAlert.interval || "24H",
    newAlert.indicatorPeriod || null
  );
  return newAlert;
}

export function toggleAlert(id: string): PriceAlert | null {
  const row = sqlDb.prepare("SELECT * FROM alerts WHERE id = ?").get(id) as any;
  if (row) {
    const nextActive = row.isActive === 1 ? 0 : 1;
    sqlDb.prepare("UPDATE alerts SET isActive = ? WHERE id = ?").run(nextActive, id);
    return {
      ...row,
      isActive: nextActive === 1,
    };
  }
  return null;
}

export function deleteAlert(id: string): boolean {
  const result = sqlDb.prepare("DELETE FROM alerts WHERE id = ?").run(id);
  return result.changes > 0;
}

export function clearTriggeredAlerts(): PriceAlert[] {
  // SQLite przenosi wyzwolone poprzez ustawienie isActive=0 w evaluateAlerts.
  // Ta funkcja zwraca po prostu aktualne aktywne alerty.
  return getAlerts();
}

export function getAlertsHistory(): PriceAlert[] {
  const rows = sqlDb.prepare("SELECT * FROM alerts WHERE isActive = 0 ORDER BY triggeredAt DESC, createdAt DESC").all() as any[];
  return rows.map((r) => ({
    ...r,
    isActive: !!r.isActive,
  }));
}

export function clearAlertsHistory(): boolean {
  sqlDb.prepare("DELETE FROM alerts WHERE isActive = 0").run();
  return true;
}

export function getNotifications(): NotificationLog[] {
  return sqlDb.prepare("SELECT * FROM notifications ORDER BY timestamp DESC LIMIT 100").all() as any[];
}

export function addNotification(
  title: string,
  body: string,
  type: NotificationLog["type"]
): NotificationLog {
  const newLog: NotificationLog = {
    id: `custom-${Date.now()}-${Math.random()}`,
    title,
    body,
    timestamp: new Date().toISOString(),
    type,
  };
  sqlDb.prepare(`
    INSERT INTO notifications (id, title, body, timestamp, type)
    VALUES (?, ?, ?, ?, ?)
  `).run(newLog.id, newLog.title, newLog.body, newLog.timestamp, newLog.type);
  
  // Ograniczenie liczby powiadomien w bazie do 100
  const total = sqlDb.prepare("SELECT count(*) as count FROM notifications").get() as { count: number };
  if (total.count > 100) {
    sqlDb.prepare(`
      DELETE FROM notifications WHERE id NOT IN (
        SELECT id FROM notifications ORDER BY timestamp DESC LIMIT 100
      )
    `).run();
  }
  return newLog;
}

export async function evaluateAlerts(
  latestPrices: Map<string, number>,
  assetType: "crypto" | "gpw" | "eu"
): Promise<NotificationLog[]> {
  const activeAlerts = sqlDb.prepare("SELECT * FROM alerts WHERE isActive = 1 AND assetType = ?").all(assetType) as any[];
  const newNotifications: NotificationLog[] = [];

  for (const alert of activeAlerts) {
    const currentPrice = latestPrices.get(alert.symbol.toUpperCase());
    if (currentPrice === undefined || currentPrice === null) {
      continue;
    }

    const type = alert.alertType || "PRICE";
    const interval = alert.interval || "24H";
    const period = alert.indicatorPeriod || (type === "RSI" ? 14 : 200);

    let isTriggered = false;
    let triggerVal = currentPrice;

    if (type === "PRICE") {
      isTriggered =
        (alert.condition === "ABOVE" && currentPrice >= alert.targetPrice) ||
        (alert.condition === "BELOW" && currentPrice <= alert.targetPrice);
      triggerVal = currentPrice;
    } else {
      const histPrices = await getCachedPrices(alert.symbol, interval, assetType);
      
      if (histPrices.length > 1) {
        const pricesWithLive = [...histPrices, currentPrice];
        
        if (type === "RSI") {
          const rsiArr = calculateRSI(pricesWithLive, period);
          const rsiVal = pricesWithLive.length >= period + 1 ? rsiArr[rsiArr.length - 1] : null;
          if (rsiVal !== null) {
            isTriggered =
              (alert.condition === "ABOVE" && rsiVal >= alert.targetPrice) ||
              (alert.condition === "BELOW" && rsiVal <= alert.targetPrice);
            triggerVal = rsiVal;
          }
        } else if (type === "EMA") {
          const emaArr = calculateEMA(pricesWithLive, period);
          const emaVal = emaArr.length > 0 ? emaArr[emaArr.length - 1] : 0;
          if (emaVal > 0) {
            isTriggered =
              (alert.condition === "ABOVE" && currentPrice >= emaVal) ||
              (alert.condition === "BELOW" && currentPrice <= emaVal);
            triggerVal = emaVal;
          }
        }
      }
    }

    if (isTriggered) {
      const triggerTime = new Date().toISOString();
      const curSign = assetType === "gpw" ? " zł" : assetType === "eu" ? (alert.symbol.endsWith(".L") ? " £" : alert.symbol.startsWith("^") ? " pkt" : " €") : "";
      const curPref = assetType === "crypto" ? "$" : "";
      
      let alertMsg = "";
      let alertTitle = "";

      if (type === "PRICE") {
        alertTitle = `🔔 Alert Cenowy: ${alert.symbol}`;
        alertMsg = `Cena ${alert.symbol} osiągnęła poziom ${curPref}${alert.targetPrice.toLocaleString()}${curSign} (Aktualnie: ${curPref}${currentPrice.toLocaleString()}${curSign})`;
      } else if (type === "RSI") {
        alertTitle = `📈 Alert RSI: ${alert.symbol}`;
        alertMsg = `Wskaźnik RSI (${period}) dla ${alert.symbol} osiągnął ${triggerVal.toFixed(1)} (Warunek: ${alert.condition} ${alert.targetPrice} na interwale ${interval})`;
      } else if (type === "EMA") {
        alertTitle = `📉 Alert EMA: ${alert.symbol}`;
        alertMsg = `Cena ${alert.symbol} (${curPref}${currentPrice.toLocaleString()}${curSign}) przecięła linię EMA ${period} (${curPref}${triggerVal.toLocaleString(undefined, { maximumFractionDigits: 2 })}${curSign}) na interwale ${interval}`;
      }

      const notification: NotificationLog = {
        id: `alert-${Date.now()}-${Math.random()}`,
        title: alertTitle,
        body: alertMsg,
        timestamp: triggerTime,
        type: "price_alert",
      };

      newNotifications.push(notification);
      
      // Zapis powiadomienia
      sqlDb.prepare(`
        INSERT INTO notifications (id, title, body, timestamp, type)
        VALUES (?, ?, ?, ?, ?)
      `).run(notification.id, notification.title, notification.body, notification.timestamp, notification.type);

      // Aktualizacja statusu alertu
      sqlDb.prepare(`
        UPDATE alerts 
        SET isActive = 0, triggeredAt = ?, triggerValue = ? 
        WHERE id = ?
      `).run(triggerTime, parseFloat(triggerVal.toFixed(2)), alert.id);
    }
  }

  // Ograniczenie powiadomien
  const total = sqlDb.prepare("SELECT count(*) as count FROM notifications").get() as { count: number };
  if (total.count > 100) {
    sqlDb.prepare(`
      DELETE FROM notifications WHERE id NOT IN (
        SELECT id FROM notifications ORDER BY timestamp DESC LIMIT 100
      )
    `).run();
  }

  return newNotifications;
}

export function getTransactions(): Transaction[] {
  const rows = sqlDb.prepare("SELECT * FROM transactions ORDER BY date DESC").all() as any[];
  return rows.map((r) => ({
    ...r,
    isDemo: !!r.isDemo,
  }));
}

export function addTransaction(tx: Omit<Transaction, "id" | "date">): Transaction {
  return sqlDb.transaction(() => {
    const assetType = tx.assetType || "crypto";
    const normalized = normalizeTransactionInput(tx as Record<string, unknown>, {
      currentHoldingAmount: tx.type === "SELL" ? getHoldingAmount(tx.symbol, !!tx.isDemo, assetType) : undefined,
    });

    if (normalized.success === false) {
      throw new Error(normalized.error);
    }

    if (normalized.value.isDemo && normalized.value.type === "BUY") {
      const row = sqlDb.prepare(`
        SELECT COALESCE(SUM(CASE WHEN type = 'BUY' THEN -(amount * price + COALESCE(fee, 0)) ELSE amount * price - COALESCE(fee, 0) END), 0) AS cashChange
        FROM transactions WHERE isDemo = 1 AND COALESCE(assetType, 'crypto') = ?
      `).get(normalized.value.assetType) as { cashChange: number };
      const availableCash = 100000 + row.cashChange;
      const purchaseCost = normalized.value.amount * normalized.value.price + normalized.value.fee;
      if (purchaseCost > availableCash + 1e-8) {
        throw new Error("Brak wystarczających środków demo");
      }
    }

    const newTx: Transaction = {
      ...normalized.value,
      id: `tx-${Date.now()}-${Math.random()}`,
      date: new Date().toISOString(),
    };
    sqlDb.prepare(`
      INSERT INTO transactions (id, symbol, type, amount, price, fee, date, assetType, isDemo, notes, emotion)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newTx.id,
      newTx.symbol,
      newTx.type,
      newTx.amount,
      newTx.price,
      newTx.fee,
      newTx.date,
      newTx.assetType || "crypto",
      newTx.isDemo ? 1 : 0,
      newTx.notes || "",
      newTx.emotion || "CALM"
    );
    return newTx;
  })();
}

export function deleteTransaction(id: string): boolean {
  const result = sqlDb.prepare("DELETE FROM transactions WHERE id = ?").run(id);
  return result.changes > 0;
}

function getHoldingAmount(symbol: string, isDemo: boolean, assetType: "crypto" | "gpw" | "eu"): number {
  const rows = sqlDb.prepare(`
    SELECT type, amount
    FROM transactions
    WHERE UPPER(symbol) = ? AND isDemo = ? AND assetType = ?
    ORDER BY date ASC
  `).all(symbol.toUpperCase(), isDemo ? 1 : 0, assetType) as Array<{ type: string; amount: number }>;

  return rows.reduce((holding, row) => {
    if (row.type === "BUY") return holding + row.amount;
    if (row.type === "SELL") return holding - row.amount;
    return holding;
  }, 0);
}

export function clearTransactionsForSymbol(symbol: string, isDemo: boolean, assetType: "crypto" | "gpw" | "eu"): boolean {
  const result = sqlDb.prepare(`
    DELETE FROM transactions 
    WHERE UPPER(symbol) = ? AND isDemo = ? AND assetType = ?
  `).run(symbol.toUpperCase(), isDemo ? 1 : 0, assetType);
  return result.changes > 0;
}

export function getPortfolio(isDemo = false): PortfolioCoin[] {
  const holdings = new Map<string, { symbol: string; amount: number; totalCost: number; assetType: "crypto" | "gpw" | "eu" }>();

  // Przetwarzanie chronologiczne
  const rows = sqlDb.prepare("SELECT * FROM transactions WHERE isDemo = ? ORDER BY date ASC").all(isDemo ? 1 : 0) as any[];

  for (const tx of rows) {
    const assetType = tx.assetType || "crypto";
    const key = `${tx.symbol.toUpperCase()}_${assetType}`;
    
    let coin = holdings.get(key);
    if (!coin) {
      coin = { symbol: tx.symbol.toUpperCase(), amount: 0, totalCost: 0, assetType };
      holdings.set(key, coin);
    }

    if (tx.type === "BUY") {
      coin.amount += tx.amount;
      coin.totalCost += (tx.amount * tx.price) + (tx.fee || 0);
    } else if (tx.type === "SELL") {
      const prevAvgPrice = coin.amount > 0 ? (coin.totalCost / coin.amount) : 0;
      coin.amount = Math.max(0, coin.amount - tx.amount);
      coin.totalCost = coin.amount * prevAvgPrice;
    }
  }

  const result: PortfolioCoin[] = [];
  holdings.forEach((coin) => {
    if (coin.amount > 0) {
      result.push({
        symbol: coin.symbol,
        amount: coin.amount,
        averageBuyPrice: coin.amount > 0 ? parseFloat((coin.totalCost / coin.amount).toFixed(4)) : 0,
        assetType: coin.assetType,
      });
    }
  });

  return result;
}

export interface PortfolioHistoryPoint {
  timestamp: string;
  assetType: "crypto" | "gpw" | "eu";
  symbol: string;
  amount: number;
  price: number;
  portfolioSize: number;
  source?: "live" | "reconstructed" | null;
}

export function startPortfolioTracking(isDemo = false): string {
  const now = new Date().toISOString();
  sqlDb.prepare("INSERT OR IGNORE INTO portfolio_tracking_modes (isDemo, startedAt) VALUES (?, ?)").run(isDemo ? 1 : 0, now);
  return (sqlDb.prepare("SELECT startedAt FROM portfolio_tracking_modes WHERE isDemo = ?").get(isDemo ? 1 : 0) as { startedAt: string }).startedAt;
}

export function isPortfolioTrackingActive(isDemo = false): boolean {
  return !!sqlDb.prepare("SELECT 1 FROM portfolio_tracking_modes WHERE isDemo = ?").get(isDemo ? 1 : 0);
}

export function savePortfolioHistory(prices: Map<string, number>, timestamp = new Date(), isDemo = false): void {
  if (!isPortfolioTrackingActive(isDemo)) return;
  const recordedAt = timestamp.toISOString();
  const insert = sqlDb.prepare(`
    INSERT INTO portfolio_history_modes (timestamp, assetType, symbol, amount, price, portfolioSize, isDemo, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'live')
    ON CONFLICT(isDemo, timestamp, assetType, symbol)
    DO UPDATE SET amount = excluded.amount, price = excluded.price, portfolioSize = excluded.portfolioSize, source = excluded.source
  `);
  sqlDb.transaction(() => {
    const holdings = getPortfolio(isDemo);
    for (const assetType of ["crypto", "gpw", "eu"] as const) {
      const group = holdings.filter((holding) => (holding.assetType || "crypto") === assetType);
      if (isDemo) {
        const cash = getTransactions().filter((tx) => tx.isDemo && (tx.assetType || "crypto") === assetType).reduce((balance, tx) =>
          balance + (tx.type === "BUY" ? -(tx.amount * tx.price + tx.fee) : tx.amount * tx.price - tx.fee), 100000);
        insert.run(recordedAt, assetType, "__CASH__", cash, 1, group.length + 1, 1);
      }
      if (group.length === 0) {
        const last = sqlDb.prepare("SELECT symbol FROM portfolio_history_modes WHERE isDemo = ? AND assetType = ? ORDER BY timestamp DESC LIMIT 1").get(isDemo ? 1 : 0, assetType) as { symbol: string } | undefined;
        if (!isDemo && last && last.symbol !== "__EMPTY__") insert.run(recordedAt, assetType, "__EMPTY__", 0, 0, 1, 0);
        continue;
      }
      for (const holding of group) {
        const price = prices.get(`${assetType}:${holding.symbol}`);
        if (price !== undefined && Number.isFinite(price) && price > 0) {
          insert.run(recordedAt, assetType, holding.symbol, holding.amount, price, group.length + (isDemo ? 1 : 0), isDemo ? 1 : 0);
        }
      }
    }
  })();
}

export function getPortfolioHistory(isDemo = false): { startedAt: string | null; firstTransactionAt: string | null; points: PortfolioHistoryPoint[] } {
  const mode = isDemo ? 1 : 0;
  const tracking = sqlDb.prepare("SELECT startedAt FROM portfolio_tracking_modes WHERE isDemo = ?").get(mode) as { startedAt: string } | undefined;
  const firstTransaction = sqlDb.prepare("SELECT MIN(date) AS date FROM transactions WHERE isDemo = ?").get(mode) as { date: string | null };
  const points = sqlDb.prepare("SELECT timestamp, assetType, symbol, amount, price, portfolioSize, source FROM portfolio_history_modes WHERE isDemo = ? ORDER BY timestamp ASC").all(mode) as PortfolioHistoryPoint[];
  return { startedAt: tracking?.startedAt || null, firstTransactionAt: firstTransaction.date, points };
}

export function isPortfolioHistoryBackfilled(assetType: "crypto" | "gpw" | "eu", symbol: string, isDemo = false): boolean {
  return !!sqlDb.prepare("SELECT 1 FROM portfolio_history_backfill_modes WHERE isDemo = ? AND assetType = ? AND symbol = ?").get(isDemo ? 1 : 0, assetType, symbol);
}

export function saveBackfilledPortfolioHistory(assetType: "crypto" | "gpw" | "eu", symbol: string, points: PortfolioHistoryPoint[], isDemo = false): void {
  const insert = sqlDb.prepare(`
    INSERT OR IGNORE INTO portfolio_history_modes (timestamp, assetType, symbol, amount, price, portfolioSize, isDemo, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'reconstructed')
  `);
  sqlDb.transaction(() => {
    for (const point of points) insert.run(point.timestamp, point.assetType, point.symbol, point.amount, point.price, point.portfolioSize, isDemo ? 1 : 0);
    sqlDb.prepare("INSERT OR REPLACE INTO portfolio_history_backfill_modes (isDemo, assetType, symbol, completedAt) VALUES (?, ?, ?, ?)").run(isDemo ? 1 : 0, assetType, symbol, new Date().toISOString());
  })();
}

export function getScrapedArticle(url: string): string | null {
  const row = sqlDb.prepare("SELECT fullText FROM scraped_articles WHERE url = ?").get(url) as any;
  return row ? row.fullText : null;
}

export function cacheScrapedArticle(url: string, fullText: string) {
  sqlDb.prepare(`
    INSERT INTO scraped_articles (url, fullText, scrapedAt)
    VALUES (?, ?, ?)
    ON CONFLICT(url) DO UPDATE SET fullText = excluded.fullText, scrapedAt = excluded.scrapedAt
  `).run(url, fullText, new Date().toISOString());
}

export function savePushSubscription(subscription: any): PushSubscriptionRecord {
  if (!subscription?.endpoint) {
    throw new Error("Push subscription endpoint is required");
  }

  const now = new Date().toISOString();
  const existing = sqlDb.prepare("SELECT createdAt FROM push_subscriptions WHERE endpoint = ?").get(subscription.endpoint) as any;
  const createdAt = existing?.createdAt || now;

  sqlDb.prepare(`
    INSERT INTO push_subscriptions (endpoint, subscription, createdAt, updatedAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET
      subscription = excluded.subscription,
      updatedAt = excluded.updatedAt
  `).run(subscription.endpoint, JSON.stringify(subscription), createdAt, now);

  return {
    endpoint: subscription.endpoint,
    subscription,
    createdAt,
    updatedAt: now,
  };
}

export function getPushSubscriptions(): any[] {
  const rows = sqlDb.prepare("SELECT subscription FROM push_subscriptions ORDER BY updatedAt DESC").all() as any[];
  return rows
    .map((row) => {
      try {
        return JSON.parse(row.subscription);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export function deletePushSubscription(endpoint: string): boolean {
  const result = sqlDb.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);
  return result.changes > 0;
}

export function closeDatabase() {
  try {
    sqlDb.close();
  } catch (err) {
    console.error("[SQLITE] Error closing database:", err);
  }
}
