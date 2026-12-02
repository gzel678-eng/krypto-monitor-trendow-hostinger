import type { Transaction } from "../types";

type Valuation = { timestamp: string; value: number };
export type PortfolioChartRange = "all" | 30 | 90 | 365;

export function getPortfolioChartRange(points: Valuation[], range: PortfolioChartRange): Valuation[] {
  const last = points.at(-1);
  if (!last || range === "all") return points;
  const cutoff = Date.parse(last.timestamp) - range * 86_400_000;
  return points.filter(point => Date.parse(point.timestamp) >= cutoff);
}

export function getPortfolioChartCost(points: Valuation[], transactions: Transaction[], factor: number): Valuation[] {
  const ordered = [...transactions].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  let index = 0;
  let amount = 0;
  let cost = 0;
  return points.map(({ timestamp }) => {
    while (index < ordered.length && Date.parse(ordered[index].date) <= Date.parse(timestamp)) {
      const tx = ordered[index++];
      if (tx.type === "BUY") {
        amount += tx.amount;
        cost += tx.amount * tx.price + (tx.fee || 0);
      } else if (amount > 0) {
        const remaining = Math.max(0, amount - tx.amount);
        cost *= remaining / amount;
        amount = remaining;
      }
    }
    return { timestamp, value: cost * factor };
  });
}
