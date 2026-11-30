import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AreaSeries, createChart } from "lightweight-charts";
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
  const [hoverPoint, setHoverPoint] = useState<{ timestamp: number; value: number } | null>(null);
  const chartContainerRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => points.filter((point) => point.assetType === assetType), [points, assetType]);
  const symbols = useMemo(() => [...new Set(filtered.filter((point) => point.symbol !== "__EMPTY__" && point.symbol !== "__CASH__").map((point) => point.symbol))].sort(), [filtered]);
  const activeSymbol = selectedSymbol && symbols.includes(selectedSymbol) ? selectedSymbol : null;
  const series = useMemo(() => buildPortfolioHistorySeries(filtered, assetType, activeSymbol, currency, usdPlnRate), [filtered, activeSymbol, assetType, currency, usdPlnRate]);

  const first = series[0];
  const last = series[series.length - 1];
  const delta = first && last ? last.value - first.value : 0;
  const deltaPercent = first?.value ? (delta / first.value) * 100 : 0;

  const chartSeriesData = useMemo(() => {
    if (!series.length) return [];
    return series
      .map((point) => ({
        time: Math.floor(new Date(point.timestamp).getTime() / 1000),
        value: point.value,
      }))
      .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value))
      .sort((a, b) => a.time - b.time)
      .filter((p, idx, arr) => idx === 0 || p.time > arr[idx - 1].time);
  }, [series]);

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!startedAt || !container || chartSeriesData.length === 0) return;

    const isPositive = delta >= 0;
    const lineColor = isPositive ? "#34d399" : "#fb7185";
    const topColor = isPositive ? "rgba(52, 211, 153, 0.28)" : "rgba(251, 113, 133, 0.28)";
    const bottomColor = isPositive ? "rgba(52, 211, 153, 0.0)" : "rgba(251, 113, 133, 0.0)";

    const chart = createChart(container, {
      width: container.clientWidth || 400,
      height: 140,
      layout: {
        background: { color: "transparent" },
        textColor: "#94a3b8",
      },
      grid: {
        vertLines: { color: "rgba(30, 41, 59, 0.25)" },
        horzLines: { color: "rgba(30, 41, 59, 0.25)" },
      },
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderVisible: false,
      },
      rightPriceScale: {
        borderVisible: false,
      },
    });

    const areaSeries = chart.addSeries(AreaSeries, {
      lineColor,
      topColor,
      bottomColor,
      lineWidth: 2,
    });

    areaSeries.setData(chartSeriesData as any);
    chart.timeScale().fitContent();

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHoverPoint(null);
        return;
      }
      const dataPoint = param.seriesData.get(areaSeries) as { value?: number } | undefined;
      if (dataPoint && typeof dataPoint.value === "number" && typeof param.time === "number") {
        setHoverPoint({ timestamp: param.time * 1000, value: dataPoint.value });
      } else {
        setHoverPoint(null);
      }
    });

    const handleResize = () => {
      if (container.clientWidth > 0) {
        chart.resize(container.clientWidth, 140);
      }
    };

    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => handleResize())
      : null;
    resizeObserver?.observe(container);
    window.addEventListener("resize", handleResize);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", handleResize);
      setHoverPoint(null);
      chart.remove();
    };
  }, [startedAt, chartSeriesData, delta]);

  if (!startedAt) return null;

  const formatValue = (value: number) => `${currency === "USD" ? "$" : ""}${value.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency === "PLN" ? " zł" : ""}`;
  const formatDate = (date: string | number) => new Date(date).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" });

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
      {chartSeriesData.length ? (
        <>
          <div
            ref={chartContainerRef}
            role="img"
            aria-label={`Wykres wartości: ${activeSymbol || "cały portfel"}`}
            className="w-full h-[140px]"
          />
          <div className="flex justify-between text-[10px] text-slate-500 font-mono">
            {hoverPoint ? (
              <span className="text-cyan-300">Podgląd: {formatDate(hoverPoint.timestamp)} · {formatValue(hoverPoint.value)}</span>
            ) : (
              <>
                <span>{formatDate(first.timestamp)} · {formatValue(first.value)}</span>
                <span>{formatDate(last.timestamp)} · {formatValue(last.value)}</span>
              </>
            )}
          </div>
          <div className="text-[10px] text-slate-500">Zmiana wartości obejmuje także zakup i sprzedaż jednostek. Przeliczenie walut używa bieżącego kursu USD/PLN.</div>
        </>
      ) : <div className="py-5 text-center text-xs text-slate-500">{backfillRunning ? "Pobieranie wcześniejszych notowań…" : "Brak dostępnych notowań dla wybranego widoku."}</div>}
    </div>
  );
});
