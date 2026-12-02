import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AreaSeries, createChart, HistogramSeries, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { getMainChartUpdateStart, type MainChartPoint } from "../utils/mainChartUpdate";
import { THEME_CHANGE_EVENT, getThemeDefinition, type ThemeDefinition } from "../utils/themes";

interface MainPriceChartProps {
  prices: number[];
  volumes?: number[];
  timestamps?: number[];
  chartColor: string;
  interval: string;
  currencyPrefix?: string;
  currencySuffix?: string;
}

export const MainPriceChart = memo(function MainPriceChart({
  prices,
  volumes = [],
  timestamps = [],
  chartColor,
  interval,
  currencyPrefix = "",
  currencySuffix = "",
}: MainPriceChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<{ chart: IChartApi; area: ISeriesApi<"Area">; volume: ISeriesApi<"Histogram"> } | null>(null);
  const previousData = useRef<MainChartPoint[]>([]);
  const [awayFromLive, setAwayFromLive] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{ time: number; price: number } | null>(null);

  const seriesData = useMemo(() => {
    if (!prices || prices.length < 2) return [];
    const step = interval === "1H" ? 300 : interval === "4H" ? 900 : interval === "1W" ? 14400 : 3600;
    const nowSecs = Math.floor(Date.now() / 1000 / step) * step;

    return prices
      .map((price, idx) => {
        const time = timestamps[idx] || nowSecs - (prices.length - 1 - idx) * step;
        const prevPrice = prices[idx - 1] ?? price;
        return {
          time,
          value: price,
          volume: volumes[idx] || 0,
          isUp: price >= prevPrice,
        };
      })
      .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value))
      .sort((a, b) => a.time - b.time)
      .filter((p, idx, arr) => idx === 0 || p.time > arr[idx - 1].time);
  }, [prices, volumes, timestamps, interval]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const themeChart = getThemeDefinition().chart;
    const chart = createChart(container, {
      width: container.clientWidth || 600,
      height: 155,
      layout: {
        background: { color: "transparent" },
        textColor: themeChart.textColor,
      },
      grid: {
        vertLines: { color: themeChart.gridColor },
        horzLines: { color: themeChart.gridColor },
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

    const areaSeries = chart.addSeries(AreaSeries, { lineWidth: 2 });
    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
      visible: false,
    });
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } });
    chartRef.current = { chart, area: areaSeries, volume: volumeSeries };

    const timeScale = chart.timeScale();
    timeScale.subscribeVisibleLogicalRangeChange((range) => {
      setAwayFromLive(range !== null && timeScale.scrollPosition() < -0.5);
    });

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHoverInfo(null);
        return;
      }
      const point = param.seriesData.get(areaSeries) as { value?: number } | undefined;
      if (point && typeof point.value === "number" && typeof param.time === "number") {
        setHoverInfo({ time: param.time * 1000, price: point.value });
      } else {
        setHoverInfo(null);
      }
    });

    const handleResize = () => {
      if (container.clientWidth > 0) {
        chart.resize(container.clientWidth, 155);
      }
    };

    const handleThemeChange = (event: Event) => {
      const nextTheme = (event as CustomEvent<ThemeDefinition>).detail ?? getThemeDefinition();
      chart.applyOptions({
        layout: { textColor: nextTheme.chart.textColor },
        grid: {
          vertLines: { color: nextTheme.chart.gridColor },
          horzLines: { color: nextTheme.chart.gridColor },
        },
      });
    };

    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => handleResize())
      : null;
    resizeObserver?.observe(container);
    window.addEventListener("resize", handleResize);
    window.addEventListener(THEME_CHANGE_EVENT, handleThemeChange);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeChange);
      chartRef.current = null;
      previousData.current = [];
      chart.remove();
    };
  }, []);

  const absRef = Math.abs(seriesData.at(-1)?.value || 1);
  const precision = absRef < 0.0001 ? 8 : absRef < 0.01 ? 6 : absRef < 1 ? 4 : 2;

  useEffect(() => {
    const isGreen = /10b981|34d399/i.test(chartColor);
    chartRef.current?.area.applyOptions({
      lineColor: chartColor,
      topColor: isGreen ? "rgba(16, 185, 129, 0.25)" : "rgba(244, 63, 94, 0.25)",
      bottomColor: isGreen ? "rgba(16, 185, 129, 0)" : "rgba(244, 63, 94, 0)",
      priceFormat: { type: "price", precision, minMove: 10 ** -precision },
    });
  }, [chartColor, precision]);

  useEffect(() => {
    if (!chartRef.current) return;
    const { chart, area, volume } = chartRef.current;
    const previous = previousData.current;
    const start = getMainChartUpdateStart(previous, seriesData);
    if (start === seriesData.length) return;

    const timeScale = chart.timeScale();
    const away = timeScale.scrollPosition() < -0.5;
    timeScale.applyOptions({ shiftVisibleRangeOnNewBar: !away });
    const asPrice = (p: MainChartPoint) => ({ time: p.time as UTCTimestamp, value: p.value });
    const asVolume = (p: MainChartPoint) => ({
      time: p.time as UTCTimestamp,
      value: p.volume,
      color: p.isUp ? "rgba(16, 185, 129, 0.25)" : "rgba(239, 68, 68, 0.25)",
    });

    volume.applyOptions({ visible: seriesData.some((p) => p.volume > 0) });
    if (start === null) {
      const range = away ? timeScale.getVisibleRange() : null;
      area.setData(seriesData.map(asPrice));
      volume.setData(seriesData.map(asVolume));
      if (!previous.length) timeScale.fitContent();
      else if (range && seriesData.length > 1) timeScale.setVisibleRange(range);
    } else {
      for (let i = start; i < seriesData.length; i++) {
        area.update(asPrice(seriesData[i]));
        volume.update(asVolume(seriesData[i]));
      }
    }
    previousData.current = seriesData;
  }, [seriesData]);

  return (
    <div className="relative w-full">
      {hoverInfo && (
        <div className="absolute top-1 left-2 z-10 px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700/80 text-[10px] font-mono text-cyan-300 pointer-events-none">
          {new Date(hoverInfo.time).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" })} ·{" "}
          {currencyPrefix}
          {hoverInfo.price.toLocaleString("pl-PL", { maximumFractionDigits: hoverInfo.price < 0.01 ? 8 : 2 })}
          {currencySuffix}
        </div>
      )}
      {awayFromLive && (
        <button
          type="button"
          className="absolute right-16 top-1 z-10 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-cyan-300 focus-visible:outline focus-visible:outline-cyan-300"
          onClick={() => chartRef.current?.chart.timeScale().scrollToRealTime()}
        >
          Wróć do teraz
        </button>
      )}
      <div ref={containerRef} className="w-full h-[155px]" />
    </div>
  );
});
