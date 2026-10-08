import { memo, useMemo, useState } from "react";
import type { PortfolioHistoryPoint } from "../types";
import { buildPortfolioHistorySeries } from "../utils/portfolioHistory";

interface Props {
  points: PortfolioHistoryPoint[];
  startedAt: string | null;
  firstTransactionAt: string | null;
  backfillRunning: boolean;
  backfillErrors: string[];
  assetType: "crypto" | "gpw";
  currency: "PLN" | "USD";
  usdPlnRate: number;
}

export const PortfolioHistory = memo(function PortfolioHistory({ points, startedAt, firstTransactionAt, backfillRunning, backfillErrors, assetType, currency, usdPlnRate }: Props) {
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const filtered = useMemo(() => points.filter((point) => point.assetType === assetType), [points, assetType]);
  const symbols = useMemo(() => [...new Set(filtered.filter((point) => point.symbol !== "__EMPTY__" && point.symbol !== "__CASH__").map((point) => point.symbol))].sort(), [filtered]);
  const activeSymbol = selectedSymbol && symbols.includes(selectedSymbol) ? selectedSymbol : null;
  const series = useMemo(() => buildPortfolioHistorySeries(filtered, assetType, activeSymbol, currency, usdPlnRate), [filtered, activeSymbol, assetType, currency, usdPlnRate]);

  if (!startedAt) return null;

  const first = series[0];
  const last = series[series.length - 1];
  const delta = first && last ? last.value - first.value : 0;
  const deltaPercent = first?.value ? (delta / first.value) * 100 : 0;
  const min = series.reduce((value, point) => Math.min(value, point.value), Infinity);
  const max = series.reduce((value, point) => Math.max(value, point.value), -Infinity);
  const spread = max - min || Math.max(max * 0.02, 1);
  const chartSeries = series.length > 600 ? Array.from({ length: 600 }, (_, index) => series[Math.round(index * (series.length - 1) / 599)]) : series;
  const chartPoints = chartSeries.map((point, index) => `${20 + index * 560 / Math.max(chartSeries.length - 1, 1)},${115 - (point.value - min) * 90 / spread}`).join(" ");
  const formatValue = (value: number) => `${currency === "USD" ? "$" : ""}${value.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency === "PLN" ? " zł" : ""}`;
  const formatDate = (date: string) => new Date(date).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" });

  return (
    <div className="bg-slate-950/80 p-3 border border-slate-850 rounded-xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-slate-200">Historia zmian wartości</div>
          <div className="text-[10px] text-slate-500">{firstTransactionAt ? `Pierwsza transakcja: ${formatDate(firstTransactionAt)}` : `Śledzenie od ${formatDate(startedAt)}`}</div>
        </div>
        {last && <div className={`text-xs font-mono font-bold ${delta >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{delta >= 0 ? "+" : ""}{formatValue(delta)} ({deltaPercent >= 0 ? "+" : ""}{deltaPercent.toFixed(2)}%)</div>}
      </div>
      {backfillRunning && <div className="text-[10px] text-cyan-300">Uzupełnianie wcześniejszych wycen z danych historycznych…</div>}
      {backfillErrors.length > 0 && <div className="text-[10px] text-amber-400">Nie udało się uzupełnić: {backfillErrors.join(", ")}. Ponowna próba nastąpi po otwarciu portfela.</div>}
      <div className="flex gap-1 overflow-x-auto pb-1">
        <button type="button" onClick={() => setSelectedSymbol(null)} className={`px-2 py-1 rounded text-[10px] font-mono whitespace-nowrap ${!activeSymbol ? "bg-cyan-950 text-cyan-300" : "bg-slate-900 text-slate-400"}`}>Cały portfel</button>
        {symbols.map((symbol) => <button key={symbol} type="button" onClick={() => setSelectedSymbol(symbol)} className={`px-2 py-1 rounded text-[10px] font-mono whitespace-nowrap ${activeSymbol === symbol ? "bg-cyan-950 text-cyan-300" : "bg-slate-900 text-slate-400"}`}>{symbol}</button>)}
      </div>
      {series.length ? (
        <>
          <svg viewBox="0 0 600 130" role="img" aria-label={`Wykres wartości: ${activeSymbol || "cały portfel"}`} className="w-full h-32">
            <line x1="20" y1="115" x2="580" y2="115" stroke="#334155" strokeWidth="1" />
            <polyline points={chartPoints} fill="none" stroke={delta >= 0 ? "#34d399" : "#fb7185"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="flex justify-between text-[10px] text-slate-500 font-mono"><span>{formatDate(first.timestamp)} · {formatValue(first.value)}</span><span>{formatDate(last.timestamp)} · {formatValue(last.value)}</span></div>
          <div className="text-[10px] text-slate-500">Zmiana wartości obejmuje także zakup i sprzedaż jednostek. Przeliczenie walut używa bieżącego kursu USD/PLN.</div>
        </>
      ) : <div className="py-5 text-center text-xs text-slate-500">{backfillRunning ? "Pobieranie wcześniejszych notowań…" : "Brak dostępnych notowań dla wybranego widoku."}</div>}
    </div>
  );
});
