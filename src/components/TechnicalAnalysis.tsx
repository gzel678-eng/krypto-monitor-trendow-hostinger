import React, { useState, useEffect } from "react";
import { createChart, CandlestickSeries, LineSeries, AreaSeries, HistogramSeries, PriceScaleMode } from "lightweight-charts";
import ReactMarkdown from "react-markdown";
import { CryptoData, PortfolioCoin } from "../types";
import { Brain, Sparkles, ShieldCheck, AlertCircle, Loader2, Calendar, Clock, RotateCcw, HelpCircle, Plus, Trash2, MessageSquare, ZoomIn, ZoomOut, Maximize2, Camera, Maximize, Minimize, Crosshair } from "lucide-react";
import { AnalysisChatModal } from "./AnalysisChatModal";
import { AssetIcon } from "./AssetIcon";
import { fetchHistoricalCached } from "../utils/historicalCache";
import { THEME_CHANGE_EVENT, getThemeDefinition, type ThemeDefinition } from "../utils/themes";
import { getAssetCurrencyFormat } from "../utils/assetFormat";
import { toHeikinAshi, alignCompareSeries } from "../utils/chartHelpers";

import {
  calculateEMA,
  calculateRSI as calculateRSIArray,
  calculateSMA,
  calculateBollingerBands as calculateBands,
  calculateMACDSeries as calculateMACD,
} from "../utils/technicalIndicators";

function calculateBollingerBands(prices: number[], period = 20, multiplier = 2) {
  const bands = calculateBands(prices, period, multiplier);
  return {
    middle: bands.map((b) => b.middle),
    upper: bands.map((b) => b.upper),
    lower: bands.map((b) => b.lower),
  };
}


interface TechnicalAnalysisProps {
  selectedCoin: CryptoData | null;
  portfolio: PortfolioCoin[];
  onGetTips: (coinSymbol: string, currentPrice: number, change24h: number, interval?: string) => Promise<any>;
  onChat: (messages: Array<{ role: string; content: string }>, context: any) => Promise<any>;
}

const TechnicalAnalysisComponent: React.FC<TechnicalAnalysisProps> = ({
  selectedCoin,
  portfolio,
  onGetTips,
  onChat,
}) => {
  const [tipsText, setTipsText] = useState<string>("");
  const [structuredRec, setStructuredRec] = useState<{ recommendation: string; riskLevel: string } | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [activeInterval, setActiveInterval] = useState<string>("24H");

  // Chat integration states
  const [isChatOpen, setIsChatOpen] = useState<boolean>(false);
  const [lastAnalysis, setLastAnalysis] = useState<any | null>(null);

  const loadIndicatorPrefs = () => {
    try {
      const raw = localStorage.getItem("ta_indicator_prefs");
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };
  const initialPrefs = React.useMemo(() => loadIndicatorPrefs(), []);

  // Indicator Display Toggles (persisted in localStorage)
  const [showEMA20, setShowEMA20] = useState<boolean>(() => Boolean(initialPrefs.showEMA20));
  const [showSMA50, setShowSMA50] = useState<boolean>(() => Boolean(initialPrefs.showSMA50));
  const [showEMA200, setShowEMA200] = useState<boolean>(() => initialPrefs.showEMA200 !== undefined ? Boolean(initialPrefs.showEMA200) : true);
  const [showBB, setShowBB] = useState<boolean>(() => Boolean(initialPrefs.showBB));
  const [showMACD, setShowMACD] = useState<boolean>(() => Boolean(initialPrefs.showMACD));

  useEffect(() => {
    try {
      localStorage.setItem("ta_indicator_prefs", JSON.stringify({
        showEMA20,
        showSMA50,
        showEMA200,
        showBB,
        showMACD,
      }));
    } catch {}
  }, [showEMA20, showSMA50, showEMA200, showBB, showMACD]);

  // Custom Price Lines (Support / Resistance), persisted per symbol
  const [customPriceLines, setCustomPriceLines] = useState<{ id: string; price: number; color: string; title: string }[]>([]);
  const loadedLinesSymbolRef = React.useRef<string | null>(null);

  useEffect(() => {
    const sym = selectedCoin?.symbol;
    if (!sym) return;
    loadedLinesSymbolRef.current = sym;
    try {
      const raw = localStorage.getItem(`ta_price_lines_${sym}`);
      setCustomPriceLines(raw ? JSON.parse(raw) : []);
    } catch {
      setCustomPriceLines([]);
    }
  }, [selectedCoin?.symbol]);

  useEffect(() => {
    const sym = selectedCoin?.symbol;
    if (!sym || loadedLinesSymbolRef.current !== sym) return;
    try {
      localStorage.setItem(`ta_price_lines_${sym}`, JSON.stringify(customPriceLines));
    } catch {}
  }, [customPriceLines, selectedCoin?.symbol]);
  const [newCustomPrice, setNewCustomPrice] = useState<string>("");
  const [newCustomPriceColor, setNewCustomPriceColor] = useState<string>("#ef4444");

  const chartWrapperRef = React.useRef<HTMLDivElement>(null);
  const chartContainerRef = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<any>(null);
  const mainSeriesRef = React.useRef<any>(null);
  const ema20SeriesRef = React.useRef<any>(null);
  const sma50SeriesRef = React.useRef<any>(null);
  const ema200SeriesRef = React.useRef<any>(null);
  const bbSeriesRefs = React.useRef<any[]>([]);
  const lastBarRef = React.useRef<{ time: number; open: number; high: number; low: number; close: number } | null>(null);
  const savedLogicalRangeRef = React.useRef<{ from: number; to: number } | null>(null);
  const lastChartKeyRef = React.useRef<string>("");

  const [chartType, setChartType] = useState<"candles" | "heikin" | "line" | "area">("candles");
  const [scaleMode, setScaleMode] = useState<"normal" | "log" | "percentage">("normal");
  const [showAxisLabels, setShowAxisLabels] = useState<boolean>(false);
  const [isDrawingSR, setIsDrawingSR] = useState<boolean>(false);
  const isDrawingSRRef = React.useRef<boolean>(false);
  useEffect(() => { isDrawingSRRef.current = isDrawingSR; }, [isDrawingSR]);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [compareSymbol, setCompareSymbol] = useState<string>("");
  const [compareSeriesData, setCompareSeriesData] = useState<Array<{ time: number; value: number }>>([]);
  const [crosshairInfo, setCrosshairInfo] = useState<{
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    changePct: number;
    ema20?: number;
    sma50?: number;
    ema200?: number;
    rsi?: number;
    macd?: number;
    compareVal?: number;
  } | null>(null);

  // Custom caching table to guard against 429 Quota Exceeded and provide blazing-fast tab toggles
  // Format: { [symbol_interval]: full_response_object }
  const [cachedTips, setCachedTips] = useState<{ [key: string]: any }>({});

  const [showGlossary, setShowGlossary] = useState<boolean>(false);
  const [activeGlossaryTab, setActiveGlossaryTab] = useState<string | null>(null);

  const toggleGlossary = (indicatorKey: string) => {
    setShowGlossary(true);
    setActiveGlossaryTab(indicatorKey);
    // Smooth scroll to the glossary element
    setTimeout(() => {
      const element = document.getElementById("indicator-glossary");
      if (element) {
        element.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 100);
  };

  const isGpw = selectedCoin?.assetType === "gpw";

  const intervals = [
    { id: "1H", label: "Godzinowo", short: "1H", desc: "Szybkie fluktuacje, punkty oporu mikro i sygnały skalpingu 1H" },
    { id: "24H", label: "Dobowo", short: "24H", desc: "Standardowa analiza intraday, dzienne momentum i poziomy pivot" },
    { id: "7D", label: "Tygodniowo", short: "7D", desc: "Swing trading, główne tygodniowe poziomy wsparcia i trendy rynkowe" },
    { id: "30D", label: "Miesięcznie", short: "30D", desc: "Trendy średnioterminowe 30D, faza konsolidacji i wskaźniki średnich ruchomych EMA" },
    { id: "6M", label: "Półrocznie", short: "6M", desc: "Ujęcie średnio- i długookresowe 6M, główne trendy makro i wolumen" },
    { id: "1Y", label: "Rocznie", short: "1Y", desc: "Dojrzałość cyklu rocznego, historyczne dno i szczyty w ujęciu 12-miesięcznym" },
    { id: "3Y", label: "3-letnio", short: "3Y", desc: isGpw ? "Interwał wieloletni 3Y, zachowanie cenowe powiązane z cyklami koniunkturalnymi" : "Interwał wieloletni 3Y, zachowanie cenowe powiązane z cyklami halvingu kryptowalut" },
    { id: "5Y", label: "5-letnio", short: "5Y", desc: "Długoterminowy super-cykl inwestycyjny 5Y, fundamentalne perspektywy rynków" },
  ];

  // Helper to generate fallback deterministic klines if backend fails
  const generateFallbackKlines = (coin: CryptoData, interval: string) => {
    let pointsCount = 20;
    let volatility = 0.015;
    let baseChange = coin.change24h;

    switch (interval) {
      case "1H":
        pointsCount = 12;
        volatility = 0.004;
        baseChange = coin.change24h / 12;
        break;
      case "24H":
        pointsCount = 24;
        volatility = 0.018;
        baseChange = coin.change24h;
        break;
      case "7D":
        pointsCount = 42;
        volatility = 0.05;
        baseChange = coin.change24h * 1.5;
        break;
      case "30D":
        pointsCount = 30;
        volatility = 0.12;
        baseChange = coin.change24h * 3.2;
        break;
      case "6M":
        pointsCount = 26;
        volatility = 0.28;
        baseChange = coin.change24h * 6;
        break;
      case "1Y":
        pointsCount = 52;
        volatility = 0.45;
        baseChange = coin.change24h * 10;
        break;
      case "3Y":
        pointsCount = 36;
        volatility = 0.65;
        baseChange = coin.change24h * -5;
        break;
      case "5Y":
        pointsCount = 60;
        volatility = 0.85;
        baseChange = coin.change24h * 14;
        break;
    }

    const fetchLimit = 250;
    const seedString = `${coin.symbol}_${interval}_stable_seeded`;
    let seed = 0;
    for (let i = 0; i < seedString.length; i++) {
      seed += seedString.charCodeAt(i) * (i + 1);
    }

    const pseudoRandom = (step: number) => {
      const x = Math.sin(seed + step) * 10000;
      return x - Math.floor(x);
    };

    const tempArr: number[] = [];
    let priceTracker = coin.price;

    for (let i = 0; i < fetchLimit; i++) {
      tempArr.push(priceTracker);
      const randFactor = (pseudoRandom(i) - 0.5) * 2;
      const drift = (baseChange / 100) / fetchLimit;
      const stepChange = priceTracker * (drift * 0.45 + randFactor * volatility * 0.6);
      priceTracker = priceTracker - stepChange;
    }

    const finalPrices = tempArr.reverse();
    const visiblePrices = finalPrices.slice(-pointsCount);
    const calculatedMin = Math.min(...visiblePrices);
    const calculatedMax = Math.max(...visiblePrices);
    const startPrice = visiblePrices[0] || coin.price;
    const finalPrice = visiblePrices[visiblePrices.length - 1] || coin.price;
    const calculatedChangePercent = ((finalPrice - startPrice) / startPrice) * 100;

    const finalLabels: string[] = [];
    const now = new Date();

    for (let i = 0; i < fetchLimit; i++) {
      const indexFromEnd = fetchLimit - 1 - i;
      let labelStr = "";

      switch (interval) {
        case "1H": {
          const d = new Date(now.getTime() - indexFromEnd * 5 * 60 * 1000);
          labelStr = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          break;
        }
        case "24H": {
          const d = new Date(now.getTime() - indexFromEnd * 60 * 60 * 1000);
          labelStr = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          break;
        }
        case "7D": {
          const d = new Date(now.getTime() - indexFromEnd * 4 * 60 * 60 * 1000);
          labelStr = d.toLocaleDateString([], { month: "short", day: "numeric" });
          break;
        }
        case "30D": {
          const d = new Date(now.getTime() - indexFromEnd * 24 * 60 * 60 * 1000);
          labelStr = d.toLocaleDateString([], { month: "short", day: "numeric" });
          break;
        }
        case "6M": {
          const d = new Date(now.getTime() - indexFromEnd * 7 * 24 * 60 * 60 * 1000);
          labelStr = d.toLocaleDateString([], { month: "short", day: "numeric" });
          break;
        }
        case "1Y": {
          const d = new Date(now.getTime() - indexFromEnd * 7 * 24 * 60 * 60 * 1000);
          labelStr = d.toLocaleDateString([], { month: "short", year: "2-digit" });
          break;
        }
        case "3Y": {
          const d = new Date(now.getTime() - indexFromEnd * 30 * 24 * 60 * 60 * 1000);
          labelStr = d.toLocaleDateString([], { month: "short", year: "2-digit" });
          break;
        }
        case "5Y": {
          const d = new Date(now.getTime() - indexFromEnd * 30 * 24 * 60 * 60 * 1000);
          labelStr = d.toLocaleDateString([], { month: "short", year: "2-digit" });
          break;
        }
      }
      finalLabels.push(labelStr);
    }

    const finalVolumes: number[] = [];
    for (let i = 0; i < fetchLimit; i++) {
      const vol = coin.volume / pointsCount * (0.4 + pseudoRandom(i) * 1.6);
      finalVolumes.push(Math.round(vol));
    }

    return {
      prices: finalPrices,
      volumes: finalVolumes,
      labels: finalLabels,
      minPrice: calculatedMin,
      maxPrice: calculatedMax,
      changePercentage: calculatedChangePercent,
      visibleCount: pointsCount
    };
  };

  const [historicalData, setHistoricalData] = useState<{
    prices: number[];
    volumes: number[];
    labels: string[];
    timestamps?: number[];
    minPrice: number;
    maxPrice: number;
    changePercentage: number;
    visibleCount: number;
    loading: boolean;
    opens?: number[];
    highs?: number[];
    lows?: number[];
  }>({
    prices: [],
    volumes: [],
    labels: [],
    timestamps: [],
    minPrice: 0,
    maxPrice: 0,
    changePercentage: 0,
    visibleCount: 24,
    loading: false,
  });

  // Fetch actual historical Klines from backend
  useEffect(() => {
    if (!selectedCoin) return;

    let isMounted = true;
    setHistoricalData(prev => ({ ...prev, loading: true }));

    const fetchHistorical = async () => {
      try {
        const data = await fetchHistoricalCached(
          selectedCoin.symbol,
          activeInterval,
          selectedCoin.assetType || "crypto"
        );
        if (isMounted) {
          if (data.success && data.prices && data.prices.length >= 2) {
            const vCount = data.visibleCount || 24;
            const visiblePrices = data.prices.slice(-vCount);
            const calculatedMin = Math.min(...visiblePrices);
            const calculatedMax = Math.max(...visiblePrices);
            const startPrice = visiblePrices[0] || selectedCoin.price;
            const finalPrice = visiblePrices[visiblePrices.length - 1] || selectedCoin.price;
            const calculatedChangePercent = ((finalPrice - startPrice) / startPrice) * 100;

            setHistoricalData({
              prices: data.prices,
              volumes: data.volumes || [],
              labels: data.labels,
              timestamps: data.timestamps || [],
              minPrice: calculatedMin,
              maxPrice: calculatedMax,
              changePercentage: calculatedChangePercent,
              visibleCount: vCount,
              loading: false,
              opens: data.opens || [],
              highs: data.highs || [],
              lows: data.lows || [],
            });
          } else {
            throw new Error(data.error || "Failed to load historical data");
          }
        }
      } catch (err) {
        console.error("Failed to load actual historical data, using fallback", err);
        if (isMounted) {
          const fallback = generateFallbackKlines(selectedCoin, activeInterval);
          setHistoricalData({
            ...fallback,
            loading: false,
          });
        }
      }
    };

    fetchHistorical();

    return () => {
      isMounted = false;
    };
  }, [selectedCoin?.symbol, selectedCoin?.assetType, activeInterval]);

  const { prices: rawPrices, volumes: rawVolumes, labels: rawLabels, visibleCount, opens: rawOpens = [], highs: rawHighs = [], lows: rawLows = [] } = historicalData;

  const fullEma = React.useMemo(() => calculateEMA(rawPrices, 200), [rawPrices]);
  const fullRsi = React.useMemo(() => calculateRSIArray(rawPrices, 14), [rawPrices]);

  const prices = React.useMemo(() => rawPrices.slice(-visibleCount), [rawPrices, visibleCount]);
  const volumes = React.useMemo(() => rawVolumes.slice(-visibleCount), [rawVolumes, visibleCount]);
  const labels = React.useMemo(() => rawLabels.slice(-visibleCount), [rawLabels, visibleCount]);
  const ema200 = React.useMemo(() => fullEma.slice(-visibleCount), [fullEma, visibleCount]);
  const rsi14 = React.useMemo(() => fullRsi.slice(-visibleCount), [fullRsi, visibleCount]);
  const timestamps = React.useMemo(() => (historicalData.timestamps || []).slice(-visibleCount), [historicalData.timestamps, visibleCount]);

  const opens = React.useMemo(() => rawOpens.slice(-visibleCount), [rawOpens, visibleCount]);
  const highs = React.useMemo(() => rawHighs.slice(-visibleCount), [rawHighs, visibleCount]);
  const lows = React.useMemo(() => rawLows.slice(-visibleCount), [rawLows, visibleCount]);

  // Indicator Calculations
  const ema20 = React.useMemo(() => calculateEMA(rawPrices, 20).slice(-visibleCount), [rawPrices, visibleCount]);
  const sma50 = React.useMemo(() => calculateSMA(rawPrices, 50).slice(-visibleCount), [rawPrices, visibleCount]);
  const bbData = React.useMemo(() => {
    const { middle, upper, lower } = calculateBollingerBands(rawPrices, 20, 2);
    return {
      middle: middle.slice(-visibleCount),
      upper: upper.slice(-visibleCount),
      lower: lower.slice(-visibleCount),
    };
  }, [rawPrices, visibleCount]);

  const macdData = React.useMemo(() => {
    const { macdLine, signalLine, histogram } = calculateMACD(rawPrices);
    return {
      macdLine: macdLine.slice(-visibleCount),
      signalLine: signalLine.slice(-visibleCount),
      histogram: histogram.slice(-visibleCount),
    };
  }, [rawPrices, visibleCount]);

  const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
  const maxPrice = prices.length > 0 ? Math.max(...prices) : 100;

  const startPrice = prices[0] || selectedCoin?.price || 1;
  const finalPrice = prices[prices.length - 1] || selectedCoin?.price || 1;
  const changePercentage = ((finalPrice - startPrice) / startPrice) * 100;

  const currentRsi = rsi14.length > 0 ? rsi14[rsi14.length - 1] : 50;
  const currentEma = ema200.length > 0 ? ema200[ema200.length - 1] : 0;

  const chartData = React.useMemo(() => {
    if (prices.length < 2) return [];

    const ts = timestamps;
    const nowSecs = Math.round(Date.now() / 1000);

    return prices.map((closePrice, idx) => {
      let timeVal = ts[idx];
      if (!timeVal) {
        let step = 3600;
        if (activeInterval === "1H") step = 300;
        else if (activeInterval === "7D") step = 4 * 3600;
        else if (activeInterval === "30D") step = 24 * 3600;
        else if (activeInterval === "6M" || activeInterval === "1Y") step = 7 * 24 * 3600;
        else if (activeInterval === "3Y" || activeInterval === "5Y") step = 30 * 24 * 3600;
        timeVal = nowSecs - (prices.length - 1 - idx) * step;
      }

      const hasActualCandles =
        opens &&
        highs &&
        lows &&
        opens.length === prices.length &&
        highs.length === prices.length &&
        lows.length === prices.length;

      const openPrice = hasActualCandles ? opens[idx] : (prices[idx - 1] ?? closePrice);
      let highPrice = closePrice;
      let lowPrice = closePrice;

      if (hasActualCandles) {
        highPrice = highs[idx];
        lowPrice = lows[idx];
      } else {
        const prevClose = prices[idx - 1] ?? closePrice;
        const seed = Math.sin(idx) * 10000;
        const pseudoRand = seed - Math.floor(seed);
        const volatility = 0.006;
        highPrice = Math.max(prevClose, closePrice) * (1 + pseudoRand * volatility);
        lowPrice = Math.min(prevClose, closePrice) * (1 - (1 - pseudoRand) * volatility);
      }

      return {
        time: timeVal,
        open: openPrice,
        high: highPrice,
        low: lowPrice,
        close: closePrice,
        volume: volumes[idx] || 0,
      };
    })
      .sort((a, b) => a.time - b.time)
      .filter((item, idx, arr) => idx === 0 || item.time > arr[idx - 1].time);
  }, [prices, volumes, timestamps, activeInterval, opens, highs, lows]);

  const hasRsiPane = prices.length > 1 && rsi14.length > 0;
  const hasMacdPane = prices.length > 1 && showMACD && macdData.macdLine.length > 0;
  const chartTotalHeight = 230 + (hasRsiPane ? 95 : 0) + (hasMacdPane ? 95 : 0);

  const handleZoomChart = (factor: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    const ts = chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const span = range.to - range.from;
    const center = (range.from + range.to) / 2;
    const nextSpan = Math.max(5, span * factor);
    const nextRange = { from: center - nextSpan / 2, to: center + nextSpan / 2 };
    savedLogicalRangeRef.current = nextRange;
    ts.setVisibleLogicalRange(nextRange);
  };

  const handleFitChart = () => {
    const chart = chartRef.current;
    if (!chart) return;
    savedLogicalRangeRef.current = null;
    chart.timeScale().fitContent();
  };

  const handleToggleFullscreen = async () => {
    const el = chartWrapperRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen restrictions
    }
  };

  const handleTakeScreenshot = () => {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      const canvas = chart.takeScreenshot(true, false);
      const url = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.download = `${selectedCoin?.symbol || "chart"}_${activeInterval}.png`;
      link.href = url;
      link.click();
    } catch {
      // Ignore canvas export errors
    }
  };

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!compareSymbol || chartData.length === 0) {
      setCompareSeriesData([]);
      return;
    }
    let active = true;
    const compareType =
      compareSymbol === "WIG20"
        ? "gpw"
        : compareSymbol === "DAX" || compareSymbol === "FTSE100"
          ? "eu"
          : "crypto";
    fetchHistoricalCached(compareSymbol, activeInterval, compareType)
      .then((res) => {
        if (!active) return;
        if (res.success && res.prices && res.timestamps && res.prices.length > 1) {
          setCompareSeriesData(alignCompareSeries(chartData, res.timestamps, res.prices));
        } else {
          setCompareSeriesData([]);
        }
      })
      .catch(() => {
        if (active) setCompareSeriesData([]);
      });
    return () => {
      active = false;
    };
  }, [compareSymbol, activeInterval, chartData]);

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container || chartData.length === 0) return;

    const chartKey = `${selectedCoin?.symbol || ""}_${activeInterval}`;
    const isSameChartContext = lastChartKeyRef.current === chartKey;
    if (!isSameChartContext) {
      savedLogicalRangeRef.current = null;
      lastChartKeyRef.current = chartKey;
    }

    if (chartRef.current) {
      if (isSameChartContext) {
        const currentRange = chartRef.current.timeScale().getVisibleLogicalRange();
        if (currentRange) savedLogicalRangeRef.current = currentRange;
      }
      chartRef.current.remove();
      chartRef.current = null;
    }

    const refPrice = chartData[chartData.length - 1]?.close || selectedCoin?.price || 1;
    const absRef = Math.abs(refPrice);
    const priceFormat =
      absRef > 0 && absRef < 0.0001
        ? { type: "price" as const, precision: 8, minMove: 0.00000001 }
        : absRef > 0 && absRef < 0.01
          ? { type: "price" as const, precision: 6, minMove: 0.000001 }
          : absRef > 0 && absRef < 1
            ? { type: "price" as const, precision: 4, minMove: 0.0001 }
            : { type: "price" as const, precision: 2, minMove: 0.01 };

    const effectiveScaleMode =
      compareSymbol && compareSeriesData.length > 1
        ? PriceScaleMode.Percentage
        : scaleMode === "log"
          ? PriceScaleMode.Logarithmic
          : scaleMode === "percentage"
            ? PriceScaleMode.Percentage
            : PriceScaleMode.Normal;

    const effectiveHeight = isFullscreen ? Math.max(chartTotalHeight, window.innerHeight - 160) : chartTotalHeight;
    const themeChart = getThemeDefinition().chart;
    const chart = createChart(container, {
      width: container.clientWidth || 800,
      height: effectiveHeight,
      layout: {
        background: { color: themeChart.background },
        textColor: themeChart.textColor,
        panes: {
          separatorColor: themeChart.separatorColor,
          separatorHoverColor: themeChart.separatorHoverColor,
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: themeChart.gridColor },
        horzLines: { color: themeChart.gridColor },
      },
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderVisible: false,
        rightOffset: 4,
        minBarSpacing: 2,
      },
      rightPriceScale: {
        borderVisible: false,
        mode: effectiveScaleMode,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: {
          time: true,
          price: true,
        },
      },
    });

    chartRef.current = chart;

    const displayBars = chartType === "heikin" ? toHeikinAshi(chartData) : chartData;
    let candlestickSeries: any;

    if (chartType === "line") {
      candlestickSeries = chart.addSeries(LineSeries, {
        color: "#38bdf8",
        lineWidth: 2,
        priceFormat,
      });
      candlestickSeries.setData(displayBars.map((d) => ({ time: d.time as any, value: d.close })));
    } else if (chartType === "area") {
      candlestickSeries = chart.addSeries(AreaSeries, {
        lineColor: "#38bdf8",
        topColor: "rgba(56, 189, 248, 0.28)",
        bottomColor: "rgba(56, 189, 248, 0.0)",
        lineWidth: 2,
        priceFormat,
      });
      candlestickSeries.setData(displayBars.map((d) => ({ time: d.time as any, value: d.close })));
    } else {
      candlestickSeries = chart.addSeries(CandlestickSeries, {
        upColor: "#10b981",
        downColor: "#ef4444",
        borderDownColor: "#ef4444",
        borderUpColor: "#10b981",
        wickDownColor: "#ef4444",
        wickUpColor: "#10b981",
        priceFormat,
      });
      candlestickSeries.setData(displayBars.map((d) => ({
        time: d.time as any,
        open: d.open,
        high: d.high,
        low: d.low,
        close: d.close,
      })));
    }

    mainSeriesRef.current = candlestickSeries;
    const lastBar = displayBars[displayBars.length - 1];
    lastBarRef.current = lastBar
      ? { time: lastBar.time, open: lastBar.open, high: lastBar.high, low: lastBar.low, close: lastBar.close }
      : null;

    // Compare benchmark overlay
    if (compareSymbol && compareSeriesData.length > 1) {
      const compareLineSeries = chart.addSeries(LineSeries, {
        color: "#38bdf8",
        lineWidth: 2,
        lineStyle: 0,
        title: compareSymbol,
        lastValueVisible: true,
        priceLineVisible: false,
      });
      compareLineSeries.setData(compareSeriesData.map((p) => ({ time: p.time as any, value: p.value })));
    }

    // Render EMA 20 (non-destructive visibility toggle)
    ema20SeriesRef.current = null;
    if (ema20.length > 0 && ema20.some(v => v > 0)) {
      const ema20Series = chart.addSeries(LineSeries, {
        color: "#facc15",
        lineWidth: 1,
        title: "EMA 20",
        priceFormat,
        visible: showEMA20,
        lastValueVisible: showAxisLabels,
        priceLineVisible: showAxisLabels,
      });
      const ema20Data = chartData.map((d, idx) => ({
        time: d.time as any,
        value: ema20[idx] || d.close,
      })).filter(v => v.value > 0);
      ema20Series.setData(ema20Data);
      ema20SeriesRef.current = ema20Series;
    }

    // Render SMA 50 (non-destructive visibility toggle)
    sma50SeriesRef.current = null;
    if (sma50.length > 0 && sma50.some(v => v > 0)) {
      const sma50Series = chart.addSeries(LineSeries, {
        color: "#f97316",
        lineWidth: 1,
        title: "SMA 50",
        priceFormat,
        visible: showSMA50,
        lastValueVisible: showAxisLabels,
        priceLineVisible: showAxisLabels,
      });
      const sma50Data = chartData.map((d, idx) => ({
        time: d.time as any,
        value: sma50[idx] || d.close,
      })).filter(v => v.value > 0);
      sma50Series.setData(sma50Data);
      sma50SeriesRef.current = sma50Series;
    }

    // Render EMA 200 (non-destructive visibility toggle)
    ema200SeriesRef.current = null;
    if (ema200.length > 0 && ema200.some(v => v > 0)) {
      const ema200Series = chart.addSeries(LineSeries, {
        color: "#d946ef",
        lineWidth: 2,
        title: "EMA 200",
        priceFormat,
        visible: showEMA200,
        lastValueVisible: showAxisLabels,
        priceLineVisible: showAxisLabels,
      });
      const ema200Data = chartData.map((d, idx) => ({
        time: d.time as any,
        value: ema200[idx] || d.close,
      })).filter(v => v.value > 0);
      ema200Series.setData(ema200Data);
      ema200SeriesRef.current = ema200Series;
    }

    // Render Bollinger Bands (BB) (non-destructive visibility toggle)
    bbSeriesRefs.current = [];
    if (bbData.middle.length > 0) {
      const bbUpperSeries = chart.addSeries(LineSeries, {
        color: "rgba(34, 211, 238, 0.45)",
        lineWidth: 1,
        title: "BB Upper",
        priceFormat,
        visible: showBB,
        lastValueVisible: showAxisLabels,
        priceLineVisible: showAxisLabels,
      });
      const bbMiddleSeries = chart.addSeries(LineSeries, {
        color: "rgba(34, 211, 238, 0.25)",
        lineWidth: 1,
        lineStyle: 1, // dashed
        title: "BB Basis",
        priceFormat,
        visible: showBB,
        lastValueVisible: showAxisLabels,
        priceLineVisible: showAxisLabels,
      });
      const bbLowerSeries = chart.addSeries(LineSeries, {
        color: "rgba(34, 211, 238, 0.45)",
        lineWidth: 1,
        title: "BB Lower",
        priceFormat,
        visible: showBB,
        lastValueVisible: showAxisLabels,
        priceLineVisible: showAxisLabels,
      });

      bbUpperSeries.setData(chartData.map((d, idx) => ({ time: d.time as any, value: bbData.upper[idx] || d.close })));
      bbMiddleSeries.setData(chartData.map((d, idx) => ({ time: d.time as any, value: bbData.middle[idx] || d.close })));
      bbLowerSeries.setData(chartData.map((d, idx) => ({ time: d.time as any, value: bbData.lower[idx] || d.close })));
      bbSeriesRefs.current = [bbUpperSeries, bbMiddleSeries, bbLowerSeries];
    }

    // Apply custom price lines (Support / Resistance)
    customPriceLines.forEach((line) => {
      candlestickSeries.createPriceLine({
        price: line.price,
        color: line.color,
        lineWidth: 2,
        lineStyle: 2, // dotted
        axisLabelVisible: true,
        title: line.title,
      });
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      color: "rgba(38, 166, 154, 0.3)",
      priceFormat: {
        type: "volume",
      },
      priceScaleId: "",
    });

    volumeSeries.priceScale().applyOptions({
      scaleMargins: {
        top: 0.8,
        bottom: 0,
      },
    });

    volumeSeries.setData(chartData.map((d) => {
      const isUp = d.close >= d.open;
      return {
        time: d.time as any,
        value: d.volume,
        color: isUp ? "rgba(16, 185, 129, 0.3)" : "rgba(239, 68, 68, 0.3)",
      };
    }));

    // Pane 1: RSI 14
    if (hasRsiPane) {
      const rsiSeries = chart.addSeries(LineSeries, {
        color: "#f59e0b",
        lineWidth: 1,
        title: "RSI 14",
      }, 1);

      rsiSeries.setData(chartData.map((d, idx) => ({
        time: d.time as any,
        value: rsi14[idx] !== undefined ? rsi14[idx] : 50,
      })));

      rsiSeries.createPriceLine({
        price: 70,
        color: "rgba(239, 68, 68, 0.5)",
        lineWidth: 1,
        lineStyle: 1,
        axisLabelVisible: true,
        title: "70",
      });

      rsiSeries.createPriceLine({
        price: 30,
        color: "rgba(16, 185, 129, 0.5)",
        lineWidth: 1,
        lineStyle: 1,
        axisLabelVisible: true,
        title: "30",
      });
    }

    // Pane 2 (or 1): MACD
    if (hasMacdPane) {
      const macdPaneIdx = hasRsiPane ? 2 : 1;
      const macdLineSeries = chart.addSeries(LineSeries, {
        color: "#3b82f6",
        lineWidth: 2,
        title: "MACD",
        priceFormat,
      }, macdPaneIdx);
      const signalLineSeries = chart.addSeries(LineSeries, {
        color: "#f43f5e",
        lineWidth: 2,
        title: "Signal",
        priceFormat,
      }, macdPaneIdx);
      const histSeries = chart.addSeries(HistogramSeries, {
        color: "rgba(16, 185, 129, 0.5)",
        priceFormat,
        priceScaleId: "macd_hist",
      }, macdPaneIdx);

      histSeries.priceScale().applyOptions({
        scaleMargins: {
          top: 0.1,
          bottom: 0.1,
        },
      });

      macdLineSeries.setData(chartData.map((d, idx) => ({
        time: d.time as any,
        value: macdData.macdLine[idx] || 0,
      })));

      signalLineSeries.setData(chartData.map((d, idx) => ({
        time: d.time as any,
        value: macdData.signalLine[idx] || 0,
      })));

      histSeries.setData(chartData.map((d, idx) => {
        const val = macdData.histogram[idx] || 0;
        const color = val >= 0 ? "rgba(16, 185, 129, 0.55)" : "rgba(239, 68, 68, 0.55)";
        return {
          time: d.time as any,
          value: val,
          color,
        };
      }));
      histSeries.createPriceLine({
        price: 0,
        color: "rgba(148, 163, 184, 0.35)",
        lineWidth: 1,
        lineStyle: 1,
        axisLabelVisible: false,
        title: "",
      });
    }

    // Distribute pane heights cleanly
    const panes = chart.panes();
    if (panes.length === 2) {
      panes[0].setStretchFactor(0.7);
      panes[1].setStretchFactor(0.3);
    } else if (panes.length === 3) {
      panes[0].setStretchFactor(0.56);
      panes[1].setStretchFactor(0.22);
      panes[2].setStretchFactor(0.22);
    }

    // Restore saved zoom/pan when toggling indicators, or fit content on initial load / coin switch
    if (savedLogicalRangeRef.current) {
      chart.timeScale().setVisibleLogicalRange(savedLogicalRangeRef.current);
    } else {
      chart.timeScale().fitContent();
    }

    const handleRangeChange = (range: { from: number; to: number } | null) => {
      if (range) {
        savedLogicalRangeRef.current = range;
      }
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeChange);

    const barIndexByTime = new Map<number, number>();
    displayBars.forEach((b, idx) => barIndexByTime.set(b.time, idx));
    const compareByTime = new Map<number, number>(compareSeriesData.map((p) => [p.time, p.value]));

    const buildInfoAt = (idx: number) => {
      const b = displayBars[idx];
      if (!b) return null;
      const changePct = b.open > 0 ? ((b.close - b.open) / b.open) * 100 : 0;
      return {
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
        changePct,
        ema20: ema20[idx],
        sma50: sma50[idx],
        ema200: ema200[idx],
        rsi: rsi14[idx],
        macd: macdData.macdLine[idx],
        compareVal: compareByTime.get(b.time),
      };
    };
    setCrosshairInfo(buildInfoAt(displayBars.length - 1));

    chart.subscribeCrosshairMove((param: any) => {
      if (!param || typeof param.time !== "number") {
        setCrosshairInfo(buildInfoAt(displayBars.length - 1));
        return;
      }
      const idx = barIndexByTime.get(param.time);
      if (idx !== undefined) {
        setCrosshairInfo(buildInfoAt(idx));
      }
    });

    chart.subscribeClick((param: any) => {
      if (!isDrawingSRRef.current || !param?.point || !candlestickSeries) return;
      const clickedPrice = candlestickSeries.coordinateToPrice(param.point.y);
      if (typeof clickedPrice === "number" && Number.isFinite(clickedPrice) && clickedPrice > 0) {
        const rounded = parseFloat(clickedPrice.toFixed(clickedPrice < 1 ? 4 : 2));
        setCustomPriceLines((prev) => [
          ...prev,
          {
            id: `${Date.now()}`,
            price: rounded,
            color: newCustomPriceColor,
            title: `S/R ${rounded}`,
          },
        ]);
        setIsDrawingSR(false);
      }
    });

    const handleResize = () => {
      if (!container || !chartRef.current) return;
      const width = container.clientWidth;
      const h = document.fullscreenElement ? Math.max(chartTotalHeight, window.innerHeight - 160) : chartTotalHeight;
      if (width > 0) {
        chartRef.current.resize(width, h);
      }
    };

    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => handleResize())
      : null;
    resizeObserver?.observe(container);
    const handleThemeChange = (event: Event) => {
      const nextTheme = (event as CustomEvent<ThemeDefinition>).detail ?? getThemeDefinition();
      chart.applyOptions({
        layout: {
          background: { color: nextTheme.chart.background },
          textColor: nextTheme.chart.textColor,
          panes: {
            separatorColor: nextTheme.chart.separatorColor,
            separatorHoverColor: nextTheme.chart.separatorHoverColor,
          },
        },
        grid: {
          vertLines: { color: nextTheme.chart.gridColor },
          horzLines: { color: nextTheme.chart.gridColor },
        },
      });
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener(THEME_CHANGE_EVENT, handleThemeChange);

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeChange);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeChange);
      mainSeriesRef.current = null;
      ema20SeriesRef.current = null;
      sma50SeriesRef.current = null;
      ema200SeriesRef.current = null;
      bbSeriesRefs.current = [];
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }
    };
  }, [
    chartData,
    chartTotalHeight,
    hasRsiPane,
    hasMacdPane,
    ema20,
    sma50,
    ema200,
    rsi14,
    bbData,
    macdData,
    showMACD,
    customPriceLines,
    chartType,
    scaleMode,
    isFullscreen,
    compareSymbol,
    compareSeriesData,
  ]);

  // Stage 3: Non-destructive visibility & axis-label toggles (no chart.remove!)
  useEffect(() => {
    ema20SeriesRef.current?.applyOptions({ visible: showEMA20, lastValueVisible: showAxisLabels, priceLineVisible: showAxisLabels });
    sma50SeriesRef.current?.applyOptions({ visible: showSMA50, lastValueVisible: showAxisLabels, priceLineVisible: showAxisLabels });
    ema200SeriesRef.current?.applyOptions({ visible: showEMA200, lastValueVisible: showAxisLabels, priceLineVisible: showAxisLabels });
    bbSeriesRefs.current.forEach((s) =>
      s?.applyOptions({ visible: showBB, lastValueVisible: showAxisLabels, priceLineVisible: showAxisLabels })
    );
  }, [showEMA20, showSMA50, showEMA200, showBB, showAxisLabels]);

  // Stage 3: Live last-candle update via series.update() without recreating chart
  useEffect(() => {
    const livePrice = selectedCoin?.price;
    const series = mainSeriesRef.current;
    const last = lastBarRef.current;
    if (!series || !last || !livePrice || !Number.isFinite(livePrice) || livePrice <= 0) return;

    const updatedClose = chartType === "heikin" ? (last.open + last.high + last.low + livePrice) / 4 : livePrice;
    last.close = updatedClose;
    last.high = Math.max(last.high, updatedClose);
    last.low = Math.min(last.low, updatedClose);

    try {
      if (chartType === "line" || chartType === "area") {
        series.update({ time: last.time as any, value: updatedClose });
      } else {
        series.update({
          time: last.time as any,
          open: last.open,
          high: last.high,
          low: last.low,
          close: updatedClose,
        });
      }
    } catch {
      // Ignore out-of-order updates during chart switch
    }
  }, [selectedCoin?.price, chartType]);

  // Dynamic state update when coin or perspective interval changes
  useEffect(() => {
    if (selectedCoin) {
      const cacheKey = `${selectedCoin.symbol}_${activeInterval}`;
      const cached = cachedTips[cacheKey];
      if (cached) {
        setTipsText(cached.tips);
        setStructuredRec(
          cached.structured
            ? { recommendation: cached.structured.recommendation, riskLevel: cached.structured.riskLevel }
            : null
        );
        setLastAnalysis(cached);
      } else {
        setTipsText("");
        setStructuredRec(null);
        setLastAnalysis(null);
      }
      setCustomPriceLines([]);
    } else {
      setTipsText("");
      setStructuredRec(null);
      setLastAnalysis(null);
      setCustomPriceLines([]);
    }
    setError("");
  }, [selectedCoin?.symbol, activeInterval]);

  const handleAnalyze = async () => {
    if (!selectedCoin) return;
    setLoading(true);
    setError("");
    try {
      const data = await onGetTips(selectedCoin.symbol, selectedCoin.price, selectedCoin.change24h, activeInterval);
      if (data.success) {
        const cacheKey = `${selectedCoin.symbol}_${activeInterval}`;
        setCachedTips(prev => ({
          ...prev,
          [cacheKey]: data
        }));
        setTipsText(data.tips);
        setStructuredRec(
          data.structured
            ? { recommendation: data.structured.recommendation, riskLevel: data.structured.riskLevel }
            : null
        );
        setLastAnalysis(data);
      } else {
        throw new Error(data.error || "Wystąpił błąd podczas generowania wskazówek.");
      }
    } catch (err: any) {
      setError(err.message || "Błąd połączenia z serwerem.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearCache = () => {
    setCachedTips({});
    setTipsText("");
    setStructuredRec(null);
    setLastAnalysis(null);
    setError("");
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-2xl relative overflow-hidden">
      <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/10 rounded-full blur-3xl -z-10"></div>

      {/* Dynamic top ambient glow matching active selection */}
      <div className="absolute -left-12 -top-12 w-28 h-28 bg-[#6366f1]/10 rounded-full blur-2xl -z-10"></div>

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-5 pb-4 border-b border-slate-800/65">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-500/10 text-indigo-400 rounded-xl border border-indigo-500/20">
            <Brain className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <h2 className="text-lg font-sans font-semibold text-slate-100 flex items-center gap-2">
              Analiza Techniczna & Inteligentny Doradca AI
            </h2>
            <p className="text-xs text-slate-400">
              Analiza z danymi historycznymi (RSI), lokalnym RAG newsów GPW i modelem AI (Gemini / Ollama)
            </p>
          </div>
        </div>

        {Object.keys(cachedTips).length > 0 && (
          <button
            onClick={handleClearCache}
            title="Wyczyść zapisaną pamięć analizy"
            className="text-[10px] font-mono text-slate-500 hover:text-slate-300 flex items-center gap-1 transition-all"
          >
            <RotateCcw className="w-3 h-3" />
            Resetuj pamięć podręczną ({Object.keys(cachedTips).length})
          </button>
        )}
      </div>

      {!selectedCoin ? (
        <div className="flex flex-col items-center justify-center py-16 text-center border-2 border-dashed border-slate-800/80 rounded-xl bg-slate-950/40">
          <Sparkles className="w-9 h-9 text-slate-600 mb-3 animate-pulse" />
          <p className="text-sm text-slate-400 font-medium">Nie wybrano aktywa do analizy</p>
          <p className="text-xs text-slate-500 mt-1.5 max-w-xs">
            Wybierz dowolną pozycję z listy powyżej i kliknij przycisk <strong className="text-cyan-400">Analizuj</strong>, aby załadować ten panel.
          </p>
        </div>
      ) : (
        <div className="space-y-6">

          {/* Header Segment info */}
          <div className="flex flex-wrap items-center justify-between gap-4 p-4 bg-slate-950/70 rounded-xl border border-slate-800/90 shadow-inner">
            <div className="flex items-center gap-3">
              <AssetIcon
                symbol={selectedCoin.symbol}
                name={selectedCoin.name}
                isIndex={selectedCoin.indexCategory === "index"}
                isSelected={true}
                isGpw={isGpw}
                size="lg"
              />
              <span className="text-2xl font-bold font-mono text-slate-100 tracking-tight">{selectedCoin.symbol}</span>
              <span className="text-xs font-mono text-slate-500">
                / {selectedCoin.symbol === "CRYPTO-INDEX" ? "PKT" : selectedCoin.assetType === "crypto" ? "USDT" : getAssetCurrencyFormat(selectedCoin, selectedCoin.assetType || "crypto").code}
              </span>
              <span className="text-xs px-2.5 py-1 bg-indigo-500/10 text-indigo-300 rounded-full font-semibold border border-indigo-500/20">
                {(() => {
                  const fmt = getAssetCurrencyFormat(selectedCoin, selectedCoin.assetType || "crypto");
                  return `Pozycja Spot: ${fmt.prefix}${selectedCoin.price.toLocaleString(undefined, { minimumFractionDigits: 2 })}${fmt.suffix}`;
                })()}
              </span>
            </div>

            <button
              onClick={handleAnalyze}
              disabled={loading}
              className="px-4 py-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 font-sans font-medium text-white text-xs rounded-lg shadow-lg shadow-indigo-500/10 active:scale-95 transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                  <span>Obliczanie i pobieranie...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Generuj wskazówki AI ({activeInterval})</span>
                </>
              )}
            </button>
          </div>

          {/* INTERVAL SELECTOR PANEL */}
          <div className="p-4 bg-slate-950/50 rounded-xl border border-slate-800/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                Długość badanych trendów (Horyzont):
              </span>
              <span className="text-[10px] font-mono text-indigo-300 font-bold bg-indigo-500/10 px-2 py-0.5 rounded-md border border-indigo-500/25 uppercase">
                {intervals.find(i => i.id === activeInterval)?.label} ({activeInterval})
              </span>
            </div>

            {/* Interval buttons grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              {intervals.map((int) => {
                const isSelected = activeInterval === int.id;
                const isCachedForThisCoin = !!cachedTips[`${selectedCoin.symbol}_${int.id}`];

                return (
                  <button
                    key={int.id}
                    type="button"
                    onClick={() => {
                      setActiveInterval(int.id);
                    }}
                    className={`px-2 py-2.5 rounded-lg font-mono text-center transition-all relative border flex flex-col justify-center items-center gap-0.5 cursor-pointer ${isSelected
                        ? "bg-indigo-950/65 text-indigo-300 border-indigo-500/70 font-bold shadow-[0_0_12px_rgba(99,102,241,0.18)]"
                        : "bg-slate-950/60 text-slate-400 border-slate-850/80 hover:text-slate-200 hover:bg-slate-900"
                      }`}
                  >
                    <span className="text-xs font-bold">{int.label}</span>
                    <span className="text-[9px] font-mono opacity-60">({int.short})</span>

                    {/* Cache Indicator badge */}
                    {isCachedForThisCoin && (
                      <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" title="Dane zapisane lokalnie w pamięci stacji"></span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Target description of currently active perspective */}
            <div className="text-[11px] text-slate-400 font-sans flex items-start gap-1.5 bg-slate-900/40 p-2.5 rounded-lg border border-slate-850/70">
              <Clock className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-slate-300">Specyfika interwału: </span>
                <span>{intervals.find(i => i.id === activeInterval)?.desc}.</span>
              </div>
            </div>
          </div>

          {/* INTERACTIVE TRENDS CHART FOR THE ACTIVE INTERVAL */}
          <div className="bg-slate-950 p-5 rounded-xl border border-slate-800/80 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/50 pb-3">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full animate-pulse ${changePercentage >= 0 ? "bg-emerald-400" : "bg-rose-400"}`}></span>
                  Wizualny Wykres Trendu ({intervals.find(i => i.id === activeInterval)?.label})
                </h4>
                <p className="text-[10px] text-slate-500 font-sans mt-0.5">
                  Przesuń kursor nad punkty wykresu, aby zobaczyć precyzyjny podgląd cenowy
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className={`text-xs font-mono px-2 py-0.5 rounded-md font-semibold ${changePercentage >= 0 ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/25" : "bg-rose-500/10 text-rose-400 border border-rose-500/25"
                  }`}>
                  {changePercentage >= 0 ? "↑ +" : "↓ "}{changePercentage.toFixed(2)}%
                </span>
                <span className="text-[10px] text-slate-500 font-mono">
                  {(() => {
                    const fmt = getAssetCurrencyFormat(selectedCoin, selectedCoin.assetType || "crypto");
                    return `Min-Max: ${fmt.prefix}${minPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}${fmt.suffix} - ${fmt.prefix}${maxPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}${fmt.suffix}`;
                  })()}
                </span>
              </div>
            </div>

            {/* Wskaźniki techniczne (Checkboxy) */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 bg-slate-900/40 rounded-lg border border-slate-800/60 text-xs font-mono">
              <span className="text-slate-400 font-bold uppercase tracking-wider text-[10px]">Wskaźniki:</span>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={showEMA20}
                  onChange={(e) => setShowEMA20(e.target.checked)}
                  className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500 bg-slate-950 w-3.5 h-3.5 cursor-pointer"
                />
                <span className="w-2.5 h-2.5 rounded-full bg-yellow-400 inline-block"></span>
                <span>EMA 20</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={showSMA50}
                  onChange={(e) => setShowSMA50(e.target.checked)}
                  className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500 bg-slate-950 w-3.5 h-3.5 cursor-pointer"
                />
                <span className="w-2.5 h-2.5 rounded-full bg-orange-500 inline-block"></span>
                <span>SMA 50</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={showEMA200}
                  onChange={(e) => setShowEMA200(e.target.checked)}
                  className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500 bg-slate-950 w-3.5 h-3.5 cursor-pointer"
                />
                <span className="w-2.5 h-2.5 rounded-full bg-fuchsia-500 inline-block"></span>
                <span>EMA 200</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={showBB}
                  onChange={(e) => setShowBB(e.target.checked)}
                  className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500 bg-slate-950 w-3.5 h-3.5 cursor-pointer"
                />
                <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 inline-block"></span>
                <span>Wstęgi Bollingera (BB)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={showMACD}
                  onChange={(e) => setShowMACD(e.target.checked)}
                  className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500 bg-slate-950 w-3.5 h-3.5 cursor-pointer"
                />
                <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 inline-block"></span>
                <span>MACD</span>
              </label>
            </div>

            {/* Indicator status badges + Pro Chart Toolbar (Type, Scale, Compare, Draw S/R, Zoom, PNG, Fullscreen) */}
            <div ref={chartWrapperRef} className={isFullscreen ? "bg-slate-950 p-4 flex flex-col gap-3 h-screen w-screen" : "space-y-3"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                {/* Chart Type */}
                <div className="flex bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                  {([
                    { id: "candles", label: "Świece" },
                    { id: "heikin", label: "Heikin-Ashi" },
                    { id: "line", label: "Linia" },
                    { id: "area", label: "Obszar" },
                  ] as const).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setChartType(t.id)}
                      className={`px-2 py-1 rounded transition cursor-pointer ${
                        chartType === t.id ? "bg-slate-800 text-cyan-400 font-bold" : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* Price Scale Mode */}
                <div className="flex bg-slate-950 border border-slate-800 rounded-lg p-0.5">
                  {([
                    { id: "normal", label: "Lin" },
                    { id: "log", label: "Log" },
                    { id: "percentage", label: "%" },
                  ] as const).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setScaleMode(m.id)}
                      disabled={Boolean(compareSymbol)}
                      className={`px-2 py-1 rounded transition cursor-pointer disabled:opacity-50 ${
                        (compareSymbol ? "percentage" : scaleMode) === m.id ? "bg-slate-800 text-indigo-400 font-bold" : "text-slate-400 hover:text-slate-200"
                      }`}
                      title={`Skala ${m.label}`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {/* Compare Benchmark */}
                <select
                  value={compareSymbol}
                  onChange={(e) => setCompareSymbol(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-[10px] font-mono text-slate-300 focus:outline-none focus:border-cyan-500 cursor-pointer"
                  title="Porównaj z benchmarkiem w skali %"
                >
                  <option value="">Porównaj: Brak</option>
                  <option value="CRYPTO-INDEX">vs CRYPTO-INDEX</option>
                  <option value="BTC">vs BTC</option>
                  <option value="WIG20">vs WIG20</option>
                  <option value="DAX">vs DAX 40</option>
                  <option value="FTSE100">vs FTSE 100</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => setIsDrawingSR((prev) => !prev)}
                  className={`flex items-center gap-1 px-2 py-1 rounded transition cursor-pointer ${
                    isDrawingSR ? "bg-amber-500/20 text-amber-300 border border-amber-500/50" : "text-slate-300 hover:text-amber-300 hover:bg-slate-800/70"
                  }`}
                  title="Kliknij na wykresie, aby postawić poziom wsparcia/oporu"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">{isDrawingSR ? "Kliknij wykres..." : "Rysuj S/R"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAxisLabels((prev) => !prev)}
                  className={`px-2 py-1 rounded transition cursor-pointer ${
                    showAxisLabels ? "bg-slate-800 text-cyan-400" : "text-slate-400 hover:text-slate-200"
                  }`}
                  title="Pokaż/ukryj etykiety EMA/BB na prawej osi cenowej"
                >
                  Oś
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomChart(0.7)}
                  className="flex items-center gap-1 px-2 py-1 rounded text-slate-300 hover:text-cyan-400 hover:bg-slate-800/70 transition cursor-pointer"
                  title="Przybliż wykres (scroll w górę)"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleZoomChart(1.4)}
                  className="flex items-center gap-1 px-2 py-1 rounded text-slate-300 hover:text-cyan-400 hover:bg-slate-800/70 transition cursor-pointer"
                  title="Oddal wykres (scroll w dół)"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleFitChart}
                  className="flex items-center gap-1 px-2 py-1 rounded text-slate-300 hover:text-emerald-400 hover:bg-slate-800/70 transition cursor-pointer"
                  title="Dopasuj wszystkie świece do szerokości wykresu"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleTakeScreenshot}
                  className="flex items-center gap-1 px-2 py-1 rounded text-slate-300 hover:text-cyan-400 hover:bg-slate-800/70 transition cursor-pointer"
                  title="Pobierz zrzut wykresu jako PNG"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  className="flex items-center gap-1 px-2 py-1 rounded text-slate-300 hover:text-indigo-400 hover:bg-slate-800/70 transition cursor-pointer"
                  title={isFullscreen ? "Zamknij pełny ekran" : "Pełny ekran"}
                >
                  {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* Unified Multi-Pane TradingView Chart + Floating OHLCV Legend */}
            <div className={`relative w-full bg-slate-950 rounded-lg overflow-hidden border border-slate-900/60 ${isDrawingSR ? "cursor-crosshair" : ""}`}>
              {crosshairInfo && (
                <div className="absolute top-2 left-2.5 z-10 pointer-events-none flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1 rounded-md bg-slate-900/80 backdrop-blur-sm border border-slate-800/80 text-[10px] font-mono">
                  <span className="text-slate-400 font-bold">{selectedCoin?.symbol}</span>
                  <span><span className="text-slate-500">O</span> <span className="text-slate-200">{crosshairInfo.open.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span></span>
                  <span><span className="text-slate-500">H</span> <span className="text-slate-200">{crosshairInfo.high.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span></span>
                  <span><span className="text-slate-500">L</span> <span className="text-slate-200">{crosshairInfo.low.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span></span>
                  <span><span className="text-slate-500">C</span> <span className={crosshairInfo.changePct >= 0 ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>{crosshairInfo.close.toLocaleString(undefined, { maximumFractionDigits: 4 })} ({crosshairInfo.changePct >= 0 ? "+" : ""}{crosshairInfo.changePct.toFixed(2)}%)</span></span>
                  {crosshairInfo.volume > 0 && (
                    <span><span className="text-slate-500">Vol</span> <span className="text-cyan-300">{crosshairInfo.volume.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span></span>
                  )}
                  {showEMA20 && crosshairInfo.ema20 ? <span className="text-yellow-400">EMA20 {crosshairInfo.ema20.toFixed(2)}</span> : null}
                  {showSMA50 && crosshairInfo.sma50 ? <span className="text-orange-400">SMA50 {crosshairInfo.sma50.toFixed(2)}</span> : null}
                  {typeof crosshairInfo.rsi === "number" ? <span className="text-amber-400">RSI {crosshairInfo.rsi.toFixed(1)}</span> : null}
                  {compareSymbol && typeof crosshairInfo.compareVal === "number" ? (
                    <span className="text-sky-400">{compareSymbol}: {crosshairInfo.compareVal.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  ) : null}
                </div>
              )}
              <div
                ref={chartContainerRef}
                style={{ height: `${isFullscreen ? Math.max(chartTotalHeight, window.innerHeight - 160) : chartTotalHeight}px` }}
                className="w-full"
              />
            </div>
            </div>

            {/* Panel dodawania linii wsparcia/oporu */}
            <div className="pt-3 border-t border-slate-800/65 space-y-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5 text-indigo-400" />
                Ręczne poziome linie ceny (Wsparcie / Opór):
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const priceNum = parseFloat(newCustomPrice);
                  if (isNaN(priceNum) || priceNum <= 0) return;
                  const isAlreadyAdded = customPriceLines.some(l => l.price === priceNum);
                  if (isAlreadyAdded) return;

                  const lineId = `line-${Date.now()}`;
                  const title = `${newCustomPriceColor === "#10b981" ? "Wsp" : newCustomPriceColor === "#ef4444" ? "Opór" : "Cena"} (${priceNum})`;
                  setCustomPriceLines([
                    ...customPriceLines,
                    { id: lineId, price: priceNum, color: newCustomPriceColor, title }
                  ]);
                  setNewCustomPrice("");
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1">
                  <span className="text-xs text-slate-500 font-mono">Cena:</span>
                  <input
                    type="number"
                    step="any"
                    required
                    value={newCustomPrice}
                    onChange={(e) => setNewCustomPrice(e.target.value)}
                    placeholder={`Np. ${selectedCoin.price}`}
                    className="bg-transparent text-xs text-white border-none outline-none w-28 font-mono"
                  />
                </div>
                <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-1">
                  <button
                    type="button"
                    onClick={() => setNewCustomPriceColor("#10b981")}
                    className={`w-5 h-5 rounded bg-emerald-500 border transition-all cursor-pointer ${newCustomPriceColor === "#10b981" ? "border-white scale-110" : "border-transparent opacity-60 hover:opacity-100"
                      }`}
                    title="Wsparcie (Zielony)"
                  />
                  <button
                    type="button"
                    onClick={() => setNewCustomPriceColor("#ef4444")}
                    className={`w-5 h-5 rounded bg-rose-500 border transition-all cursor-pointer ${newCustomPriceColor === "#ef4444" ? "border-white scale-110" : "border-transparent opacity-60 hover:opacity-100"
                      }`}
                    title="Opór (Czerwony)"
                  />
                  <button
                    type="button"
                    onClick={() => setNewCustomPriceColor("#eab308")}
                    className={`w-5 h-5 rounded bg-yellow-500 border transition-all cursor-pointer ${newCustomPriceColor === "#eab308" ? "border-white scale-110" : "border-transparent opacity-60 hover:opacity-100"
                      }`}
                    title="Neutralny (Żółty)"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-sans text-xs rounded-lg transition-all shadow-md cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Dodaj
                </button>
              </form>

              {customPriceLines.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {customPriceLines.map((line) => (
                    <div
                      key={line.id}
                      className="flex items-center gap-1.5 px-2 py-1 rounded bg-slate-900/80 border border-slate-800 text-[10px] font-mono"
                    >
                      <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: line.color }} />
                      <span className="text-slate-300">{line.title}</span>
                      <button
                        type="button"
                        onClick={() => setCustomPriceLines(customPriceLines.filter((l) => l.id !== line.id))}
                        className="text-slate-400 hover:text-rose-400 ml-1 font-bold font-sans cursor-pointer transition-colors"
                        title="Usuń linię"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCustomPriceLines([])}
                    className="text-[9px] text-rose-400 hover:text-rose-300 font-sans hover:underline cursor-pointer flex items-center gap-0.5 ml-2 mt-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    Wyczyść wszystkie
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Quick Stats Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 bg-slate-950/40 border border-slate-800/80 rounded-xl relative overflow-hidden">
              <div className="text-xs text-slate-500 uppercase tracking-wider font-mono">Zmiana Dobowa</div>
              <div className={`text-lg font-bold font-mono mt-1 ${selectedCoin.change24h >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                {selectedCoin.change24h >= 0 ? "+" : ""}{selectedCoin.change24h.toFixed(2)}%
              </div>
            </div>

            <div className="p-4 bg-slate-950/40 border border-slate-800/80 rounded-xl">
              <div className="text-xs text-slate-500 uppercase tracking-wider font-mono">Dzienny Szczyt</div>
              <div className="text-lg font-bold font-mono mt-1 text-slate-200">
                {(() => {
                  const fmt = getAssetCurrencyFormat(selectedCoin, selectedCoin.assetType || "crypto");
                  return `${fmt.prefix}${selectedCoin.high24h.toLocaleString(undefined, { maximumFractionDigits: 2 })}${fmt.suffix}`;
                })()}
              </div>
            </div>

            <div className="p-4 bg-slate-950/40 border border-slate-800/80 rounded-xl">
              <div className="text-xs text-slate-500 uppercase tracking-wider font-mono">Dzienny Wolumen</div>
              <div className="text-lg font-bold font-mono mt-1 text-slate-200">
                {selectedCoin.volume > 0 ? (
                  selectedCoin.volume.toLocaleString(undefined, { maximumFractionDigits: 0 })
                ) : (
                  <span
                    className="text-sm text-slate-400 font-normal"
                    title="Źródło Yahoo Finance nie udostępnia wolumenu dla tego instrumentu (np. indeksy GPW)"
                  >
                    Brak danych
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Technical Indicators Summary Grid */}
          {prices.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 animate-slide-up">
              {/* RSI card */}
              <div className="p-4 bg-slate-950/40 border border-slate-800/80 rounded-xl relative">
                <div className="flex items-center justify-between">
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider font-mono font-bold">RSI (14)</div>
                  <button
                    onClick={() => toggleGlossary("rsi")}
                    className="text-slate-600 hover:text-indigo-400 transition-colors cursor-pointer"
                    title="Zobacz definicję wskaźnika RSI"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className={`text-base font-bold font-mono mt-1 ${currentRsi >= 70 ? "text-rose-400" : currentRsi <= 30 ? "text-emerald-400" : "text-amber-400"
                  }`}>
                  {currentRsi.toFixed(1)}
                  <span className="text-[9px] font-sans font-medium ml-1.5 opacity-80 block">
                    {currentRsi >= 70 ? "Wykupienie" : currentRsi <= 30 ? "Wyprzedanie" : "Neutralny"}
                  </span>
                </div>
              </div>

              {/* EMA 200 card */}
              <div className="p-4 bg-slate-950/40 border border-slate-800/80 rounded-xl relative">
                <div className="flex items-center justify-between">
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider font-mono font-bold">
                    EMA 200 {fullEma.length < 200 && <span className="text-[8px] text-violet-400 lowercase">(fallback)</span>}
                  </div>
                  <button
                    onClick={() => toggleGlossary("ema")}
                    className="text-slate-600 hover:text-indigo-400 transition-colors cursor-pointer"
                    title="Zobacz definicję średniej EMA"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-base font-bold font-mono mt-1 text-slate-200">
                  {(() => {
                    const fmt = getAssetCurrencyFormat(selectedCoin, selectedCoin.assetType || "crypto");
                    return currentEma > 0
                      ? `${fmt.prefix}${currentEma.toLocaleString(undefined, { maximumFractionDigits: 2 })}${fmt.suffix}`
                      : "Obliczanie...";
                  })()}
                </div>
              </div>

              {/* S/R Zone card */}
              <div className="p-4 bg-slate-950/40 border border-slate-800/80 rounded-xl relative">
                <div className="flex items-center justify-between">
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider font-mono font-bold">Wsparcie / Opór</div>
                  <button
                    onClick={() => toggleGlossary("sr")}
                    className="text-slate-600 hover:text-indigo-400 transition-colors cursor-pointer"
                    title="Zobacz definicję poziomów wsparcia i oporu"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-2xs font-bold font-mono mt-1.5 text-slate-350 space-y-0.5">
                  {(() => {
                    const fmt = getAssetCurrencyFormat(selectedCoin, selectedCoin.assetType || "crypto");
                    return (
                      <>
                        <div><span className="text-emerald-400">S:</span> {fmt.prefix}{minPrice.toLocaleString()}{fmt.suffix}</div>
                        <div><span className="text-rose-400">R:</span> {fmt.prefix}{maxPrice.toLocaleString()}{fmt.suffix}</div>
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* Average Volume card */}
              <div className="p-4 bg-slate-950/40 border border-slate-800/80 rounded-xl relative">
                <div className="flex items-center justify-between">
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider font-mono font-bold">Śr. Wolumen ({activeInterval})</div>
                  <button
                    onClick={() => toggleGlossary("volume")}
                    className="text-slate-600 hover:text-indigo-400 transition-colors cursor-pointer"
                    title="Zobacz definicję wolumenu średniego"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-base font-bold font-mono mt-1 text-slate-200">
                  {(() => {
                    const nonZeroVols = volumes.filter((v) => typeof v === "number" && v > 0);
                    if (nonZeroVols.length === 0) {
                      return (
                        <span
                          className="text-sm text-slate-400 font-normal"
                          title="Źródło Yahoo Finance nie udostępnia wolumenu dla tego instrumentu w wybranym interwale"
                        >
                          Brak danych
                        </span>
                      );
                    }
                    const avgVol = nonZeroVols.reduce((a, b) => a + b, 0) / nonZeroVols.length;
                    return avgVol.toLocaleString(undefined, { maximumFractionDigits: 0 });
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="p-4 bg-rose-500/10 border border-rose-500/20 text-rose-300 rounded-xl text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <div>
                <span className="font-semibold">Błąd wyszukiwania:</span> {error}
              </div>
            </div>
          )}

          {/* AI Result View */}
          {!loading && !tipsText && !error && (
            <div className="p-8 bg-slate-950/20 border border-slate-800/50 rounded-xl text-center space-y-2">
              <HelpCircle className="w-8 h-8 text-slate-600 block mx-auto animate-pulse" />
              <p className="text-sm text-slate-400 font-medium">Brak aktywnego raportu dla {selectedCoin.name} ({activeInterval})</p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Kliknij przycisk <span className="text-indigo-400 font-semibold">"Generuj wskazówki AI"</span> powyżej, aby przeanalizować zachowanie aktywu w wybranym scenariuszu horyzontu czasowego.
              </p>
            </div>
          )}

          {loading && (
            <div className="py-16 flex flex-col items-center justify-center space-y-4">
              <div className="relative">
                <Loader2 className="w-12 h-12 text-indigo-500 animate-spin" />
                <Sparkles className="w-5 h-5 text-emerald-400 absolute top-0 right-0 animate-ping" />
              </div>
              <p className="text-sm text-slate-300 font-mono">Trwa przeczesywanie sieci i rynków dla {selectedCoin.symbol} ({activeInterval})...</p>
              <p className="text-xs text-slate-500 max-w-sm text-center leading-relaxed">
                Asystent Gemini analizuje czynniki fundamentalne, kluczowe wskaźniki techniczne, doniesienia prasowe i struktury cyklu dla wybranego horyzontu.
              </p>
            </div>
          )}

          {!loading && tipsText && (
            <div className="space-y-4">
              {structuredRec && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-xs font-bold uppercase px-3 py-1 rounded-full border ${structuredRec.recommendation === "KUPUJ"
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                      : structuredRec.recommendation === "SPRZEDAJ"
                        ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                        : structuredRec.recommendation === "OBSERWUJ"
                          ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                          : "bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
                    }`}>
                    {structuredRec.recommendation}
                  </span>
                  <span className="text-xs text-slate-400">
                    Ryzyko: <strong className="text-slate-200">{structuredRec.riskLevel}</strong>
                  </span>
                </div>
              )}
              <div className="p-4 bg-indigo-950/25 border border-indigo-900/50 rounded-xl flex items-center gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                <p className="text-xs text-slate-300 leading-relaxed">
                  <span className="font-semibold text-slate-100">Weryfikacja Kompletna:</span> Autonomiczny silnik analityczny podsumował wnioski rynkowe dla <strong className="text-indigo-300">{selectedCoin.name} ({selectedCoin.symbol})</strong> w horyzoncie <strong className="text-indigo-300">{activeInterval}</strong>.
                </p>
              </div>

              {/* Render the markdown properly with custom styled wrapper */}
              <div className="bg-slate-950/80 border border-slate-800/80 rounded-xl p-6 text-slate-300 text-sm leading-relaxed overflow-x-auto shadow-2xl">
                <div className="prose prose-invert max-w-none text-slate-300 antialiased space-y-4
                  prose-headings:text-slate-100 prose-headings:font-sans prose-headings:font-semibold
                  prose-strong:text-indigo-300 prose-strong:font-semibold prose-strong:font-mono
                  prose-ul:list-disc prose-ul:pl-5 prose-li:my-1 prose-p:my-2">
                  <ReactMarkdown>{tipsText}</ReactMarkdown>
                </div>

                <div className="flex justify-end mt-4 pt-4 border-t border-slate-800/60">
                  <button
                    onClick={() => setIsChatOpen(true)}
                    className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 hover:shadow-lg hover:shadow-indigo-600/15 text-white rounded-xl text-xs font-semibold cursor-pointer transition-all duration-200 shadow-md"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Zadaj pytanie AI (Dialog)</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Collapsible Indicator Glossary */}
          <div id="indicator-glossary" className="border-t border-slate-800/50 pt-5 mt-6 transition-all duration-300">
            <button
              onClick={() => {
                setShowGlossary(!showGlossary);
                if (showGlossary) {
                  setActiveGlossaryTab(null);
                }
              }}
              className="flex items-center gap-2 px-4 py-2.5 bg-slate-950/80 hover:bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white rounded-lg text-xs font-medium font-sans cursor-pointer transition-all duration-200 w-full sm:w-auto shadow-md"
            >
              <HelpCircle className="w-4 h-4 text-indigo-400" />
              <span>{showGlossary ? "Ukryj słownik wskaźników" : "Pokaż słownik i definicje wskaźników"}</span>
              <span className="text-[10px] font-mono opacity-50 ml-auto sm:ml-2">
                {showGlossary ? "▲" : "▼"}
              </span>
            </button>

            {showGlossary && (
              <div className="mt-4 p-5 bg-slate-950/60 border border-slate-850 rounded-xl space-y-4 animate-slide-up">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                      📖 Słownik i Metodologia Wskaźników
                    </h3>
                    <p className="text-2xs text-slate-400 mt-0.5">
                      Podręcznik pojęć analitycznych używanych w tym panelu (kliknij kartę wskaźnika, aby go zaznaczyć)
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* RSI Card */}
                  <div
                    onClick={() => setActiveGlossaryTab("rsi")}
                    className={`p-4 rounded-lg border transition-all duration-300 cursor-pointer ${activeGlossaryTab === "rsi"
                        ? "bg-indigo-950/20 border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.15)] animate-pulse"
                        : "bg-slate-900/40 border-slate-800 hover:bg-slate-900/60"
                      }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
                      <h4 className="text-xs font-bold font-mono text-slate-200">
                        RSI (14) — Wskaźnik Siły Względnej
                      </h4>
                    </div>
                    <div className="text-xs text-slate-400 space-y-2 leading-relaxed">
                      <p>
                        <strong className="text-slate-350">Co to jest:</strong> Oscylator momentum mierzący prędkość i zmianę ruchów cenowych w skali od 0 do 100 punktów.
                      </p>
                      <p>
                        <strong className="text-slate-350">Jak jest obliczany:</strong> Porównuje średni zysk do średniej straty z ostatnich 14 okresów według wykładniczej średniej kroczącej (funkcja <code className="text-indigo-300 font-mono text-[10px]">calculateRSIArray</code>).
                      </p>
                      <div className="text-slate-300">
                        <strong className="text-slate-350">Interpretacja:</strong>
                        <ul className="list-disc pl-4 mt-1 space-y-1">
                          <li><span className="text-rose-400 font-semibold">RSI &ge; 70</span>: Rynek wykupiony (overbought). Aktywo może być przewartościowane, rośnie ryzyko spadków.</li>
                          <li><span className="text-emerald-400 font-semibold">RSI &le; 30</span>: Rynek wyprzedany (oversold). Aktywo może być niedowartościowane, rośnie szansa na odbicie w górę.</li>
                          <li><span className="text-amber-400 font-semibold">30 - 70</span>: Poziom neutralny.</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* EMA 200 Card */}
                  <div
                    onClick={() => setActiveGlossaryTab("ema")}
                    className={`p-4 rounded-lg border transition-all duration-300 cursor-pointer ${activeGlossaryTab === "ema"
                        ? "bg-indigo-950/20 border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.15)] animate-pulse"
                        : "bg-slate-900/40 border-slate-800 hover:bg-slate-900/60"
                      }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-2 h-2 rounded-full bg-violet-400 animate-pulse"></span>
                      <h4 className="text-xs font-bold font-mono text-slate-200">
                        EMA 200 — Wykładnicza Średnia Krocząca
                      </h4>
                    </div>
                    <div className="text-xs text-slate-400 space-y-2 leading-relaxed">
                      <p>
                        <strong className="text-slate-350">Co to jest:</strong> Średnia cen z ostatnich 200 okresów, która nadaje większe znaczenie (wagę) nowszym cenom. Pozwala to na szybsze reagowanie na zmiany trendu niż zwykła średnia krocząca (SMA).
                      </p>
                      <p>
                        <strong className="text-slate-350">Jak jest obliczana:</strong> Wykorzystuje mnożnik wygładzający <code className="text-indigo-300 font-mono text-[10px]">k = 2 / (period + 1)</code>. W przypadku braku 200 punktów system zmniejsza okres automatycznie.
                      </p>
                      <div className="text-slate-300">
                        <strong className="text-slate-350">Interpretacja:</strong>
                        <ul className="list-disc pl-4 mt-1 space-y-1">
                          <li>Cena <span className="text-emerald-400 font-semibold">powyżej EMA 200</span> potwierdza trend wzrostowy (byczy) i działa jako potencjalne wsparcie.</li>
                          <li>Cena <span className="text-rose-400 font-semibold">poniżej EMA 200</span> potwierdza trend spadkowy (niedźwiedzi) i działa jako potencjalny opór.</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* Support / Resistance Card */}
                  <div
                    onClick={() => setActiveGlossaryTab("sr")}
                    className={`p-4 rounded-lg border transition-all duration-300 cursor-pointer ${activeGlossaryTab === "sr"
                        ? "bg-indigo-950/20 border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.15)] animate-pulse"
                        : "bg-slate-900/40 border-slate-800 hover:bg-slate-900/60"
                      }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                      <h4 className="text-xs font-bold font-mono text-slate-200">
                        Wsparcie i Opór (S/R)
                      </h4>
                    </div>
                    <div className="text-xs text-slate-400 space-y-2 leading-relaxed">
                      <p>
                        <strong className="text-slate-350">Co to jest:</strong> Kluczowe poziomy cenowe, na których historycznie koncentruje się popyt (wsparcie) lub podaż (opór), co utrudnia cenie przejście poniżej lub powyżej tych wartości.
                      </p>
                      <p>
                        <strong className="text-slate-350">Jak są obliczane:</strong> Aplikacja analizuje wybrany interwał czasowy i wyznacza wsparcie (S) jako absolutne minimum cenowe (`minPrice`) oraz opór (R) jako maksimum cenowe (`maxPrice`).
                      </p>
                      <div className="text-slate-300">
                        <strong className="text-slate-350">Interpretacja:</strong>
                        <ul className="list-disc pl-4 mt-1 space-y-1">
                          <li><span className="text-emerald-400 font-semibold">Wsparcie (S)</span>: Strefa, w której kupujący zaczynają dominować rynkowo. Jeśli cena ją przebije w dół, spadki mogą przyspieszyć.</li>
                          <li><span className="text-rose-400 font-semibold">Opór (R)</span>: Strefa realizacji zysków. Jeśli cena ją przebije w górę, otwiera to drogę do nowych szczytów (wybicie).</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* Volume Card */}
                  <div
                    onClick={() => setActiveGlossaryTab("volume")}
                    className={`p-4 rounded-lg border transition-all duration-300 cursor-pointer ${activeGlossaryTab === "volume"
                        ? "bg-indigo-950/20 border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.15)] animate-pulse"
                        : "bg-slate-900/40 border-slate-800 hover:bg-slate-900/60"
                      }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse"></span>
                      <h4 className="text-xs font-bold font-mono text-slate-200">
                        Średni Wolumen
                      </h4>
                    </div>
                    <div className="text-xs text-slate-400 space-y-2 leading-relaxed">
                      <p>
                        <strong className="text-slate-350">Co to jest:</strong> Przeciętna ilość jednostek aktywa handlowana w pojedynczej świecy w ramach wybranego horyzontu czasowego.
                      </p>
                      <p>
                        <strong className="text-slate-350">Jak jest obliczany:</strong> Średnia arytmetyczna wszystkich zarejestrowanych wolumenów świec w wybranym przedziale.
                      </p>
                      <div className="text-slate-300">
                        <strong className="text-slate-350">Interpretacja:</strong>
                        <ul className="list-disc pl-4 mt-1 space-y-1">
                          <li>Ruchy cenowe poparte wolumenem **powyżej średniej** wskazują na wysokie zainteresowanie inwestorów (np. wejście dużego kapitału) i są bardziej wiarygodne.</li>
                          <li>Niski wolumen przy ruchach cenowych oznacza brak przekonania rynku, co zwiększa ryzyko fałszywych sygnałów.</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* MACD Card */}
                  <div
                    onClick={() => setActiveGlossaryTab("macd")}
                    className={`p-4 rounded-lg border transition-all duration-300 cursor-pointer ${activeGlossaryTab === "macd"
                        ? "bg-indigo-950/20 border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.15)] animate-pulse"
                        : "bg-slate-900/40 border-slate-800 hover:bg-slate-900/60"
                      }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse"></span>
                      <h4 className="text-xs font-bold font-mono text-slate-200">
                        MACD — Zbieżność/Rozbieżność Średnich Kroczących
                      </h4>
                    </div>
                    <div className="text-xs text-slate-400 space-y-2 leading-relaxed">
                      <p>
                        <strong className="text-slate-350">Co to jest:</strong> Wskaźnik pędu (momentum) śledzący trend, pokazujący relację pomiędzy dwoma wykładniczymi średnimi kroczącymi ceny.
                      </p>
                      <p>
                        <strong className="text-slate-350">Jak jest obliczany:</strong> Linia MACD to różnica między EMA 12 a EMA 26. Linia Sygnału to EMA 9 wyznaczona z samej linii MACD.
                      </p>
                      <div className="text-slate-300">
                        <strong className="text-slate-350">Interpretacja:</strong>
                        <ul className="list-disc pl-4 mt-1 space-y-1">
                          <li>Sygnał kupna: Linia MACD przecina linię Sygnału od dołu.</li>
                          <li>Sygnał sprzedaży: Linia MACD przecina linię Sygnału od góry.</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* BB Upper Card */}
                  <div
                    onClick={() => setActiveGlossaryTab("bbupper")}
                    className={`p-4 rounded-lg border transition-all duration-300 cursor-pointer ${activeGlossaryTab === "bbupper"
                        ? "bg-indigo-950/20 border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.15)] animate-pulse"
                        : "bg-slate-900/40 border-slate-800 hover:bg-slate-900/60"
                      }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse"></span>
                      <h4 className="text-xs font-bold font-mono text-slate-200">
                        Górna Wstęga Bollingera (BB Upper)
                      </h4>
                    </div>
                    <div className="text-xs text-slate-400 space-y-2 leading-relaxed">
                      <p>
                        <strong className="text-slate-350">Co to jest:</strong> Górna granica zmienności we wskaźniku Wstęg Bollingera, która określa statystyczne ekstrema cenowe.
                      </p>
                      <p>
                        <strong className="text-slate-350">Jak jest obliczana:</strong> Średnia SMA (20) plus dwa odchylenia standardowe cen zamknięcia z tego samego okresu.
                      </p>
                      <div className="text-slate-300">
                        <strong className="text-slate-350">Interpretacja:</strong>
                        <ul className="list-disc pl-4 mt-1 space-y-1">
                          <li>Zbliżenie ceny do BB Upper wskazuje na lokalne wykupienie aktywa.</li>
                          <li>W trendzie bocznym wstęga działa jako silny dynamiczny opór.</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* BB Lower Card */}
                  <div
                    onClick={() => setActiveGlossaryTab("bblower")}
                    className={`p-4 rounded-lg border transition-all duration-300 cursor-pointer ${activeGlossaryTab === "bblower"
                        ? "bg-indigo-950/20 border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.15)] animate-pulse"
                        : "bg-slate-900/40 border-slate-800 hover:bg-slate-900/60"
                      }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
                      <h4 className="text-xs font-bold font-mono text-slate-200">
                        Dolna Wstęga Bollingera (BB Lower)
                      </h4>
                    </div>
                    <div className="text-xs text-slate-400 space-y-2 leading-relaxed">
                      <p>
                        <strong className="text-slate-350">Co to jest:</strong> Dolny próg zmienności statystycznej we wskaźniku Wstęg Bollingera.
                      </p>
                      <p>
                        <strong className="text-slate-350">Jak jest obliczana:</strong> Średnia SMA (20) minus dwa odchylenia standardowe cen zamknięcia.
                      </p>
                      <div className="text-slate-300">
                        <strong className="text-slate-350">Interpretacja:</strong>
                        <ul className="list-disc pl-4 mt-1 space-y-1">
                          <li>Dotknięcie BB Lower sugeruje wyprzedanie rynku i szansę na odreagowanie (odrzucenie ceny w górę).</li>
                          <li>W konsolidacji działa jako dynamiczne wsparcie.</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* EMA 20 Card */}
                  <div
                    onClick={() => setActiveGlossaryTab("ema20")}
                    className={`p-4 rounded-lg border transition-all duration-300 cursor-pointer ${activeGlossaryTab === "ema20"
                        ? "bg-indigo-950/20 border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.15)] animate-pulse"
                        : "bg-slate-900/40 border-slate-800 hover:bg-slate-900/60"
                      }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-2 h-2 rounded-full bg-pink-400 animate-pulse"></span>
                      <h4 className="text-xs font-bold font-mono text-slate-200">
                        EMA 20 — Szybka Wykładnicza Średnia
                      </h4>
                    </div>
                    <div className="text-xs text-slate-400 space-y-2 leading-relaxed">
                      <p>
                        <strong className="text-slate-350">Co to jest:</strong> Średnia krocząca z 20 okresów reagująca z wysoką wrażliwością na najnowszy ruch ceny.
                      </p>
                      <p>
                        <strong className="text-slate-350">Jak jest obliczana:</strong> Przypisuje geometrycznie malejące wagi cenom z ostatnich 20 świec.
                      </p>
                      <div className="text-slate-300">
                        <strong className="text-slate-350">Interpretacja:</strong>
                        <ul className="list-disc pl-4 mt-1 space-y-1">
                          <li>Wspiera identyfikację mikrotrendów i krótkoterminowego pędu.</li>
                          <li>Przecięcie ceny nad EMA 20 potwierdza lokalne bycze momentum.</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* SMA 50 Card */}
                  <div
                    onClick={() => setActiveGlossaryTab("sma50")}
                    className={`p-4 rounded-lg border transition-all duration-300 cursor-pointer ${activeGlossaryTab === "sma50"
                        ? "bg-indigo-950/20 border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.15)] animate-pulse"
                        : "bg-slate-900/40 border-slate-800 hover:bg-slate-900/60"
                      }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="w-2 h-2 rounded-full bg-orange-400 animate-pulse"></span>
                      <h4 className="text-xs font-bold font-mono text-slate-200">
                        SMA 50 — Prosta Średnia Krocząca
                      </h4>
                    </div>
                    <div className="text-xs text-slate-400 space-y-2 leading-relaxed">
                      <p>
                        <strong className="text-slate-350">Co to jest:</strong> Klasyczny wskaźnik określający trend w średnim horyzoncie czasowym.
                      </p>
                      <p>
                        <strong className="text-slate-350">Jak jest obliczana:</strong> Średnia arytmetyczna cen zamknięcia z ostatnich 50 świec.
                      </p>
                      <div className="text-slate-300">
                        <strong className="text-slate-350">Interpretacja:</strong>
                        <ul className="list-disc pl-4 mt-1 space-y-1">
                          <li>Działa jako kluczowa linia wsparcia lub oporu średnioterminowego.</li>
                          <li>Gdy cena oscyluje nad SMA 50, przewagę na rynku mają kupujący.</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {selectedCoin && (
        <AnalysisChatModal
          isOpen={isChatOpen}
          onClose={() => setIsChatOpen(false)}
          coinSymbol={selectedCoin.symbol}
          coinName={selectedCoin.name}
          currentPrice={selectedCoin.price}
          change24h={selectedCoin.change24h}
          interval={activeInterval}
          assetType={selectedCoin.assetType || "crypto"}
          tipsText={tipsText}
          metrics={lastAnalysis?.metrics || null}
          onChat={onChat}
        />
      )}
    </div>
  );
};

export const TechnicalAnalysis = React.memo(
  TechnicalAnalysisComponent,
  (prevProps, nextProps) =>
    prevProps.selectedCoin?.symbol === nextProps.selectedCoin?.symbol &&
    prevProps.selectedCoin?.assetType === nextProps.selectedCoin?.assetType &&
    prevProps.portfolio === nextProps.portfolio &&
    prevProps.onGetTips === nextProps.onGetTips &&
    prevProps.onChat === nextProps.onChat
);
