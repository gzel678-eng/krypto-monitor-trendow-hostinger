import type { PortfolioHistoryPoint } from "../types";

export interface HistoricalTransaction {
  symbol: string;
  type: "BUY" | "SELL";
  amount: number;
  price: number;
  fee?: number;
  date: string;
  assetType?: "crypto" | "gpw";
  isDemo?: boolean;
}

export interface DailyPrice { day: string; price: number }

export function reconstructDailyHistory(
  transactions: HistoricalTransaction[],
  symbol: string,
  assetType: "crypto" | "gpw",
  prices: DailyPrice[],
  through: string,
  isDemo = false,
): PortfolioHistoryPoint[] {
  const relevant = transactions.filter((tx) => !!tx.isDemo === isDemo && (tx.assetType || "crypto") === assetType);
  const own = relevant.filter((tx) => tx.symbol.toUpperCase() === symbol).sort((a, b) => a.date.localeCompare(b.date));
  if (!own.length) return [];
  const first = own[0].date.slice(0, 10);
  if (first > through) return [];
  const priceByDay = new Map(prices.map((item) => [item.day, item.price]));
  const points: PortfolioHistoryPoint[] = [];
  let amount = 0;
  let txIndex = 0;
  let lastQuote: number | null = null;
  for (let time = Date.parse(`${first}T00:00:00.000Z`); time <= Date.parse(`${through}T00:00:00.000Z`); time += 86400000) {
    const day = new Date(time).toISOString().slice(0, 10);
    let lastBuyPrice: number | null = null;
    let soldToday = false;
    while (txIndex < own.length && own[txIndex].date.slice(0, 10) <= day) {
      const tx = own[txIndex++];
      amount += tx.type === "BUY" ? tx.amount : -tx.amount;
      if (tx.type === "BUY") lastBuyPrice = tx.price;
      if (tx.type === "SELL") soldToday = true;
    }
    const quote = priceByDay.get(day);
    if (quote !== undefined) lastQuote = quote;
    if (amount <= 0 && !soldToday) continue;
    const price = amount <= 0 ? 0 : lastQuote ?? lastBuyPrice;
    if (price === null) continue;
    const dailyHoldings = new Map<string, number>();
    const soldSymbols = new Set<string>();
    for (const tx of relevant) {
      if (tx.date.slice(0, 10) > day) continue;
      const key = tx.symbol.toUpperCase();
      dailyHoldings.set(key, (dailyHoldings.get(key) || 0) + (tx.type === "BUY" ? tx.amount : -tx.amount));
      if (tx.date.slice(0, 10) === day && tx.type === "SELL") soldSymbols.add(key);
    }
    const portfolioSize = [...dailyHoldings].filter(([key, count]) => count > 0 || soldSymbols.has(key)).length + (isDemo ? 1 : 0);
    points.push({ timestamp: `${day}T23:59:59.000Z`, assetType, symbol, amount: Math.max(0, amount), price, portfolioSize });
  }
  return points;
}

export function reconstructCashHistory(
  transactions: HistoricalTransaction[],
  assetType: "crypto" | "gpw",
  through: string,
): PortfolioHistoryPoint[] {
  const relevant = transactions.filter((tx) => !!tx.isDemo && (tx.assetType || "crypto") === assetType).sort((a, b) => a.date.localeCompare(b.date));
  if (!relevant.length) return [];
  const first = relevant[0].date.slice(0, 10);
  const points: PortfolioHistoryPoint[] = [];
  let cash = 100000;
  let txIndex = 0;
  const holdings = new Map<string, number>();
  for (let time = Date.parse(`${first}T00:00:00.000Z`); time <= Date.parse(`${through}T00:00:00.000Z`); time += 86400000) {
    const day = new Date(time).toISOString().slice(0, 10);
    const soldToday = new Set<string>();
    while (txIndex < relevant.length && relevant[txIndex].date.slice(0, 10) <= day) {
      const tx = relevant[txIndex++];
      cash += tx.type === "BUY" ? -(tx.amount * tx.price + (tx.fee || 0)) : tx.amount * tx.price - (tx.fee || 0);
      const key = tx.symbol.toUpperCase();
      holdings.set(key, (holdings.get(key) || 0) + (tx.type === "BUY" ? tx.amount : -tx.amount));
      if (tx.type === "SELL") soldToday.add(key);
    }
    const portfolioSize = [...holdings].filter(([key, amount]) => amount > 0 || soldToday.has(key)).length + 1;
    points.push({ timestamp: `${day}T23:59:59.000Z`, assetType, symbol: "__CASH__", amount: cash, price: 1, portfolioSize });
  }
  return points;
}
