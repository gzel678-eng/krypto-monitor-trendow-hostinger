import type { Transaction } from "../types";

export const benchmarks = { crypto: "BTC", gpw: "WIG20", eu: "EUROSTOXX50" } as const;
export const utcDay = (timestamp: string) => new Date(timestamp).toISOString().slice(0, 10);
export const hasMissingCryptoDay = (a: string, b: string) => Date.parse(utcDay(b)) - Date.parse(utcDay(a)) > 86_400_000;

export function buildTradeLedger(trades: Transaction[]) {
  const positions = new Map<string, number>();
  return [...trades].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).map(tx => {
    const symbol = tx.symbol.toUpperCase();
    const amount = Math.max(0, (positions.get(symbol) ?? 0) + (tx.type === "BUY" ? tx.amount : -tx.amount));
    positions.set(symbol, amount);
    const capital = tx.amount * tx.price;
    return { ...tx, positionAfter: amount, flow: tx.type === "BUY" ? capital + (tx.fee || 0) : -capital + (tx.fee || 0) };
  });
}

export function analyzeInvestment<T extends { timestamp: string; value: number }>(points: T[], trades: Transaction[], factor = 1) {
  const ledger = buildTradeLedger(trades);
  let index = 0;
  let netInvested = 0;
  let growth: number | null = 1;
  return points.map((point, i) => {
    const previous = points[i - 1];
    let inflows = 0;
    let outflows = 0;
    while (index < ledger.length && Date.parse(ledger[index].date) <= Date.parse(point.timestamp)) {
      const flow = ledger[index++].flow * factor;
      netInvested += flow;
      if (flow >= 0) inflows += flow;
      else outflows -= flow;
    }
    if (!i && point.value <= 0) growth = null;
    if (previous && growth !== null) {
      const denominator = previous.value + inflows;
      growth = denominator > 0 ? growth * ((point.value + outflows) / denominator) : point.value === 0 ? growth : null;
    }
    return { ...point, profit: point.value - netInvested, growth };
  });
}

export function alignBenchmark<T extends { timestamp: string; growth: number | null }>(points: T[], prices: { day: string; price: number }[]) {
  const byDay = new Map(prices.filter(p => p.price > 0 && Number.isFinite(p.price)).map(p => [p.day, p.price]));
  let baseGrowth = 0;
  let basePrice = 0;
  return points.flatMap(point => {
    const price = byDay.get(utcDay(point.timestamp));
    if (!price || point.growth === null) return [];
    if (!basePrice) {
      if (point.growth <= 0) return [];
      baseGrowth = point.growth;
      basePrice = price;
    }
    return [{ timestamp: point.timestamp, strategy: 100 * (point.growth / baseGrowth - 1), benchmark: 100 * (price / basePrice - 1) }];
  });
}
