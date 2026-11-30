import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AreaSeries, createChart, HistogramSeries } from "lightweight-charts";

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
  const [hoverInfo, setHoverInfo] = useState<{ time: number; price: number } | null>(null);

  const seriesData = useMemo(() => {
    if (!prices || prices.length < 2) return [];
    const nowSecs = Math.round(Date.now() / 1000);
    const step = interval === "1H" ? 300 : interval === "4H" ? 900 : interval === "1W" ? 14400 : 3600;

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
    if (!container || seriesData.length < 2) return;

    const refPrice = seriesData[seriesData.length - 1]?.value || 1;
    const absRef = Math.abs(refPrice);
    const priceFormat =
      absRef > 0 && absRef < 0.0001
        ? { type: "price" as const, precision: 8, minMove: 0.00000001 }
        : absRef > 0 && absRef < 0.01
          ? { type: "price" as const, precision: 6, minMove: 0.000001 }
          : absRef > 0 && absRef < 1
            ? { type: "price" as const, precision: 4, minMove: 0.0001 }
            : { type: "price" as const, precision: 2, minMove: 0.01 };

    const isGreen = chartColor.toLowerCase().includes("10b981") || chartColor.toLowerCase().includes("34d399");
    const topColor = isGreen ? "rgba(16, 185, 129, 0.25)" : "rgba(244, 63, 94, 0.25)";
    const bottomColor = isGreen ? "rgba(16, 185, 129, 0.0)" : "rgba(244, 63, 94, 0.0)";

    const chart = createChart(container, {
      width: container.clientWidth || 600,
      height: 155,
      layout: {
        background: { color: "transparent" },
        textColor: "#94a3b8",
      },
      grid: {
        vertLines: { color: "rgba(30, 41, 59, 0.2)" },
        horzLines: { color: "rgba(30, 41, 59, 0.2)" },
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
      lineColor: chartColor,
      topColor,
      bottomColor,
      lineWidth: 2,
      priceFormat,
    });
    areaSeries.setData(seriesData.map((p) => ({ time: p.time as any, value: p.value })));

    if (seriesData.some((p) => p.volume > 0)) {
      const volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: "volume" },
        priceScaleId: "",
      });
      volumeSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.78, bottom: 0 },
      });
      volumeSeries.setData(
        seriesData.map((p) => ({
          time: p.time as any,
          value: p.volume,
          color: p.isUp ? "rgba(16, 185, 129, 0.25)" : "rgba(239, 68, 68, 0.25)",
        }))
      );
    }

    chart.timeScale().fitContent();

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

    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => handleResize())
      : null;
    resizeObserver?.observe(container);
    window.addEventListener("resize", handleResize);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", handleResize);
      setHoverInfo(null);
      chart.remove();
    };
  }, [seriesData, chartColor]);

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
      <div ref={containerRef} className="w-full h-[155px]" />
    </div>
  );
});
