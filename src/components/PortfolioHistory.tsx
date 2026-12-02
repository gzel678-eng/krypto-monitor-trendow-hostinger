import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AreaSeries, LineSeries, LineType, createChart, createSeriesMarkers, type SeriesMarker, type UTCTimestamp } from "lightweight-charts";
import type { PortfolioHistoryPoint, AssetType, Transaction } from "../types";
import { buildPortfolioHistorySeries } from "../utils/portfolioHistory";
import { getPortfolioChartCost, getPortfolioChartRange, type PortfolioChartRange } from "../utils/portfolioChart";
import { RealPortfolioAnalytics } from "./RealPortfolioAnalytics";

const ranges = [[30, "1M"], [90, "3M"], [365, "1R"], ["all", "Całość"]] as const;

interface Props {
  points: PortfolioHistoryPoint[];
  startedAt: string | null;
  firstTransactionAt: string | null;
  backfillRunning: boolean;
  backfillErrors: string[];
  assetType: AssetType;
  currency: "PLN" | "USD";
  usdPlnRate: number;
  isDemo: boolean;
  transactions: Transaction[];
}

export const PortfolioHistory = memo(function PortfolioHistory(props: Props) {
  return props.isDemo ? <DemoPortfolioHistory {...props} /> : <RealPortfolioAnalytics {...props} />;
});

const DemoPortfolioHistory = memo(function DemoPortfolioHistory({ points, startedAt, firstTransactionAt, backfillRunning, backfillErrors, assetType, currency, usdPlnRate, isDemo, transactions }: Props) {
  const [range, setRange] = useState<PortfolioChartRange>("all");
  const [hoverTrade, setHoverTrade] = useState<Transaction | null>(null);
  const height = isDemo ? 140 : 300;
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [hoverPoint, setHoverPoint] = useState<{ timestamp: number; value: number } | null>(null);
  const chartContainerRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => points.filter((point) => point.assetType === assetType), [points, assetType]);
  const marketTrades = useMemo(() => isDemo ? [] : transactions.filter(tx => !tx.isDemo && (tx.assetType || "crypto") === assetType), [isDemo, transactions, assetType]);
  const symbols = useMemo(() => [...new Set([...filtered.map(point => point.symbol), ...marketTrades.map(tx => tx.symbol.toUpperCase())])].filter(symbol => symbol !== "__EMPTY__" && symbol !== "__CASH__").sort(), [filtered, marketTrades]);
  const activeSymbol = selectedSymbol && symbols.includes(selectedSymbol) ? selectedSymbol : null;
  const trades = useMemo(() => marketTrades.filter(tx => !activeSymbol || tx.symbol.toUpperCase() === activeSymbol), [marketTrades, activeSymbol]);
  const firstTrade = trades.reduce<string | null>((earliest, tx) => (activeSymbol && tx.type !== "BUY") || (earliest && Date.parse(earliest) <= Date.parse(tx.date)) ? earliest : tx.date, null);
  const history = useMemo(() => buildPortfolioHistorySeries(filtered, assetType, activeSymbol, currency, usdPlnRate), [filtered, activeSymbol, assetType, currency, usdPlnRate]);
  const series = useMemo(() => getPortfolioChartRange(history, isDemo ? "all" : range), [history, isDemo, range]);
  const cost = useMemo(() => {
    const rate = usdPlnRate > 0 && Number.isFinite(usdPlnRate) ? usdPlnRate : 1;
    const factor = assetType === "crypto" && currency === "PLN" ? rate : assetType === "gpw" && currency === "USD" ? 1 / rate : 1;
    return activeSymbol && trades.length ? getPortfolioChartCost(series, trades, factor) : [];
  }, [series, trades, activeSymbol, assetType, currency, usdPlnRate]);
  const extremes = series.reduce((acc, point) => ({ min: Math.min(acc.min, point.value), max: Math.max(acc.max, point.value) }), { min: Infinity, max: -Infinity });

  const first = series[0];
  const last = series[series.length - 1];
  const delta = first && last ? last.value - first.value : 0;
  const deltaPercent = first?.value ? (delta / first.value) * 100 : 0;

  const chartSeriesData = useMemo(() => {
    if (!series.length) return [];
    return series
      .map((point) => ({
        time: Math.floor(Date.parse(point.timestamp) / 1000) as UTCTimestamp,
        value: point.value,
      }))
      .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value))
      .sort((a, b) => a.time - b.time)
      .filter((p, idx, arr) => idx === 0 || p.time > arr[idx - 1].time);
  }, [series]);

  useEffect(() => {
    const container = chartContainerRef.current;
    if ((isDemo && !startedAt) || !container || chartSeriesData.length === 0) return;

    const isPositive = delta >= 0;
    const lineColor = isPositive ? "#34d399" : "#fb7185";
    const topColor = isPositive ? "rgba(52, 211, 153, 0.28)" : "rgba(251, 113, 133, 0.28)";
    const bottomColor = isPositive ? "rgba(52, 211, 153, 0.0)" : "rgba(251, 113, 133, 0.0)";

    const chart = createChart(container, {
      width: container.clientWidth || 400,
      height,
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

    areaSeries.setData(chartSeriesData);
    if (cost.length) {
      const costSeries = chart.addSeries(LineSeries, { color: "#fbbf24", lineWidth: 2, lineType: LineType.WithSteps, priceLineVisible: false });
      costSeries.setData(cost.map(point => ({ time: Math.floor(Date.parse(point.timestamp) / 1000) as UTCTimestamp, value: point.value })).filter((point, index, data) => index === 0 || point.time > data[index - 1].time));
    }
    const byId = new Map<string, Transaction>();
    const markers: SeriesMarker<UTCTimestamp>[] = [];
    const firstVisible = Date.parse(series[0].timestamp);
    for (const tx of trades) {
      const time = Math.floor(Date.parse(tx.date) / 1000);
      if (range !== "all" && Date.parse(tx.date) < firstVisible) continue;
      if (time < chartSeriesData[0].time && tx.date.slice(0, 10) !== series[0].timestamp.slice(0, 10)) continue;
      let low = 0;
      let high = chartSeriesData.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (chartSeriesData[mid].time < time) low = mid + 1;
        else high = mid;
      }
      const point = chartSeriesData[low];
      if (!point) continue;
      const buy = tx.type === "BUY";
      byId.set(tx.id, tx);
      markers.push({ id: tx.id, time: point.time, position: buy ? "belowBar" : "aboveBar", shape: buy ? "arrowUp" : "arrowDown", color: buy ? "#34d399" : "#fb7185" });
    }
    if (markers.length) createSeriesMarkers(areaSeries, markers.sort((a, b) => a.time - b.time));
    chart.timeScale().fitContent();

    chart.subscribeCrosshairMove((param) => {
      setHoverTrade(typeof param.hoveredObjectId === "string" ? byId.get(param.hoveredObjectId) ?? null : null);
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
        chart.resize(container.clientWidth, height);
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
      setHoverTrade(null);
      chart.remove();
    };
  }, [startedAt, chartSeriesData, delta, cost, trades, series, range, isDemo, height]);

  if (!startedAt && (isDemo || !firstTrade)) return null;

  const formatValue = (value: number) => `${currency === "USD" ? "$" : ""}${value.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency === "PLN" ? " zł" : ""}`;
  const formatDate = (date: string | number) => new Date(date).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" });

  return (
    <div className="bg-slate-950/80 p-3 border border-slate-850 rounded-xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-slate-200">Historia zmian wartości</div>
          <div className="text-[10px] text-slate-500">{isDemo ? (firstTransactionAt ? `Pierwsza transakcja: ${formatDate(firstTransactionAt)}` : `Śledzenie od ${formatDate(startedAt!)}`) : firstTrade ? `${activeSymbol ? "Pierwszy zakup" : "Pierwsza transakcja na rynku"}: ${formatDate(firstTrade)}` : "Brak zapisanych transakcji na rynku"}</div>
        </div>
        {last && <div className={`text-xs font-mono font-bold ${delta >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{delta >= 0 ? "+" : ""}{formatValue(delta)} ({deltaPercent >= 0 ? "+" : ""}{deltaPercent.toFixed(2)}%)</div>}
      </div>
      {backfillRunning && <div className="text-[10px] text-cyan-300">Uzupełnianie wcześniejszych wycen z danych historycznych…</div>}
      {backfillErrors.length > 0 && <div className="text-[10px] text-amber-400">Nie udało się uzupełnić: {backfillErrors.join(", ")}. Ponowna próba nastąpi po otwarciu portfela.</div>}
      <div className="flex gap-1 overflow-x-auto pb-1">
        <button type="button" onClick={() => { setSelectedSymbol(null); setRange("all"); }} className={`px-2 py-1 rounded text-[10px] font-mono whitespace-nowrap ${!activeSymbol ? "bg-cyan-950 text-cyan-300" : "bg-slate-900 text-slate-400"}`}>{isDemo ? "Cały portfel" : "Portfel na tym rynku"}</button>
        {symbols.map((symbol) => <button key={symbol} type="button" onClick={() => { setSelectedSymbol(symbol); setRange("all"); }} className={`px-2 py-1 rounded text-[10px] font-mono whitespace-nowrap ${activeSymbol === symbol ? "bg-cyan-950 text-cyan-300" : "bg-slate-900 text-slate-400"}`}>{symbol}</button>)}
      </div>
      {!isDemo && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {ranges.map(([value, label]) => <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)} className={`rounded px-2 py-1 ${range === value ? "bg-cyan-950 text-cyan-300" : "bg-slate-900 text-slate-400"}`}>{label}</button>)}
          {history[0] && <span className="text-slate-400">Pierwsza dostępna wycena: {formatDate(history[0].timestamp)}</span>}
        </div>
      )}
      {chartSeriesData.length ? (
        <>
          <div
            ref={chartContainerRef}
            role="img"
            aria-label={`Wykres wartości: ${activeSymbol || "cały portfel"}`}
            className="w-full"
            style={{ height }}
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
          {!isDemo && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
            <span>Min. {formatValue(extremes.min)}</span><span>Maks. {formatValue(extremes.max)}</span><span>Ostatnia {formatValue(last.value)}</span>
            {!!cost.length && <span className="text-amber-300">Żółta linia: koszt nabycia pozostałych jednostek</span>}
            {!!trades.length && <span>↑ Kupno · ↓ Sprzedaż (przy najbliższej późniejszej wycenie)</span>}
          </div>}
          {hoverTrade && <div className="text-xs text-cyan-300">{hoverTrade.type === "BUY" ? "Kupno" : "Sprzedaż"} {hoverTrade.symbol} · {formatDate(hoverTrade.date)} · {hoverTrade.amount.toLocaleString("pl-PL")} × {hoverTrade.price.toLocaleString("pl-PL", { maximumFractionDigits: 8 })} {assetType === "crypto" ? "USD" : assetType === "gpw" ? "PLN" : "(waluta transakcji)"}</div>}
          <div className="text-[10px] text-slate-500">Zmiana wartości obejmuje także zakup i sprzedaż jednostek. Przeliczenie walut używa bieżącego kursu USD/PLN.</div>
        </>
      ) : <div className="py-5 text-center text-xs text-slate-500">{backfillRunning ? "Pobieranie wcześniejszych notowań…" : "Brak dostępnych notowań dla wybranego widoku."}</div>}
    </div>
  );
});
