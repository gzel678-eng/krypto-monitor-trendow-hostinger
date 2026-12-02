import React, { useState, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import { CryptoData, PriceAlert, PortfolioCoin, PortfolioHistoryPoint, SearchTrendResult, NotificationLog, AssetType } from "./types";
const PortfolioHistory = React.lazy(() => import("./components/PortfolioHistory").then((m) => ({ default: m.PortfolioHistory })));
const MainPriceChart = React.lazy(() => import("./components/MainPriceChart").then((m) => ({ default: m.MainPriceChart })));
import { fetchHistoricalCached } from "./utils/historicalCache";
import { playAlertSound } from "./utils/audio";
import { getVerifiedPrice } from "./utils/portfolioValuation";
import { getAssetCurrencyFormat } from "./utils/assetFormat";
import {
  buildAiRequestHeaders,
  getEffectiveProviderLabel,
  getStoredLlmProvider,
  setStoredLlmProvider,
  type LlmProviderChoice,
} from "./utils/aiHeaders";
const AiProviderSettings = React.lazy(() => import("./components/AiProviderSettings"));
import { CryptoList } from "./components/CryptoList";
const TechnicalAnalysis = React.lazy(() => import("./components/TechnicalAnalysis").then((m) => ({ default: m.TechnicalAnalysis })));
const MarketNews = React.lazy(() => import("./components/MarketNews").then((m) => ({ default: m.MarketNews })));
const ExpertConsensusWidget = React.lazy(() => import("./components/ExpertConsensusWidget").then((m) => ({ default: m.ExpertConsensusWidget })));
import { IndexConstituentsWidget } from "./components/IndexConstituentsWidget";
import { ThemeSelector } from "./components/ThemeSelector";
import { applyTheme, getStoredThemeId, type ThemeId } from "./utils/themes";
const BacktesterWidget = React.lazy(() => import("./components/BacktesterWidget").then((m) => ({ default: m.BacktesterWidget })));
const InvestorJournal = React.lazy(() => import("./components/InvestorJournal").then((m) => ({ default: m.InvestorJournal })));
import { detectPatterns } from "./utils/patternRecognition";
const DCAOptimizerWidget = React.lazy(() => import("./components/DCAOptimizerWidget").then((m) => ({ default: m.DCAOptimizerWidget })));
import {
  TrendingUp,
  TrendingDown,
  Bell,
  BellOff,
  Zap,
  RefreshCw,
  Search,
  ExternalLink,
  Volume2,
  HelpCircle,
  Sliders,
  Sparkles,
  Newspaper,
  AlertTriangle,
  Briefcase,
  History,
  Check,
  Plus,
  Trash2,
  Snowflake,
  Play,
  FlaskConical,
  BookOpen,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

import {
  calculateEMA,
  calculateRSI as calculateRSIArray,
  calculateMACDSeries as calculateMACD,
} from "./utils/technicalIndicators";

function FooterClock() {
  const [currentDateTime, setCurrentDateTime] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentDateTime(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <span className="hidden md:inline">
      Aktualna data i godzina: {currentDateTime.toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric" })} {currentDateTime.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
    </span>
  );
}

export default function App() {
  // --- States ---
  const [scrollProgress, setScrollProgress] = useState<number>(0);
  const mainScrollRef = React.useRef<HTMLElement | null>(null);

  const handleMainScroll = () => {
    if (!mainScrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = mainScrollRef.current;
    const maxScroll = scrollHeight - clientHeight;
    if (maxScroll > 0) {
      setScrollProgress(Math.min(100, Math.max(0, (scrollTop / maxScroll) * 100)));
    } else {
      setScrollProgress(0);
    }
  };
  // --- States ---
  const [activeAssetTab, setActiveAssetTab] = useState<AssetType>(() => {
    const saved = localStorage.getItem("activeAssetTab");
    return (saved === "crypto" || saved === "gpw" || saved === "eu") ? saved : "crypto";
  });
  const [usdPlnRate, setUsdPlnRate] = useState<number>(4.0);
  const [portfolioCurrency, setPortfolioCurrency] = useState<"PLN" | "USD">("PLN");

  useEffect(() => {
    fetch("/api/forex/usd-pln")
      .then(res => res.json())
      .then(data => {
        if (data.success && typeof data.rate === "number") {
          setUsdPlnRate(data.rate);
        }
      })
      .catch(err => console.error("Failed to fetch USD/PLN rate:", err));
  }, []);

  const urlBase64ToUint8Array = (base64String: string) => {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding)
      .replace(/\-/g, "+")
      .replace(/_/g, "/");

    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);

    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  };

  const subscribeUserToPush = async () => {
    if (!("serviceWorker" in navigator)) return;
    try {
      const keyRes = await fetch("/api/push/public-key");
      const keyData = await keyRes.json();
      if (!keyData?.publicKey) {
        console.error("Failed to fetch VAPID public key");
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const subscribeOptions = {
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
      };
      const subscription = await registration.pushManager.subscribe(subscribeOptions);

      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription)
      });
      console.log("User successfully subscribed to push notifications");
    } catch (err) {
      console.error("Failed to subscribe user to push:", err);
    }
  };

  useEffect(() => {
    localStorage.setItem("activeAssetTab", activeAssetTab);
  }, [activeAssetTab]);
  const [coins, setCoins] = useState<CryptoData[]>([]);
  const [gpwAssets, setGpwAssets] = useState<CryptoData[]>([]);
  const [euAssets, setEuAssets] = useState<CryptoData[]>([]);
  const [selectedCoin, setSelectedCoin] = useState<CryptoData | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isUpdatesFrozen, setIsUpdatesFrozen] = useState<boolean>(false);
  const [streamConnected, setStreamConnected] = useState(false);

  // Alerts State
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [alertsHistory, setAlertsHistory] = useState<PriceAlert[]>([]);

  const [newAlertSymbol, setNewAlertSymbol] = useState("BTC");
  const [newAlertPrice, setNewAlertPrice] = useState("");
  const [newAlertCondition, setNewAlertCondition] = useState<"ABOVE" | "BELOW">("ABOVE");
  const [newAlertType, setNewAlertType] = useState<"PRICE" | "RSI" | "EMA">("PRICE");
  const [newAlertInterval, setNewAlertInterval] = useState("24H");
  const [newAlertIndicatorPeriod, setNewAlertIndicatorPeriod] = useState("14");

  useEffect(() => {
    if (newAlertType === "RSI") {
      setNewAlertIndicatorPeriod("14");
    } else if (newAlertType === "EMA") {
      setNewAlertIndicatorPeriod("200");
    }
  }, [newAlertType]);

  // Portfolio & Transaction State
  const [portfolio, setPortfolio] = useState<PortfolioCoin[]>([]);
  const [portfolioHistory, setPortfolioHistory] = useState<PortfolioHistoryPoint[]>([]);
  const [portfolioTrackingStartedAt, setPortfolioTrackingStartedAt] = useState<string | null>(null);
  const [portfolioFirstTransactionAt, setPortfolioFirstTransactionAt] = useState<string | null>(null);
  const [portfolioBackfillRunning, setPortfolioBackfillRunning] = useState(false);
  const [portfolioBackfillErrors, setPortfolioBackfillErrors] = useState<string[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [portfolioTab, setPortfolioTab] = useState<"holdings" | "transactions" | "add">("holdings");
  const [newTxSymbol, setNewTxSymbol] = useState("BTC");
  const [newTxType, setNewTxType] = useState<"BUY" | "SELL">("BUY");
  const [newTxAmount, setNewTxAmount] = useState("");
  const [newTxPrice, setNewTxPrice] = useState("");
  const [newTxFee, setNewTxFee] = useState("");
  const [newTxNotes, setNewTxNotes] = useState("");
  const [newTxEmotion, setNewTxEmotion] = useState<"CALM" | "FOMO" | "GREED" | "FEAR" | "PANIC">("CALM");
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => {
    return localStorage.getItem("isDemoMode") === "true";
  });

  useEffect(() => {
    localStorage.setItem("isDemoMode", String(isDemoMode));
  }, [isDemoMode]);

  useEffect(() => {
    setPortfolioHistory([]);
    setPortfolioTrackingStartedAt(null);
    setPortfolioBackfillErrors([]);
    let active = true;
    let timer: number;
    const loadHistory = async (start = false) => {
      window.clearTimeout(timer);
      let retryIn = 60000;
      try {
        const url = `${start ? "/api/portfolio/history/start" : "/api/portfolio/history"}?isDemo=${isDemoMode}`;
        const response = await fetch(url, start ? { method: "POST" } : undefined);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (active && data.success) {
          setPortfolioTrackingStartedAt(data.startedAt);
          setPortfolioFirstTransactionAt(data.firstTransactionAt);
          setPortfolioBackfillRunning(!!data.backfillRunning);
          setPortfolioBackfillErrors(data.backfillErrors || []);
          setPortfolioHistory(data.points);
          if (data.backfillRunning) retryIn = 5000;
        }
      } catch (error) {
        console.error("Failed to load portfolio history:", error);
      } finally {
        if (active) timer = window.setTimeout(() => loadHistory(), retryIn);
      }
    };
    loadHistory(true);
    const refresh = () => loadHistory();
    window.addEventListener("portfolio-history-updated", refresh);
    return () => { active = false; window.clearTimeout(timer); window.removeEventListener("portfolio-history-updated", refresh); };
  }, [isDemoMode]);
  const [portfolioSuccessMsg, setPortfolioSuccessMsg] = useState("");

  // Collapsible sidebar state
  const [isRightPanelCollapsed, setIsRightPanelCollapsed] = useState<boolean>(() => {
    return localStorage.getItem("isRightPanelCollapsed") === "true";
  });
  const [rightPanelTab, setRightPanelTab] = useState<"alerts" | "portfolio" | "dca" | "logs">(() => {
    const saved = localStorage.getItem("rightPanelTab");
    return saved === "portfolio" || saved === "dca" || saved === "logs" ? saved : "alerts";
  });

  useEffect(() => {
    localStorage.setItem("isRightPanelCollapsed", String(isRightPanelCollapsed));
  }, [isRightPanelCollapsed]);

  useEffect(() => {
    localStorage.setItem("rightPanelTab", rightPanelTab);
  }, [rightPanelTab]);

  const [llmProvider, setLlmProvider] = useState<LlmProviderChoice>(() => getStoredLlmProvider());
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [themeId, setThemeId] = useState<ThemeId>(() => getStoredThemeId());

  useEffect(() => {
    applyTheme(themeId);
  }, [themeId]);

  // Trends & Search Grounding State
  const [searchKeyword, setSearchKeyword] = useState("referendum kraków");
  const [trendAnalysis, setTrendAnalysis] = useState<SearchTrendResult | null>(null);
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendError, setTrendError] = useState("");

  // Notifications Log
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);

  // Audio & Push Toggle Settings
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushPermissionStatus, setPushPermissionStatus] = useState("default");

  // Active view constraints for dense graphs
  const [chartInterval, setChartInterval] = useState<"1H" | "4H" | "1D" | "1W">("1D");

  // Main viewport layout tabs
  const [activeMainTab, setActiveMainTab] = useState<"dashboard" | "news" | "backtest" | "journal">(() => {
    const saved = localStorage.getItem("activeMainTab");
    return (saved === "dashboard" || saved === "news" || saved === "backtest" || saved === "journal") ? saved : "dashboard";
  });

  useEffect(() => {
    localStorage.setItem("activeMainTab", activeMainTab);
  }, [activeMainTab]);

  useEffect(() => {
    if (selectedCoin) {
      localStorage.setItem("selectedCoinSymbol", selectedCoin.symbol);
    }
  }, [selectedCoin]);

  // Custom coin selector handler to ensure tab is set to dashboard and view scrolls cleanly to AI Analysis
  const handleSelectCoin = (coin: CryptoData) => {
    setSelectedCoin(coin);
    setActiveMainTab("dashboard");
    setTimeout(() => {
      const section = document.getElementById("technical-analysis-section");
      if (section) {
        section.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 100);
  };

  // Helper to add notification from child components
  const trackCustomNotification = React.useCallback(async (title: string, body: string, type: "system" | "news" | "price_alert" | "portfolio" | "trend") => {
    try {
      const response = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, body, type }),
      });
      const res = await response.json();
      if (res.success) {
        setNotifications((prev) => [res.notification, ...prev]);
        if (soundEnabledRef.current) playAlertSound();
      }
    } catch (err) {
      console.error("Failed to add notification:", err);
    }
  }, []);

  const alertsRef = React.useRef<PriceAlert[]>([]);
  const soundEnabledRef = React.useRef(soundEnabled);
  const pushEnabledRef = React.useRef(pushEnabled);
  const isUpdatesFrozenRef = React.useRef(isUpdatesFrozen);

  useEffect(() => {
    alertsRef.current = alerts;
  }, [alerts]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    pushEnabledRef.current = pushEnabled;
  }, [pushEnabled]);

  useEffect(() => {
    isUpdatesFrozenRef.current = isUpdatesFrozen;
  }, [isUpdatesFrozen]);

  const syncBackendData = async () => {
    try {
      const [alertsRes, notifsRes, historyRes] = await Promise.all([
        fetch("/api/alerts").then((r) => r.json()),
        fetch("/api/notifications").then((r) => r.json()),
        fetch("/api/alerts/history").then((r) => r.json()),
      ]);
      if (alertsRes.success) {
        const newAlerts = alertsRes.alerts as PriceAlert[];
        const oldAlerts = alertsRef.current;

        // Detect newly triggered alerts
        const newlyTriggered = newAlerts.filter((newAl) => {
          const prev = oldAlerts.find((oldAl) => oldAl.id === newAl.id);
          return prev && prev.isActive && !newAl.isActive;
        });

        if (newlyTriggered.length > 0) {
          if (soundEnabledRef.current) playAlertSound();
          if (pushEnabledRef.current && "Notification" in window && Notification.permission === "granted") {
            newlyTriggered.forEach((alert) => {
              const curPref = alert.assetType === "gpw" ? "" : "$";
              const curSign = alert.assetType === "gpw" ? " zł" : "";

              let pushTitle = `🔔 Alert Cenowy: ${alert.symbol}`;
              let pushBody = `Cena ${alert.symbol} osiągnęła poziom ${curPref}${alert.targetPrice.toLocaleString()}${curSign}!`;

              if (alert.alertType === "RSI") {
                pushTitle = `📈 Alert RSI: ${alert.symbol}`;
                pushBody = `RSI (${alert.indicatorPeriod || 14}) dla ${alert.symbol} osiągnął ${alert.triggerValue} (${alert.interval || "24H"})`;
              } else if (alert.alertType === "EMA") {
                pushTitle = `📉 Alert EMA: ${alert.symbol}`;
                pushBody = `Cena ${alert.symbol} przecięła linię EMA ${alert.indicatorPeriod || 200} na interwale ${alert.interval || "24H"}`;
              }

              new Notification(pushTitle, {
                body: pushBody,
                icon: "/favicon.ico",
              });
            });
          }
        }
        setAlerts(newAlerts);
      }
      if (notifsRes.success) {
        setNotifications(notifsRes.notifications);
      }
      if (historyRes.success) {
        setAlertsHistory(historyRes.alertsHistory || []);
      }
    } catch (err) {
      console.error("Failed to sync alerts/notifications:", err);
    }
  };

  // --- Initial Setup & Server-Sent Events (SSE) streaming ---
  useEffect(() => {
    fetchPortfolio(isDemoMode);
  }, [isDemoMode]);

  useEffect(() => {
    // 1. Initial REST fetches
    fetchPortfolio(isDemoMode);
    fetchTransactions();
    syncBackendData();

    // 2. Open Server-Sent Events stream
    const eventSource = new EventSource("/api/prices/stream");
    eventSource.onopen = () => setStreamConnected(true);

    eventSource.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);

        if (isUpdatesFrozenRef.current && (payload.type === "crypto_price" || payload.type === "crypto_prices" || payload.type === "gpw_prices" || payload.type === "eu_prices")) {
          return;
        }

        if (payload.type === "initial") {
          const crypto = (payload.crypto || []).map((c: any) => ({ ...c, assetType: "crypto" }));
          const gpw = (payload.gpw || []).map((g: any) => ({ ...g, assetType: "gpw" }));
          const eu = (payload.eu || []).map((e: any) => ({ ...e, assetType: "eu" }));
          setCoins(crypto);
          setGpwAssets(gpw);
          if (eu.length > 0) setEuAssets(eu);
        } else if (payload.type === "crypto_price") {
          const coinData = { ...payload.data, assetType: "crypto" };
          setCoins((prev) => {
            const exists = prev.some((c) => c.symbol === coinData.symbol);
            if (exists) {
              return prev.map((c) => (c.symbol === coinData.symbol ? coinData : c));
            } else {
              return [...prev, coinData];
            }
          });
        } else if (payload.type === "crypto_prices") {
          const crypto = (payload.data || []).map((c: any) => ({ ...c, assetType: "crypto" }));
          setCoins(crypto);
        } else if (payload.type === "gpw_prices") {
          const gpw = (payload.data || []).map((g: any) => ({ ...g, assetType: "gpw" }));
          setGpwAssets(gpw);
        } else if (payload.type === "eu_prices") {
          const eu = (payload.data || []).map((e: any) => ({ ...e, assetType: "eu" }));
          setEuAssets(eu);
        } else if (payload.type === "notification") {
          setNotifications((prev) => [payload.data, ...prev]);
          if (soundEnabledRef.current) playAlertSound();
          if (pushEnabledRef.current && "Notification" in window && Notification.permission === "granted") {
            new Notification(payload.data.title, {
              body: payload.data.body,
              icon: "/favicon.ico",
            });
          }
          // Sync alerts to reflect triggered status
          syncBackendData();
        }
      } catch (err) {
        console.error("Error parsing SSE event data:", err);
      }
    };

    eventSource.onerror = (err) => {
      console.error("SSE stream connection error; reconnecting...", err);
      setStreamConnected(false);
    };

    // 3. Fallback polling for alerts & notifications only (every 30s to keep background sync healthy)
    const backupSync = setInterval(syncBackendData, 30000);

    // Initial browser permission check
    if ("Notification" in window) {
      setPushPermissionStatus(Notification.permission);
      if (Notification.permission === "granted") {
        setPushEnabled(true);
      }
    }

    return () => {
      eventSource.close();
      clearInterval(backupSync);
    };
  }, []);

  useEffect(() => {
    setStoredLlmProvider(llmProvider);
  }, [llmProvider]);

  // Reset symbols when tab changes
  useEffect(() => {
    if (activeAssetTab === "crypto") {
      setNewAlertSymbol("BTC");
      setNewTxSymbol("BTC");
    } else if (activeAssetTab === "gpw") {
      setNewAlertSymbol("WIG20");
      setNewTxSymbol("WIG20");
    } else {
      setNewAlertSymbol("DAX");
      setNewTxSymbol("DAX");
      if (euAssets.length === 0) {
        void fetchEuPrices();
      }
    }
  }, [activeAssetTab]);

  // Sync selected coin data when prices change or activeAssetTab changes
  useEffect(() => {
    const savedSymbol = localStorage.getItem("selectedCoinSymbol");
    if (activeAssetTab === "crypto" && coins.length > 0) {
      if (!selectedCoin || selectedCoin.assetType !== "crypto") {
        const targetSymbol = savedSymbol || "BTC";
        const found = coins.find(c => c.symbol === targetSymbol) || coins.find(c => c.symbol === "BTC");
        if (found) setSelectedCoin(found);
      } else {
        const updated = coins.find(c => c.symbol === selectedCoin.symbol);
        if (updated) setSelectedCoin(updated);
      }
    } else if (activeAssetTab === "gpw" && gpwAssets.length > 0) {
      if (!selectedCoin || selectedCoin.assetType !== "gpw") {
        const targetSymbol = savedSymbol || "WIG20";
        const found = gpwAssets.find(c => c.symbol === targetSymbol) || gpwAssets.find(c => c.symbol === "WIG20");
        if (found) setSelectedCoin(found);
      } else {
        const updated = gpwAssets.find(c => c.symbol === selectedCoin.symbol);
        if (updated) setSelectedCoin(updated);
      }
    } else if (activeAssetTab === "eu" && euAssets.length > 0) {
      if (!selectedCoin || selectedCoin.assetType !== "eu") {
        const targetSymbol = savedSymbol || "DAX";
        const found = euAssets.find(c => c.symbol === targetSymbol) || euAssets.find(c => c.symbol === "DAX") || euAssets[0];
        if (found) setSelectedCoin(found);
      } else {
        const updated = euAssets.find(c => c.symbol === selectedCoin.symbol);
        if (updated) setSelectedCoin(updated);
      }
    }
  }, [coins, gpwAssets, euAssets, activeAssetTab]);

  const [mainChartData, setMainChartData] = useState<{
    prices: number[];
    volumes: number[];
    labels: string[];
    timestamps?: number[];
    loading: boolean;
    opens?: number[];
    highs?: number[];
    lows?: number[];
  }>({
    prices: [],
    volumes: [],
    labels: [],
    loading: false,
  });

  useEffect(() => {
    if (!selectedCoin) return;
    let isMounted = true;
    setMainChartData(prev => ({ ...prev, loading: true }));

    let apiInterval = "24H";
    if (chartInterval === "1H") apiInterval = "1H";
    else if (chartInterval === "4H") apiInterval = "4H";
    else if (chartInterval === "1D") apiInterval = "24H";
    else if (chartInterval === "1W") apiInterval = "7D";

    const symbolParam = selectedCoin.symbol;
    const assetTypeParam = (selectedCoin.assetType as "crypto" | "gpw") || "crypto";

    fetchHistoricalCached(symbolParam, apiInterval, assetTypeParam)
      .then(data => {
        if (isMounted) {
          if (data.success && data.prices && data.prices.length > 0) {
            setMainChartData({
              prices: data.prices,
              volumes: data.volumes || [],
              labels: data.labels || [],
              timestamps: data.timestamps || [],
              loading: false,
              opens: data.opens || [],
              highs: data.highs || [],
              lows: data.lows || [],
            });
          } else {
            const dummyVols = Array.from({ length: selectedCoin.sparkline?.length || 0 }).map(() =>
              Math.round(1000 + Math.random() * 9000)
            );
            setMainChartData({
              prices: selectedCoin.sparkline || [],
              volumes: dummyVols,
              labels: Array(selectedCoin.sparkline?.length || 0).fill(""),
              loading: false,
              opens: [],
              highs: [],
              lows: [],
            });
          }
        }
      })
      .catch(err => {
        console.error("Failed to fetch main chart historical data:", err);
        if (isMounted) {
          const dummyVols = Array.from({ length: selectedCoin.sparkline?.length || 0 }).map(() =>
            Math.round(1000 + Math.random() * 9000)
          );
          setMainChartData({
            prices: selectedCoin.sparkline || [],
            volumes: dummyVols,
            labels: Array(selectedCoin.sparkline?.length || 0).fill(""),
            loading: false,
            opens: [],
            highs: [],
            lows: [],
          });
        }
      });

    return () => {
      isMounted = false;
    };
  }, [selectedCoin?.symbol, selectedCoin?.assetType, chartInterval]);

  // Dynamic Technical Indicators & Stats calculation
  const computedRsi = React.useMemo(() => {
    if (!mainChartData.prices || mainChartData.prices.length === 0) return 50;
    const rsiArr = calculateRSIArray(mainChartData.prices, 14);
    return rsiArr[rsiArr.length - 1] ?? 50;
  }, [mainChartData.prices]);

  const computedMacd = React.useMemo(() => {
    if (!mainChartData.prices || mainChartData.prices.length < 26) {
      return { macd: 0, signal: 0, histogram: 0 };
    }
    const { macdLine, signalLine, histogram } = calculateMACD(mainChartData.prices);
    return {
      macd: macdLine[macdLine.length - 1] ?? 0,
      signal: signalLine[signalLine.length - 1] ?? 0,
      histogram: histogram[histogram.length - 1] ?? 0,
    };
  }, [mainChartData.prices]);

  const computedChangePercent = React.useMemo(() => {
    if (!mainChartData.prices || mainChartData.prices.length < 2) return 0;
    const first = mainChartData.prices[0];
    const last = mainChartData.prices[mainChartData.prices.length - 1];
    return first !== 0 ? ((last - first) / first) * 100 : 0;
  }, [mainChartData.prices]);

  const isTrendingUp = React.useMemo(() => {
    return computedChangePercent >= 0;
  }, [computedChangePercent]);

  const detectedPatterns = React.useMemo(() => {
    if (!mainChartData.prices || mainChartData.prices.length === 0) return [];
    return detectPatterns(
      mainChartData.prices,
      mainChartData.opens,
      mainChartData.highs,
      mainChartData.lows
    ).slice(-3);
  }, [mainChartData.prices, mainChartData.opens, mainChartData.highs, mainChartData.lows]);

  const chartColor = isTrendingUp ? "#22d3ee" : "#f43f5e";

  // Backend handles alert evaluation in background loop, frontend fetches list

  // --- API Fetching Functions ---
  const fetchPrices = async () => {
    setIsRefreshing(true);
    try {
      const response = await fetch("/api/prices");
      const json = await response.json();
      if (json.success) {
        setCoins(json.data.map((c: any) => ({ ...c, assetType: "crypto" })));
      } else {
        console.error("Backend failed to yield real-time prices");
      }
    } catch (err) {
      console.error("Networking error getting prices:", err);
    } finally {
      setIsRefreshing(false);
    }
  };

  const fetchGpwPrices = async () => {
    setIsRefreshing(true);
    try {
      const response = await fetch("/api/gpw/prices");
      const json = await response.json();
      if (json.success) {
        setGpwAssets(json.data.map((c: any) => ({ ...c, assetType: "gpw" })));
      } else {
        console.error("Backend failed to yield real-time GPW prices");
      }
    } catch (err) {
      console.error("Networking error getting GPW prices:", err);
    } finally {
      setIsRefreshing(false);
    }
  };

  const fetchEuPrices = async () => {
    setIsRefreshing(true);
    try {
      const response = await fetch("/api/eu/prices");
      const json = await response.json();
      if (json.success) {
        setEuAssets(json.data.map((c: any) => ({ ...c, assetType: "eu" })));
      } else {
        console.error("Backend failed to yield real-time EU prices");
      }
    } catch (err) {
      console.error("Networking error getting EU prices:", err);
    } finally {
      setIsRefreshing(false);
    }
  };

  // Triggers Gemini and Google search-grounding logic for web trends
  const handleTrendSearch = async (keywordStr: string) => {
    const targetKeyword = keywordStr.trim() || searchKeyword.trim();
    if (!targetKeyword) return;

    setTrendLoading(true);
    setTrendError("");
    try {
      const response = await fetch("/api/trends", {
        method: "POST",
        headers: buildAiRequestHeaders(),
        body: JSON.stringify({ keyword: targetKeyword }),
      });
      const data = await response.json();
      if (data.success) {
        setTrendAnalysis({
          keyword: targetKeyword,
          analysis: data.analysis,
          sources: data.sources || [],
          timestamp: new Date().toISOString(),
        });

        // Trigger a notification for user awareness
        const trendLog: NotificationLog = {
          id: `trend-${Date.now()}`,
          title: `📈 Nowy Trend: ${targetKeyword}`,
          body: `Zakończono analizę sentymentu i uziemienia Google dla tego hasła.`,
          timestamp: new Date().toISOString(),
          type: "trend"
        };
        setNotifications((prev) => [trendLog, ...prev]);
        if (soundEnabled) playAlertSound();

      } else {
        throw new Error(data.error || "Wystąpił błąd podczas analizy.");
      }
    } catch (err: any) {
      setTrendError(err.message || "Błąd wyszukiwania informacji.");
    } finally {
      setTrendLoading(false);
    }
  };

  // Get investment tips from Gemini for selected coin
  const handleGetTips = async (symbol: string, price: number, change: number, interval?: string) => {
    const response = await fetch("/api/tips", {
      method: "POST",
      headers: buildAiRequestHeaders(),
      body: JSON.stringify({
        coinSymbol: symbol,
        currentPrice: price,
        change24h: change,
        portfolioCoins: portfolio,
        interval: interval || "24H",
        assetType: selectedCoin?.assetType || "crypto"
      }),
    });
    return await response.json();
  };

  const handleChat = async (messages: Array<{ role: string; content: string }>, context: any) => {
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: buildAiRequestHeaders(),
        body: JSON.stringify({
          messages,
          context,
        }),
      });
      if (!response.ok) {
        const text = await response.text();
        return { success: false, error: `Błąd serwera (HTTP ${response.status}): ${text || "Nieznany błąd"}` };
      }
      return await response.json();
    } catch (err: any) {
      return { success: false, error: err.message || "Błąd połączenia z serwerem" };
    }
  };

  // --- Interactive Alert Handlers ---
  const handleCreateAlert = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const targetPriceNum = parseFloat(newAlertPrice);
    if (!targetPriceNum || targetPriceNum <= 0) return;

    try {
      const response = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: newAlertSymbol,
          targetPrice: targetPriceNum,
          condition: newAlertCondition,
          assetType: activeAssetTab,
          alertType: newAlertType,
          interval: newAlertType !== "PRICE" ? newAlertInterval : undefined,
          indicatorPeriod: newAlertType !== "PRICE" ? Number(newAlertIndicatorPeriod) : undefined,
        }),
      });
      const res = await response.json();
      if (res.success) {
        setAlerts((prev) => [res.alert, ...prev]);
        setNewAlertPrice("");

        const curPref = activeAssetTab === "gpw" ? "" : "$";
        const curSign = activeAssetTab === "gpw" ? " zł" : "";
        let alertName = "cenowy";
        let targetDetail = `${curPref}${targetPriceNum.toLocaleString()}${curSign}`;
        if (newAlertType === "RSI") {
          alertName = "RSI";
          targetDetail = `RSI (${newAlertIndicatorPeriod}) ${newAlertCondition === "ABOVE" ? ">" : "<"} ${targetPriceNum} (${newAlertInterval})`;
        } else if (newAlertType === "EMA") {
          alertName = "EMA";
          targetDetail = `przecięcie EMA ${newAlertIndicatorPeriod} ${newAlertCondition === "ABOVE" ? "w górę" : "w dół"} (${newAlertInterval})`;
        }

        await fetch("/api/notifications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: "Alert Utworzony",
            body: `Zapisano alert ${alertName} dla ${newAlertSymbol}: ${targetDetail}`,
            type: "system",
          }),
        });

        syncBackendData();
      }
    } catch (err) {
      console.error("Failed to create alert:", err);
    }
  };

  const handleQuickAlertSetup = (symbolStr: string, currentPrice: number) => {
    setNewAlertSymbol(symbolStr);
    const suggestedAbove = Math.round(currentPrice * 1.05);
    setNewAlertPrice(suggestedAbove.toString());
    setNewAlertCondition("ABOVE");
    setNewAlertType("PRICE");
    setRightPanelTab("alerts");
    setIsRightPanelCollapsed(false);
    setTimeout(() => document.getElementById("alert-creator-section")?.scrollIntoView({ behavior: "smooth" }), 100);
  };

  const handleToggleAlertStatus = async (id: string) => {
    try {
      const response = await fetch(`/api/alerts/${id}/toggle`, {
        method: "PUT",
      });
      const res = await response.json();
      if (res.success) {
        setAlerts((prev) =>
          prev.map((al) => (al.id === id ? res.alert : al))
        );
      }
    } catch (err) {
      console.error("Failed to toggle alert:", err);
    }
  };

  const handleDeleteAlert = async (id: string) => {
    try {
      const response = await fetch(`/api/alerts/${id}`, {
        method: "DELETE",
      });
      const res = await response.json();
      if (res.success) {
        setAlerts((prev) => prev.filter((al) => al.id !== id));
      }
    } catch (err) {
      console.error("Failed to delete alert:", err);
    }
  };

  const handleClearTriggeredAlerts = async () => {
    try {
      const response = await fetch("/api/alerts/triggered", {
        method: "DELETE",
      });
      const res = await response.json();
      if (res.success) {
        setAlerts(res.alerts);
        syncBackendData();
      }
    } catch (err) {
      console.error("Failed to clear triggered alerts:", err);
    }
  };

  const handleClearAlertsHistory = async () => {
    try {
      const response = await fetch("/api/alerts/history", {
        method: "DELETE",
      });
      const res = await response.json();
      if (res.success) {
        setAlertsHistory([]);
      }
    } catch (err) {
      console.error("Failed to clear alerts history:", err);
    }
  };

  // --- Portfolio & Transaction Handlers ---
  const handleAddTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(newTxAmount);
    const price = parseFloat(newTxPrice);
    const fee = parseFloat(newTxFee || "0");

    if (isNaN(amount) || amount <= 0 || isNaN(price) || price <= 0) {
      alert("Proszę podać prawidłowe wartości");
      return;
    }

    // Demo budget validation
    if (isDemoMode && newTxType === "BUY") {
      const totalCost = amount * price + fee;
      if (totalCost > portfolioStats.rawVirtualCash) {
        alert(`Brak wystarczających środków demo! Masz do dyspozycji ${portfolioStats.rawVirtualCash.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${activeAssetTab === "crypto" ? "$" : "zł"}. Ta transakcja wymaga: ${totalCost.toLocaleString(undefined, { maximumFractionDigits: 2 })}.`);
        return;
      }
    }

    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: newTxSymbol.toUpperCase(),
          type: newTxType,
          amount,
          price,
          fee,
          assetType: activeAssetTab,
          isDemo: isDemoMode,
          notes: newTxNotes,
          emotion: newTxEmotion,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setNewTxAmount("");
        setNewTxPrice("");
        setNewTxFee("");
        setNewTxNotes("");
        setNewTxEmotion("CALM");
        setPortfolioSuccessMsg("Transakcja zapisana!");
        setTimeout(() => setPortfolioSuccessMsg(""), 3000);

        // Reload
        fetchTransactions();
        fetchPortfolio(isDemoMode);
        window.dispatchEvent(new Event("portfolio-history-updated"));
        trackCustomNotification(
          "Dodano transakcję",
          `Dodano transakcję ${newTxType === "BUY" ? "Kupna" : "Sprzedaży"} dla ${newTxSymbol}: ${amount} szt. po cenie ${price}`,
          "portfolio"
        );
      } else {
        alert(data.error || "Nie udało się zapisać transakcji.");
      }
    } catch (err) {
      console.error("Failed to add transaction:", err);
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    try {
      const res = await fetch(`/api/transactions/${id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (data.success) {
        fetchTransactions();
        fetchPortfolio(isDemoMode);
        window.dispatchEvent(new Event("portfolio-history-updated"));
        trackCustomNotification(
          "Usunięto transakcję",
          "Transakcja została usunięta z rejestru.",
          "portfolio"
        );
      }
    } catch (err) {
      console.error("Failed to delete transaction:", err);
    }
  };

  const handleQuickBuySetup = (symbol: string, price: number) => {
    setNewTxSymbol(symbol);
    setNewTxPrice(price.toString());
    setNewTxType("BUY");
    setPortfolioTab("add");
    setRightPanelTab("portfolio");
    setIsRightPanelCollapsed(false);

    setTimeout(() => {
      document.getElementById("portfolio-tracker-section")?.scrollIntoView({ behavior: "smooth" });
    }, 100);
  };

  const handleMarketClosePosition = async (symbol: string, amount: number, currentPrice: number) => {
    if (!window.confirm(`Czy na pewno chcesz zamknąć całą pozycję na ${symbol} (${amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} szt.) po cenie rynkowej ${currentPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}?`)) {
      return;
    }
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: symbol.toUpperCase(),
          type: "SELL",
          amount,
          price: currentPrice,
          fee: 0,
          assetType: activeAssetTab,
          isDemo: isDemoMode,
          notes: "Automatyczne zamknięcie pozycji",
          emotion: "CALM",
        }),
      });
      const data = await res.json();
      if (data.success) {
        fetchTransactions();
        fetchPortfolio(isDemoMode);
        window.dispatchEvent(new Event("portfolio-history-updated"));
        trackCustomNotification(
          "Zamknięto pozycję",
          `Sprzedano wszystkie jednostki (${amount} szt.) aktywa ${symbol} po cenie ${currentPrice}.`,
          "portfolio"
        );
      }
    } catch (err) {
      console.error("Failed to close position:", err);
    }
  };

  const handleClearPositionHistory = async (symbol: string) => {
    if (!window.confirm(`Czy na pewno chcesz CAŁKOWICIE USUNĄĆ historię transakcji dla ${symbol}? Usunie to pozycję z portfela bez rejestrowania transakcji sprzedaży.`)) {
      return;
    }
    try {
      const res = await fetch(`/api/transactions/clear/${symbol}?isDemo=${isDemoMode}&assetType=${activeAssetTab}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (data.success) {
        fetchTransactions();
        fetchPortfolio(isDemoMode);
        window.dispatchEvent(new Event("portfolio-history-updated"));
        trackCustomNotification(
          "Wyczyszczono pozycję",
          `Historia transakcji dla ${symbol} została całkowicie usunięta.`,
          "portfolio"
        );
      }
    } catch (err) {
      console.error("Failed to clear position history:", err);
    }
  };

  const fetchTransactions = async () => {
    try {
      const res = await fetch("/api/transactions");
      const json = await res.json();
      if (json.success) {
        setTransactions(json.transactions);
      }
    } catch (err) {
      console.error("Failed to fetch transactions:", err);
    }
  };

  const fetchPortfolio = async (demoMode = isDemoMode) => {
    try {
      const res = await fetch(`/api/portfolio?isDemo=${demoMode}`);
      const json = await res.json();
      if (json.success) {
        setPortfolio(json.portfolio);
      }
    } catch (err) {
      console.error("Failed to fetch portfolio:", err);
    }
  };

  // --- Push System Toggle Handler ---
  const handleTogglePushNotifications = async () => {
    if (!("Notification" in window)) {
      alert("Twoja przeglądarka nie obsługuje powiadomień systemowych push.");
      return;
    }

    if (Notification.permission === "default") {
      const status = await Notification.requestPermission();
      setPushPermissionStatus(status);
      if (status === "granted") {
        setPushEnabled(true);
        await subscribeUserToPush();
        // Dispatch test notification
        new Notification("KryptoTrends & GPW Powiadomienia", {
          body: "Push powiadomienia zostały pomyślnie powiązane z Twoją przeglądarką!",
        });
      } else {
        setPushEnabled(false);
      }
    } else if (Notification.permission === "denied") {
      alert(
        "Powiadomienia zostały zablokowane w ustawieniach przeglądarki. Aby je aktywować, odblokuj uprawnienia dla tej witryny."
      );
    } else {
      // Toggle client-side flag
      const targetState = !pushEnabled;
      setPushEnabled(targetState);
      if (targetState) {
        await subscribeUserToPush();
      }
    }
  };

  // --- Calculations ---
  // Calculates live portfolio balances and Belka tax for GPW
  const calculatePortfolioStats = () => {
    let totalInvested = 0;
    let totalCurrent = 0;
    let missingCurrentPrices = 0;

    const filteredPortfolio = portfolio.filter((p) => (p.assetType || "crypto") === activeAssetTab);
    const activeAssetsList = activeAssetTab === "crypto" ? coins : activeAssetTab === "gpw" ? gpwAssets : euAssets;

    filteredPortfolio.forEach((p) => {
      const currentPrice = streamConnected ? getVerifiedPrice(activeAssetsList, p.symbol) : null;
      let valInvested = p.amount * p.averageBuyPrice;
      let valCurrent = currentPrice === null ? 0 : p.amount * currentPrice;
      if (currentPrice === null) missingCurrentPrices++;

      if (activeAssetTab === "crypto" && portfolioCurrency === "PLN") {
        valInvested *= usdPlnRate;
        valCurrent *= usdPlnRate;
      } else if (activeAssetTab === "gpw" && portfolioCurrency === "USD") {
        valInvested /= usdPlnRate;
        valCurrent /= usdPlnRate;
      }

      totalInvested += valInvested;
      totalCurrent += valCurrent;
    });

    const profitLoss = totalCurrent - totalInvested;
    const profitLossPercent = totalInvested === 0 ? 0 : (profitLoss / totalInvested) * 100;

    // Filter transactions to only process ones matching isDemoMode
    const activeTx = transactions.filter((t) => (t.isDemo || false) === isDemoMode);

    // Process transactions to find closed GPW sales in the current year
    let realizedGpwGains = 0;
    const sortedTx = [...activeTx].reverse(); // oldest first
    const gpwHoldings = new Map<string, { amount: number; totalCost: number }>();
    const currentYear = new Date().getFullYear();

    for (const tx of sortedTx) {
      if (tx.assetType === "gpw") {
        const symbol = tx.symbol.toUpperCase();
        let hold = gpwHoldings.get(symbol);
        if (!hold) {
          hold = { amount: 0, totalCost: 0 };
          gpwHoldings.set(symbol, hold);
        }

        if (tx.type === "BUY") {
          hold.amount += tx.amount;
          hold.totalCost += (tx.amount * tx.price) + (tx.fee || 0);
        } else if (tx.type === "SELL") {
          const avgBuyPrice = hold.amount > 0 ? (hold.totalCost / hold.amount) : 0;
          const totalCostOfSold = tx.amount * avgBuyPrice;
          const revenue = tx.amount * tx.price - (tx.fee || 0);

          const costOfSold = totalCostOfSold;

          const txYear = new Date(tx.date).getFullYear();
          if (txYear === currentYear) {
            realizedGpwGains += (revenue - costOfSold);
          }

          hold.amount = Math.max(0, hold.amount - tx.amount);
          hold.totalCost = hold.amount * avgBuyPrice;
        }
      }
    }

    const estimatedBelkiTax = realizedGpwGains > 0 ? realizedGpwGains * 0.19 : 0;

    // Compute virtual cash balance from the transactions history
    let virtualCash = 100000;
    if (isDemoMode) {
      sortedTx.forEach((tx) => {
        if ((tx.assetType || "crypto") === activeAssetTab) {
          if (tx.type === "BUY") {
            virtualCash -= (tx.amount * tx.price + tx.fee);
          } else if (tx.type === "SELL") {
            virtualCash += (tx.amount * tx.price - tx.fee);
          }
        }
      });
    }

    let convertedVirtualCash = virtualCash;
    if (activeAssetTab === "crypto" && portfolioCurrency === "PLN") {
      convertedVirtualCash *= usdPlnRate;
    } else if (activeAssetTab === "gpw" && portfolioCurrency === "USD") {
      convertedVirtualCash /= usdPlnRate;
    }

    // Combined portfolio calculations (Crypto + GPW together, converted to portfolioCurrency)
    let combinedInvested = 0;
    let combinedCurrent = 0;
    let missingCombinedPrices = 0;
    portfolio.forEach((p) => {
      const isCrypto = (p.assetType || "crypto") === "crypto";
      const activeList = isCrypto ? coins : (p.assetType === "eu" ? euAssets : gpwAssets);
      const currentPrice = streamConnected ? getVerifiedPrice(activeList, p.symbol) : null;
      let valInvested = p.amount * p.averageBuyPrice;
      let valCurrent = currentPrice === null ? 0 : p.amount * currentPrice;
      if (currentPrice === null) missingCombinedPrices++;

      if (portfolioCurrency === "PLN") {
        if (isCrypto) {
          valInvested *= usdPlnRate;
          valCurrent *= usdPlnRate;
        }
      } else { // portfolioCurrency === "USD"
        if (!isCrypto) {
          valInvested /= usdPlnRate;
          valCurrent /= usdPlnRate;
        }
      }
      combinedInvested += valInvested;
      combinedCurrent += valCurrent;
    });

    let cryptoVirtualCash = 100000;
    let gpwVirtualCash = 100000;
    if (isDemoMode) {
      sortedTx.forEach((tx) => {
        const isCrypto = (tx.assetType || "crypto") === "crypto";
        if (isCrypto) {
          if (tx.type === "BUY") cryptoVirtualCash -= (tx.amount * tx.price + tx.fee);
          else if (tx.type === "SELL") cryptoVirtualCash += (tx.amount * tx.price - tx.fee);
        } else {
          if (tx.type === "BUY") gpwVirtualCash -= (tx.amount * tx.price + tx.fee);
          else if (tx.type === "SELL") gpwVirtualCash += (tx.amount * tx.price - tx.fee);
        }
      });
    }

    let combinedVirtualCash = 0;
    if (portfolioCurrency === "PLN") {
      combinedVirtualCash = cryptoVirtualCash * usdPlnRate + gpwVirtualCash;
    } else {
      combinedVirtualCash = cryptoVirtualCash + gpwVirtualCash / usdPlnRate;
    }

    return {
      totalCurrent,
      valuationComplete: missingCurrentPrices === 0,
      missingCurrentPrices,
      totalInvested,
      profitLoss,
      profitLossPercent,
      filteredPortfolio,
      realizedGpwGains,
      estimatedBelkiTax,
      virtualCash: convertedVirtualCash,
      rawVirtualCash: virtualCash,
      combinedCurrent,
      combinedValuationComplete: missingCombinedPrices === 0,
      combinedInvested,
      combinedProfitLoss: combinedCurrent - combinedInvested,
      combinedProfitLossPercent: combinedInvested === 0 ? 0 : ((combinedCurrent - combinedInvested) / combinedInvested) * 100,
      combinedVirtualCash,
    };
  };

  const portfolioStats = calculatePortfolioStats();
  const activeAssets = activeAssetTab === "crypto" ? coins : activeAssetTab === "gpw" ? gpwAssets : euAssets;
  const activePartialSimulatedCount = activeAssets.filter((asset) => asset.isSimulated).length;
  const activeDataSimulated = activeAssets.length > 0 && activePartialSimulatedCount / activeAssets.length >= 0.5;
  const showPartialSimulationNotice = !activeDataSimulated && activePartialSimulatedCount > 0;

  return (
    <div className="min-h-screen bg-app-bg text-slate-200 font-sans flex flex-col antialiased">

      {/* HEADER SECTION - High Density Styled with live coin ticker feeds */}
      <header className="h-14 border-b border-slate-800 flex items-center justify-between px-4 bg-app-bg shrink-0 sticky top-0 z-40">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-gradient-to-br from-cyan-500 to-emerald-500 rounded-lg flex items-center justify-center font-bold text-slate-950 text-sm shadow-lg shadow-cyan-500/20">
              K
            </div>
            <span className="font-bold tracking-tight text-white text-md flex items-center select-none">
              KRYPTO<span className="text-cyan-400">TRENDS</span>
              <span className="text-slate-500 font-medium mx-1.5">&</span>
              <span className="text-emerald-400">GPW</span>
            </span>
          </div>

          {/* Inline Ticker Feed showing Live Exchange Feed */}
          <div className="hidden md:flex gap-5 text-xs font-mono">
            {activeAssets.slice(0, 3).map((asset) => {
              const profitStr = asset.change24h >= 0 ? "+" : "";
              const { prefix: curPref, suffix: curSign } = getAssetCurrencyFormat(asset, activeAssetTab);
              return (
                <div key={asset.id} className="flex gap-1.5 items-center bg-slate-900/40 border border-slate-800 px-2.5 py-1 rounded">
                  <span className="text-slate-400 font-semibold">{asset.symbol}:</span>
                  <span className="text-white">{curPref}{asset.price.toLocaleString(undefined, { maximumFractionDigits: 2 })}{curSign}</span>
                  <span className={asset.change24h >= 0 ? "text-emerald-400 font-medium" : "text-rose-400 font-medium"}>
                    ({profitStr}{asset.change24h.toFixed(1)}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Live system status trackers and settings shortcuts */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-mono uppercase tracking-wide transition ${llmProvider !== "local"
                ? "bg-indigo-950/40 border-indigo-800/70 text-indigo-300 hover:bg-indigo-900/40"
                : "bg-emerald-950/30 border-emerald-800/60 text-emerald-300 hover:bg-emerald-900/30"
              }`}
            title="Kliknij, aby zmienić źródło AI"
          >
            <Sparkles className="w-3 h-3" />
            {getEffectiveProviderLabel()}
          </button>

          {/* Theme Selector */}
          <ThemeSelector currentTheme={themeId} onSelectTheme={setThemeId} />

          {/* Audio Indicator */}
          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className={`p-2 rounded-lg border transition ${soundEnabled
                ? "bg-slate-800 hover:bg-slate-700 border-slate-700 text-cyan-400"
                : "bg-slate-900/20 border-slate-800 text-slate-500"
              }`}
            title={soundEnabled ? "Wycisz dźwięki alertów" : "Włącz sygnały dźwiękowe"}
          >
            <Volume2 className="w-4 h-4" />
          </button>

          {/* Settings / API Key Override Dialog Trigger */}
          <button
            onClick={() => setShowSettingsModal(true)}
            className={`p-2 rounded-lg border transition ${llmProvider !== "local"
                ? "bg-indigo-950/40 hover:bg-indigo-900/40 border-indigo-800/80 text-indigo-400"
                : "bg-emerald-950/30 hover:bg-emerald-900/30 border-emerald-800/60 text-emerald-400"
              }`}
            title="Ustawienia AI — wybór dostawcy i modelu"
          >
            <Sparkles className="w-4 h-4" />
          </button>

          {/* Web Push Notification Permissions Setup Drawer */}
          <button
            onClick={handleTogglePushNotifications}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition ${pushEnabled
                ? "bg-emerald-950/40 hover:bg-emerald-900/40 border-emerald-800/80 text-emerald-400"
                : "bg-slate-900/20 border-slate-850/80 text-slate-500 hover:text-slate-300"
              }`}
          >
            {pushEnabled ? <Bell className="w-3.5 h-3.5 fill-emerald-400/20" /> : <BellOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Powiadomienia Push:</span>
            <span>{pushEnabled ? "AKTYWNE" : "WYŁ"}</span>
          </button>

          {/* Freeze Updates Toggle */}
          <button
            type="button"
            onClick={() => setIsUpdatesFrozen(!isUpdatesFrozen)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition cursor-pointer ${isUpdatesFrozen
                ? "bg-sky-950/40 hover:bg-sky-900/40 border-sky-800/80 text-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.15)]"
                : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            title={isUpdatesFrozen ? "Kliknij, aby odmrozić dane na żywo" : "Kliknij, aby zamrozić aktualizacje cen (zablokować odświeżanie)"}
          >
            {isUpdatesFrozen ? (
              <>
                <Snowflake className="w-3.5 h-3.5 text-sky-400 animate-pulse" />
                <span className="hidden sm:inline">Zamrożony</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
                <span className="hidden sm:inline">Live</span>
              </>
            )}
          </button>

          {/* Connection State Badge */}
          <div className={`flex items-center gap-2 px-3 py-1.5 border rounded-lg ${!streamConnected || activeAssets.length === 0 || activeDataSimulated
              ? "bg-amber-950/30 border-amber-800/60"
              : "bg-slate-900 border-slate-800"
            }`}>
            <div className={`w-2 h-2 rounded-full ${!streamConnected || activeAssets.length === 0 || activeDataSimulated
                ? "bg-amber-400 animate-pulse shadow-[0_0_8px_#fbbf24]"
                : "bg-emerald-500 animate-pulse shadow-[0_0_8px_#10b981]"
              }`}></div>
            <span className={`text-[10px] uppercase font-mono tracking-wider hidden xl:inline ${!streamConnected || activeAssets.length === 0 || activeDataSimulated ? "text-amber-300" : "text-slate-300"
              }`}>
              {!streamConnected ? "ŁĄCZENIE Z SERWEREM" : activeAssets.length === 0 ? "BRAK NOTOWAŃ" : activeDataSimulated ? "DANE SYMULOWANE" : "LIVE BROADCAST FEED"}
            </span>
          </div>
        </div>
      </header>

      {activeDataSimulated && (
        <div className="bg-amber-950/40 border-b border-amber-800/50 px-4 py-2 flex items-center gap-2 text-xs text-amber-200 shrink-0">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            <strong className="font-semibold">Dane symulowane</strong> — źródło API (
            {activeAssetTab === "crypto" ? "Binance" : "Yahoo Finance"}
            ) jest niedostępne lub zwróciło niepełne dane. Wyświetlane ceny mają charakter orientacyjny.
          </span>
        </div>
      )}

      {showPartialSimulationNotice && (
        <div className="bg-slate-900/80 border-b border-slate-700 px-4 py-2 flex items-center gap-2 text-xs text-slate-300 shrink-0">
          <AlertTriangle className="w-4 h-4 text-slate-400 shrink-0" />
          <span>
            {activePartialSimulatedCount} instrumentów bez notowań {activeAssetTab === "crypto" ? "Binance" : "Yahoo Finance"} — dla nich wyświetlane są dane zastępcze (oznaczone w tabeli).
            Pozostałe ceny pochodzą z {activeAssetTab === "crypto" ? "Binance" : "Yahoo Finance"}.
          </span>
        </div>
      )}

      {/* DASHBOARD CONTENT BODY GROUP */}
      <div className="flex-1 flex overflow-hidden">
        {/* SIDE BAR MINI - Left Column Rail controls for responsive panels */}
        <nav className="w-14 shrink-0 border-r border-slate-800/80 flex flex-col items-center py-4 gap-6 bg-app-bg hidden sm:flex">
          <button
            onClick={() => setActiveMainTab("dashboard")}
            className={`p-2 rounded-lg border transition cursor-pointer ${activeMainTab === "dashboard"
                ? "text-cyan-400 bg-cyan-950/20 border-cyan-800/30"
                : "text-slate-400 border-transparent hover:text-cyan-400 hover:bg-slate-800/40"
              }`}
            title="Główny Panel"
          >
            <Sliders className="w-5 h-5" />
          </button>
          <button
            onClick={() => setActiveMainTab("news")}
            className={`p-2 rounded-lg border transition cursor-pointer ${activeMainTab === "news"
                ? "text-cyan-400 bg-cyan-950/20 border-cyan-800/30"
                : "text-slate-400 border-transparent hover:text-cyan-400 hover:bg-slate-800/40"
              }`}
            title="Wiadomości rynkowe & krypto"
          >
            <Newspaper className="w-5 h-5" />
          </button>
          <button
            onClick={() => setActiveMainTab("backtest")}
            className={`p-2 rounded-lg border transition cursor-pointer ${activeMainTab === "backtest"
                ? "text-cyan-400 bg-cyan-950/20 border-cyan-800/30"
                : "text-slate-400 border-transparent hover:text-cyan-400 hover:bg-slate-800/40"
              }`}
            title="Tester Strategii / Backtester"
          >
            <FlaskConical className="w-5 h-5" />
          </button>
          <button
            onClick={() => setActiveMainTab("journal")}
            className={`p-2 rounded-lg border transition cursor-pointer ${activeMainTab === "journal"
                ? "text-cyan-400 bg-cyan-950/20 border-cyan-800/30"
                : "text-slate-400 border-transparent hover:text-cyan-400 hover:bg-slate-800/40"
              }`}
            title="Dziennik Inwestora & Analiza Behawioralna"
          >
            <BookOpen className="w-5 h-5" />
          </button>

          <button
            onClick={() => {
              setActiveMainTab("dashboard");
              setTimeout(() => {
                document.getElementById("expert-consensus-section")?.scrollIntoView({ behavior: "smooth" });
              }, 100);
            }}
            className="p-2 text-slate-400 hover:text-cyan-400 hover:bg-slate-800/40 rounded-lg transition cursor-pointer"
            title="Opinie i Podpowiedzi Ekspertów"
          >
            <Zap className="w-5 h-5" />
          </button>
          <button
            onClick={() => {
              setActiveMainTab("dashboard");
              setRightPanelTab("portfolio");
              setIsRightPanelCollapsed(false);
              setTimeout(() => {
                document.getElementById("portfolio-tracker-section")?.scrollIntoView({ behavior: "smooth" });
              }, 100);
            }}
            className="p-2 text-slate-400 hover:text-cyan-400 hover:bg-slate-800/40 rounded-lg transition cursor-pointer"
            title="Zintegrowany Portfel"
          >
            <Briefcase className="w-5 h-5" />
          </button>
          <div className="mt-auto p-2 text-slate-500 cursor-help" title="Pomoc i dokumentacja API">
            <HelpCircle className="w-5 h-5" />
          </div>
        </nav>

        {/* MAIN PANEL AREA - Flexible High Density Layout with Collapsible Sidebar */}
        <main
          ref={mainScrollRef}
          onScroll={handleMainScroll}
          id="main-scroll-container"
          className="flex-1 flex flex-col xl:flex-row bg-slate-800 overflow-y-auto min-h-0 relative custom-scrollbar"
        >


          {/* LEFT CONTAINER VIEW-PORT - Houses tickers, graphing, real-time metrics, search trends */}
          <section className="flex-1 bg-app-bg p-4 lg:p-6 space-y-6 overflow-x-hidden min-w-0 relative">
            {/* STICKY TOP SCROLL PROGRESS BAR (BELKA PRZEWIJANIA) */}
            <div className="sticky -top-4 lg:-top-6 left-0 right-0 z-30 w-full bg-slate-950/80 h-1.5 backdrop-blur-md pointer-events-none overflow-hidden shrink-0 -mt-4 -mx-4 lg:-mt-6 lg:-mx-6 mb-4">
              <div
                className="h-full bg-gradient-to-r from-cyan-500 via-emerald-400 to-violet-500 transition-all duration-150 ease-out shadow-[0_0_10px_rgba(16,185,129,0.8)]"
                style={{ width: `${scrollProgress}%` }}
              />
            </div>

            {/* TAB SELECTOR HEADER BLOCK - Controls active workspace */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="flex flex-wrap gap-2 p-0.5 bg-slate-950 border border-slate-800/80 rounded-xl">
                <button
                  type="button"
                  onClick={() => setActiveMainTab("dashboard")}
                  className={`px-4 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition cursor-pointer ${activeMainTab === "dashboard"
                      ? "bg-slate-800 text-white border border-slate-700/80 shadow-md shadow-slate-950/25"
                      : "text-slate-400 hover:text-slate-200"
                    }`}
                >
                  📊 PANEL GŁÓWNY
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMainTab("news")}
                  className={`px-4 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition cursor-pointer ${activeMainTab === "news"
                      ? "bg-slate-800 text-cyan-400 border border-slate-700/80 shadow-md shadow-slate-950/25"
                      : "text-slate-400 hover:text-slate-200"
                    }`}
                >
                  📰 WIADOMOŚCI RYNKOWE
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMainTab("backtest")}
                  className={`px-4 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition cursor-pointer ${activeMainTab === "backtest"
                      ? "bg-slate-800 text-emerald-400 border border-slate-700/80 shadow-md shadow-slate-950/25"
                      : "text-slate-400 hover:text-slate-200"
                    }`}
                >
                  🧪 BACKTESTER
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMainTab("journal")}
                  className={`px-4 py-2 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition cursor-pointer ${activeMainTab === "journal"
                      ? "bg-slate-800 text-indigo-400 border border-slate-700/80 shadow-md shadow-slate-950/25"
                      : "text-slate-400 hover:text-slate-200"
                    }`}
                >
                  📓 DZIENNIK BEHAWIORALNY
                </button>
              </div>

              {/* Quick feedback message */}
              <div className="flex items-center gap-1.5 text-slate-500 text-2xs font-mono">
                <span>TRYB PRACY:</span>
                <span className={`font-bold uppercase ${activeMainTab === "dashboard" ? "text-emerald-400 animate-pulse" :
                    activeMainTab === "news" ? "text-cyan-400" :
                      activeMainTab === "backtest" ? "text-emerald-400 animate-pulse" :
                        "text-indigo-400"
                  }`}>
                  {activeMainTab === "dashboard" ? "DASHBOARD STACJI" :
                    activeMainTab === "news" ? "WIADOMOŚCI LIVE" :
                      activeMainTab === "backtest" ? "TESTOWANIE STRATEGII" :
                        "DZIENNIK AI"}
                </span>
              </div>
            </div>

            {activeMainTab === "news" && (
              <React.Suspense fallback={<div className="p-6 text-xs font-mono text-slate-400">Ładowanie wiadomości...</div>}>
                <MarketNews onAddNotification={trackCustomNotification} />
              </React.Suspense>
            )}

            {activeMainTab === "backtest" && (
              <React.Suspense fallback={<div className="p-6 text-xs font-mono text-slate-400">Ładowanie backtestera...</div>}>
                <BacktesterWidget selectedCoin={selectedCoin} />
              </React.Suspense>
            )}

            {activeMainTab === "journal" && (
              <InvestorJournal
                transactions={transactions}
                activeAssetTab={activeAssetTab}
                isDemoMode={isDemoMode}
              />
            )}

            {activeMainTab === "dashboard" && (
              <>
                {/* DASHBOARD SECTION QUICK-JUMP TOOLBAR */}
                <div className="sticky top-0 z-20 bg-app-bg/90 backdrop-blur-md border border-slate-800/80 rounded-xl py-2 px-3 mb-4 flex items-center justify-between gap-3 overflow-x-auto custom-scrollbar shadow-lg">
                  <div className="flex items-center gap-2 text-2xs font-mono">
                    <span className="text-slate-400 font-bold uppercase tracking-wider hidden sm:inline mr-1 flex items-center gap-1">
                      <Sliders className="w-3.5 h-3.5 text-cyan-400" /> Szybki skok:
                    </span>
                    <button
                      onClick={() => {
                        document.getElementById("quotes-section")?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 hover:border-emerald-500/60 text-slate-300 hover:text-emerald-400 font-medium transition cursor-pointer shrink-0 flex items-center gap-1.5 shadow-sm active:scale-95"
                    >
                      <span>📈</span>
                      <span>Notowania ({activeAssetTab === "crypto" ? "Krypto" : "GPW"})</span>
                    </button>

                    <button
                      onClick={() => {
                        document.getElementById("trend-search-section")?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 hover:border-violet-500/60 text-slate-300 hover:text-violet-300 font-medium transition cursor-pointer shrink-0 flex items-center gap-1.5 shadow-sm active:scale-95"
                    >
                      <span>🔍</span>
                      <span>Trend Search</span>
                    </button>

                    <button
                      onClick={() => {
                        document.getElementById("technical-graph-section")?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 hover:border-cyan-500/60 text-slate-300 hover:text-cyan-300 font-medium transition cursor-pointer shrink-0 flex items-center gap-1.5 shadow-sm active:scale-95"
                    >
                      <span>📉</span>
                      <span>Wykres & Wskaźniki</span>
                    </button>

                    {selectedCoin?.assetType === "gpw" && (
                      <button
                        onClick={() => {
                          document.getElementById("index-constituents-section")?.scrollIntoView({ behavior: "smooth" });
                        }}
                        className="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 hover:border-emerald-500/60 text-slate-300 hover:text-emerald-300 font-medium transition cursor-pointer shrink-0 flex items-center gap-1.5 shadow-sm active:scale-95"
                      >
                        <span>🧩</span>
                        <span>Składniki Indeksu</span>
                      </button>
                    )}

                    <button
                      onClick={() => {
                        document.getElementById("expert-consensus-section")?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 hover:border-amber-500/60 text-slate-300 hover:text-amber-300 font-medium transition cursor-pointer shrink-0 flex items-center gap-1.5 shadow-sm active:scale-95"
                    >
                      <span>🧠</span>
                      <span>Opinie Ekspertów</span>
                    </button>

                    <button
                      onClick={() => {
                        document.getElementById("technical-analysis-section")?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-800 hover:border-indigo-500/60 text-slate-300 hover:text-indigo-300 font-medium transition cursor-pointer shrink-0 flex items-center gap-1.5 shadow-sm active:scale-95"
                    >
                      <span>✨</span>
                      <span>Doradca AI</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 text-2xs font-mono shrink-0">
                    <span className="text-slate-500 hidden md:inline">Przewijanie:</span>
                    <span className="px-2 py-0.5 rounded bg-slate-950 text-cyan-400 font-bold border border-slate-800 shadow-inner">
                      {Math.round(scrollProgress)}%
                    </span>
                  </div>
                </div>

                {/* Real-time Crypto/GPW/EU Listings Widget */}
                <CryptoList
                  coins={activeAssets}
                  onSelectCoin={handleSelectCoin}
                  selectedSymbol={selectedCoin?.symbol || ""}
                  onQuickAlert={handleQuickAlertSetup}
                  onRefresh={activeAssetTab === "crypto" ? fetchPrices : activeAssetTab === "gpw" ? fetchGpwPrices : fetchEuPrices}
                  isRefreshing={isRefreshing}
                  activeAssetTab={activeAssetTab}
                  setActiveAssetTab={setActiveAssetTab}
                  onQuickBuy={handleQuickBuySetup}
                />

                {/* Trend Search Panel */}
                <div id="trend-search-section" className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-2xl relative scroll-mt-14">
                  <div className="absolute top-0 left-0 w-1 h-full bg-violet-500"></div>

                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
                    <div>
                      <h3 className="text-md font-sans font-semibold text-slate-100 flex items-center gap-2">
                        <Search className="w-4 h-4 text-violet-400" />
                        Analiza Trendów i Sentymentu
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Wyszukiwanie z uziemieniem Google (Gemini AI) — korelacja z rynkiem krypto i GPW
                      </p>
                    </div>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleTrendSearch(searchKeyword);
                    }}
                    className="flex gap-2 mb-4"
                  >
                    <input
                      type="text"
                      value={searchKeyword}
                      onChange={(e) => setSearchKeyword(e.target.value)}
                      placeholder="np. Bitcoin ETF, WIG20, inflacja Polska..."
                      className="flex-1 bg-slate-950 border border-slate-800 focus:border-violet-500 focus:outline-none rounded-lg py-2 px-3.5 text-xs text-slate-100 transition"
                    />
                    <button
                      type="submit"
                      disabled={trendLoading || !searchKeyword.trim()}
                      className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition flex items-center gap-1.5"
                    >
                      {trendLoading ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      Analizuj
                    </button>
                  </form>

                  {trendError && (
                    <div className="mb-4 p-3 bg-rose-950/40 border border-rose-800/50 rounded-lg text-xs text-rose-300 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      {trendError}
                    </div>
                  )}

                  {trendLoading && (
                    <div className="py-10 flex flex-col items-center justify-center text-slate-500 text-xs font-mono gap-2">
                      <RefreshCw className="w-6 h-6 animate-spin text-violet-400" />
                      Trwa analiza trendów dla „{searchKeyword}"...
                    </div>
                  )}

                  {!trendLoading && trendAnalysis && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-2xs font-mono text-slate-500">
                        <span>
                          Hasło: <strong className="text-violet-300">{trendAnalysis.keyword}</strong>
                        </span>
                        <span>{new Date(trendAnalysis.timestamp).toLocaleString()}</span>
                      </div>
                      <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 text-sm text-slate-300 prose prose-invert max-w-none prose-headings:text-slate-100 prose-strong:text-violet-300">
                        <ReactMarkdown>{trendAnalysis.analysis}</ReactMarkdown>
                      </div>
                      {trendAnalysis.sources.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {trendAnalysis.sources.map((src, idx) => (
                            <a
                              key={idx}
                              href={src.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-950 border border-slate-800 hover:border-violet-600 text-2xs text-slate-400 hover:text-violet-300 rounded-lg transition"
                            >
                              <ExternalLink className="w-3 h-3" />
                              {src.title}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {!trendLoading && !trendAnalysis && !trendError && (
                    <p className="text-xs text-slate-500 text-center py-6 font-mono">
                      Wpisz słowo kluczowe i kliknij „Analizuj", aby uzyskać raport sentymentu rynkowego.
                    </p>
                  )}
                </div>

                {/* Simulated Dynamic technical graph and technical indicators summary */}
                <div id="technical-graph-section" className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-2xl relative scroll-mt-14">
                  <div className="absolute top-0 left-0 w-1 h-full bg-cyan-500"></div>

                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
                    <div>
                      <h3 className="text-md font-sans font-semibold text-slate-100 flex items-center gap-2">
                        {selectedCoin ? `${selectedCoin.symbol}/${selectedCoin.assetType === 'gpw' ? 'PLN' : 'USDT'}` : "Bitcoin Feed"}
                        <span className="text-xs font-normal text-slate-500 font-mono underline decoration-indigo-500/40 decoration-wavy">
                          {selectedCoin?.assetType === 'gpw' ? 'Yahoo Finance Feed' : 'Binance Feed'}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-400">
                        Ostatnia zsynchronizowana zmiana ceny {selectedCoin?.assetType === 'gpw' ? 'instrumentu GPW' : 'krypto'}
                      </p>
                    </div>

                    {/* Sub-intervals select list */}
                    <div className="flex bg-slate-800 p-0.5 rounded-lg border border-slate-700 text-2xs font-mono font-medium">
                      {(["1H", "4H", "1D", "1W"] as const).map((interval) => (
                        <button
                          key={interval}
                          onClick={() => setChartInterval(interval)}
                          className={`px-3 py-1 rounded-md transition ${chartInterval === interval ? "bg-cyan-600 text-white shadow" : "text-slate-400 hover:text-slate-200"
                            }`}
                        >
                          {interval}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Graphical Canvas Area - High density mock layout for real-time tracking visualization */}
                  <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 relative min-h-[180px] flex flex-col justify-between overflow-hidden">
                    {/* Horizontal reference grids on chart viewport */}
                    <div className="absolute inset-0 grid grid-cols-12 opacity-5 pointer-events-none">
                      {Array.from({ length: 11 }).map((_, idx) => (
                        <div key={idx} className="border-r border-slate-300"></div>
                      ))}
                    </div>
                    <div className="absolute inset-0 flex flex-col justify-between py-6 opacity-5 pointer-events-none">
                      <div className="border-b border-rose-300 w-full"></div>
                      <div className="border-b border-indigo-300 w-full"></div>
                      <div className="border-b border-emerald-300 w-full"></div>
                    </div>

                    {/* Interactive lightweight-charts graph from mainChartData points */}
                    {selectedCoin && mainChartData.prices && mainChartData.prices.length > 1 ? (
                      <React.Suspense fallback={<div className="h-[155px] flex items-center justify-center text-slate-500 font-mono text-xs">Ładowanie wykresu...</div>}>
                        <MainPriceChart
                          key={`${selectedCoin.assetType}:${selectedCoin.symbol}:${chartInterval}`}
                          prices={mainChartData.prices}
                          volumes={mainChartData.volumes}
                          timestamps={mainChartData.timestamps}
                          chartColor={chartColor}
                          interval={chartInterval}
                          currencyPrefix={getAssetCurrencyFormat(selectedCoin, activeAssetTab).prefix}
                          currencySuffix={getAssetCurrencyFormat(selectedCoin, activeAssetTab).suffix}
                        />
                      </React.Suspense>
                    ) : mainChartData.loading ? (
                      <div className="flex-1 flex items-center justify-center text-slate-500 font-mono text-xs">
                        Ładowanie danych historycznych...
                      </div>
                    ) : (
                      <div className="flex-1 flex items-center justify-center text-slate-500 font-mono text-xs">
                        Wczytywanie wskaźnika graficznego...
                      </div>
                    )}

                    {/* Bottom Timeline Indicator */}
                    <div className="w-full flex justify-between px-1 py-1 text-[10px] font-mono text-slate-500 border-t border-slate-900 mt-auto bg-slate-950/60 z-10">
                      <span>{mainChartData.labels[0] || "Start"}</span>
                      <span>{mainChartData.labels[Math.floor(mainChartData.labels.length / 2)] || "Środek"}</span>
                      <span>{mainChartData.labels[mainChartData.labels.length - 1] || new Date().toLocaleTimeString()}</span>
                    </div>
                  </div>

                  {/* Detected Patterns Banner */}
                  {detectedPatterns.length > 0 && (
                    <div className="mt-4 p-3 bg-violet-950/20 border border-violet-850 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 animate-fade-in">
                      <span className="text-2xs font-mono font-bold uppercase tracking-wider text-violet-300 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-violet-400 animate-pulse" />
                        Wykryte formacje cenowe (ostatnie świece):
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {detectedPatterns.map((pat, idx) => (
                          <span
                            key={idx}
                            className={`px-2.5 py-0.5 rounded text-[10px] font-mono font-bold ${pat.type === "bullish"
                                ? "bg-emerald-950 text-emerald-400 border border-emerald-800/40"
                                : "bg-rose-950 text-rose-400 border border-rose-800/40"
                              }`}
                          >
                            {pat.name} ({pat.type === "bullish" ? "Wzrostowa" : "Spadkowa"})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Bottom technical parameters panel matching Design details */}
                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {/* Gauge RSI */}
                    <div className="bg-slate-950 p-3.5 rounded-lg border border-slate-800">
                      <span className="text-2xs text-slate-500 block uppercase font-mono font-bold mb-1">
                        Wskaźnik RSI (14)
                      </span>
                      <div className="text-xl font-mono text-white">{computedRsi.toFixed(2)}</div>
                      <div className="h-1.5 w-full bg-slate-800 rounded mt-2 overflow-hidden">
                        <div className="h-full bg-cyan-500" style={{ width: `${Math.min(Math.max(computedRsi, 0), 100)}%` }}></div>
                      </div>
                      <span className="text-[10px] text-slate-400 mt-1.5 block italic font-mono">
                        Sygnał: {computedRsi >= 70 ? "Wykupienie (Sprzedaj)" : computedRsi <= 30 ? "Wyprzedanie (Kupuj)" : "Neutralny"}
                      </span>
                    </div>

                    {/* Gauge MACD */}
                    <div className="bg-slate-950 p-3.5 rounded-lg border border-slate-800">
                      <span className="text-2xs text-slate-500 block uppercase font-mono font-bold mb-1">
                        MACD (12, 26, 9)
                      </span>
                      <div className={`text-xl font-mono font-bold ${computedMacd.histogram >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                        {computedMacd.histogram >= 0 ? "+" : ""}{computedMacd.histogram.toFixed(2)}
                      </div>
                      <div className="flex gap-1.5 mt-2 h-1.5 items-end">
                        <div className={`w-1.5 h-1 ${computedMacd.histogram >= 0 ? "bg-emerald-900/60" : "bg-rose-900/60"}`}></div>
                        <div className={`w-1.5 h-2 ${computedMacd.histogram >= 0 ? "bg-emerald-800/80" : "bg-rose-800/80"}`}></div>
                        <div className={`w-1.5 h-3 ${computedMacd.histogram >= 0 ? "bg-emerald-700" : "bg-rose-700"}`}></div>
                        <div className={`w-1.5 h-1.5 ${computedMacd.histogram >= 0 ? "bg-emerald-800/80" : "bg-rose-800/80"}`}></div>
                        <div className={`w-1.5 h-4 rounded-t ${computedMacd.histogram >= 0 ? "bg-emerald-400" : "bg-rose-400"}`}></div>
                      </div>
                      <span className={`text-[10px] mt-1.5 block font-mono font-semibold ${computedMacd.histogram >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                        Rekomendacja: {computedMacd.histogram >= 0 ? "Kupuj (Bullish)" : "Sprzedaj (Bearish)"}
                      </span>
                    </div>

                    {/* Gauge Volatility */}
                    <div className="bg-slate-950 p-3.5 rounded-lg border border-slate-800">
                      <span className="text-2xs text-slate-500 block uppercase font-mono font-bold mb-1">
                        {chartInterval === "1H" ? "Poziom Zmiany 1H" :
                          chartInterval === "4H" ? "Poziom Zmiany 4H" :
                            chartInterval === "1D" ? "Poziom Zmiany Dobowej (24H)" :
                              "Poziom Zmiany Tygodniowej"}
                      </span>
                      <div className={`text-xl font-mono font-bold ${computedChangePercent >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                        {computedChangePercent >= 0 ? "+" : ""}{computedChangePercent.toFixed(1)}%
                      </div>
                      <div className="h-1.5 w-full bg-slate-800 rounded mt-2 overflow-hidden">
                        <div
                          className={`h-full ${computedChangePercent >= 0 ? "bg-emerald-500" : "bg-rose-500"}`}
                          style={{ width: `${Math.min(Math.abs(computedChangePercent) * 8, 100)}%` }}
                        ></div>
                      </div>
                      <span className="text-[10px] text-indigo-300 mt-1.5 block font-mono">
                        {Math.abs(computedChangePercent) > 2 ? "Zmienność podwyższona" : "Zmienność niska"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Index Constituents Widget (rendered if selected GPW asset is an index or belongs to one) */}
                {(selectedCoin?.assetType === "gpw" || selectedCoin?.assetType === "eu") && (() => {
                  const pool = selectedCoin.assetType === "eu" ? euAssets : gpwAssets;
                  const activeIndex = selectedCoin.indexCategory === "index"
                    ? selectedCoin
                    : pool.find(a => a.indexCategory === "index" && a.symbol.toLowerCase() === selectedCoin.indexCategory?.toLowerCase());
                  return activeIndex ? (
                    <div id="index-constituents-section" className="scroll-mt-14">
                    <IndexConstituentsWidget
                      selectedIndex={activeIndex}
                      gpwAssets={pool}
                      selectedSymbol={selectedCoin.symbol}
                      onSelectCoin={handleSelectCoin}
                    />
                    </div>
                  ) : null;
                })()}

                {/* GAUGE & EXPERT SUGGESTIONS SCORE PANEL */}
                <div id="expert-consensus-section" className="scroll-mt-14">
                  <React.Suspense fallback={<div className="p-4 text-xs font-mono text-slate-400">Ładowanie konsensusu ekspertów...</div>}>
                    <ExpertConsensusWidget selectedCoin={selectedCoin} />
                  </React.Suspense>
                </div>

                {/* Core AI Tech Advisor component rendered dynamically */}
                <div id="technical-analysis-section" className="scroll-mt-16">
                  <TechnicalAnalysis
                    selectedCoin={selectedCoin}
                    portfolio={portfolio}
                    onGetTips={handleGetTips}
                    onChat={handleChat}
                  />
                </div>
              </>
            )}

          </section>

          {/* RIGHT CONTAINER WIDGETS COLUMN - Active alerts log, portfolio breakdowns, quick logs */}
          <aside className={`bg-[#131C2F] border-t xl:border-t-0 xl:border-l border-slate-800 flex flex-col transition-all duration-300 shrink-0 ${isRightPanelCollapsed
              ? "w-full xl:w-12 h-auto xl:h-full divide-y-0"
              : "w-full xl:w-[380px] divide-y divide-slate-800/80"
            }`}>

            {isRightPanelCollapsed ? (
              /* COLLAPSED STATE: SLEEK NARROW BAR */
              <div className="w-full xl:w-12 h-auto xl:h-full flex flex-row xl:flex-col items-center py-2 xl:py-4 gap-4 xl:gap-6 bg-[#131C2F]">
                {/* Expand Toggle */}
                <button
                  type="button"
                  onClick={() => setIsRightPanelCollapsed(false)}
                  className="p-1.5 hover:bg-slate-805 text-slate-400 hover:text-cyan-400 rounded-lg transition cursor-pointer"
                  title="Rozwiń panel boczny"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <div className="hidden xl:flex flex-col items-center gap-6 mt-4 w-full">
                  {/* Alerts Icon with Counter */}
                  <button
                    type="button"
                    onClick={() => {
                      setRightPanelTab("alerts");
                      setIsRightPanelCollapsed(false);
                      setTimeout(() => {
                        document.getElementById("alert-creator-section")?.scrollIntoView({ behavior: "smooth" });
                      }, 100);
                    }}
                    className="relative p-2 text-slate-400 hover:text-cyan-400 hover:bg-slate-850 rounded-lg transition cursor-pointer"
                    title="Alerty Cenowe"
                  >
                    <Bell className="w-4 h-4" />
                    {alerts.filter((a) => a.isActive).length > 0 && (
                      <span className="absolute -top-1 -right-1 bg-cyan-500 text-slate-950 font-bold text-[8px] px-1 rounded-full">
                        {alerts.filter((a) => a.isActive).length}
                      </span>
                    )}
                  </button>

                  {/* Portfolio Icon with Counter */}
                  <button
                    type="button"
                    onClick={() => {
                      setRightPanelTab("portfolio");
                      setIsRightPanelCollapsed(false);
                      setTimeout(() => {
                        document.getElementById("portfolio-tracker-section")?.scrollIntoView({ behavior: "smooth" });
                      }, 100);
                    }}
                    className="relative p-2 text-slate-400 hover:text-cyan-400 hover:bg-slate-850 rounded-lg transition cursor-pointer"
                    title="Portfolio i Transakcje"
                  >
                    <Briefcase className="w-4 h-4" />
                    {portfolio.length > 0 && (
                      <span className="absolute -top-1 -right-1 bg-emerald-500 text-slate-950 font-bold text-[8px] px-1 rounded-full">
                        {portfolio.length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRightPanelTab("dca");
                      setIsRightPanelCollapsed(false);
                    }}
                    className="p-2 text-slate-400 hover:text-cyan-400 hover:bg-slate-850 rounded-lg transition cursor-pointer"
                    title="Optymalizator DCA"
                  >
                    <Sliders className="w-4 h-4" />
                  </button>

                  {/* Logs Icon with Counter */}
                  <button
                    type="button"
                    onClick={() => {
                      setRightPanelTab("logs");
                      setIsRightPanelCollapsed(false);
                      setTimeout(() => {
                        document.getElementById("live-logs-section")?.scrollIntoView({ behavior: "smooth" });
                      }, 100);
                    }}
                    className="relative p-2 text-slate-400 hover:text-cyan-400 hover:bg-slate-850 rounded-lg transition cursor-pointer"
                    title="Dziennik Zdarzeń (Live Logs)"
                  >
                    <History className="w-4 h-4" />
                    {notifications.length > 0 && (
                      <span className="absolute -top-1 -right-1 bg-violet-500 text-white font-bold text-[8px] px-1 rounded-full">
                        {notifications.length}
                      </span>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              /* EXPANDED STATE */
              <>
                <div className="h-10 bg-slate-950 flex items-center justify-between px-4 border-b border-slate-800/80 shrink-0 select-none">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Sliders className="w-3 h-3 text-cyan-400" />
                    Panel Pomocniczy
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsRightPanelCollapsed(true)}
                    className="p-1 hover:bg-slate-850 rounded text-slate-450 hover:text-slate-200 transition cursor-pointer"
                    title="Zwiń panel boczny"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <nav aria-label="Sekcje panelu pomocniczego" className="grid grid-cols-4 gap-1 p-2 bg-slate-950/60">
                  {([
                    ["alerts", "Alerty", alerts.filter((alert) => alert.isActive).length],
                    ["portfolio", "Portfel", portfolio.length],
                    ["dca", "DCA", null],
                    ["logs", "Dziennik", notifications.length],
                  ] as const).map(([tab, label, count]) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setRightPanelTab(tab)}
                      aria-pressed={rightPanelTab === tab}
                      className={`rounded-lg px-1.5 py-2 text-xs font-medium transition cursor-pointer ${rightPanelTab === tab
                        ? "bg-cyan-950/60 text-cyan-300 ring-1 ring-cyan-800"
                        : "text-slate-400 hover:bg-slate-800 hover:text-slate-100"}`}
                    >
                      {label}{count !== null && <span className="ml-1 text-[10px] opacity-70">{count}</span>}
                    </button>
                  ))}
                </nav>

                {/* WIDGET 1: Price and Trend Alerts Controller */}
                <div id="alert-creator-section" className={`p-4 lg:p-6 space-y-4 ${rightPanelTab !== "alerts" ? "hidden" : ""}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                      <Bell className="w-3.5 h-3.5 text-cyan-400" />
                      Alerty Cenowe ({alerts.filter((a) => a.isActive).length})
                    </h3>
                    <span className="text-[10px] text-slate-500 font-mono">Real-time Check</span>
                  </div>

                  {/* Push permission message helper */}
                  {pushPermissionStatus === "default" && (
                    <div className="p-3 bg-slate-900 border border-slate-850 rounded-xl flex flex-col justify-between gap-2">
                      <p className="text-2xs text-slate-400 leading-normal">
                        Połącz swój pulpit z powiadomieniami przeglądarki, aby otrzymywać powiadomienia w tle o nagłych skokach cen!
                      </p>
                      <button
                        onClick={handleTogglePushNotifications}
                        className="w-full text-center py-1 bg-cyan-950 hover:bg-cyan-900 border border-cyan-800/60 text-cyan-300 font-mono text-[10px] uppercase rounded-md transition"
                      >
                        Aktywuj Powiadomienia Push
                      </button>
                    </div>
                  )}
                  <form onSubmit={handleCreateAlert} className="space-y-2.5 bg-slate-950/60 p-3 rounded-lg border border-slate-850">
                    <div>
                      <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Typ Alertu</label>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setNewAlertType("PRICE")}
                          className={`py-1 text-center text-3xs font-mono font-bold border rounded transition cursor-pointer ${newAlertType === "PRICE" ? "bg-cyan-950 text-cyan-300 border-cyan-800" : "bg-slate-900 text-slate-400 border-slate-855 hover:text-slate-350"
                            }`}
                        >
                          CENA
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewAlertType("RSI")}
                          className={`py-1 text-center text-3xs font-mono font-bold border rounded transition cursor-pointer ${newAlertType === "RSI" ? "bg-cyan-950 text-cyan-300 border-cyan-800" : "bg-slate-900 text-slate-400 border-slate-855 hover:text-slate-350"
                            }`}
                        >
                          RSI
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewAlertType("EMA")}
                          className={`py-1 text-center text-3xs font-mono font-bold border rounded transition cursor-pointer ${newAlertType === "EMA" ? "bg-cyan-950 text-cyan-300 border-cyan-800" : "bg-slate-900 text-slate-400 border-slate-855 hover:text-slate-350"
                            }`}
                        >
                          EMA
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">
                          {activeAssetTab === "crypto" ? "Kryptowaluta" : "Spółka/Indeks"}
                        </label>
                        <select
                          value={newAlertSymbol}
                          onChange={(e) => setNewAlertSymbol(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-850 rounded px-2.5 py-1.5 focus:outline-none focus:border-cyan-500 text-xs font-mono text-white select-none"
                        >
                          {activeAssetTab === "crypto" ? (
                            <>
                              <option value="BTC">BTC (Bitcoin)</option>
                              <option value="ETH">ETH (Ethereum)</option>
                              <option value="SOL">SOL (Solana)</option>
                              <option value="ADA">ADA (Cardano)</option>
                              <option value="DOT">DOT (Polkadot)</option>
                              {/* DeFi */}
                              <option value="UNI">UNI (Uniswap)</option>
                              <option value="AAVE">AAVE (Aave)</option>
                              <option value="MKR">MKR (Maker)</option>
                              <option value="LDO">LDO (Lido DAO)</option>
                              {/* Memecoins */}
                              <option value="DOGE">DOGE (Dogecoin)</option>
                              <option value="SHIB">SHIB (Shiba Inu)</option>
                              <option value="PEPE">PEPE (Pepe)</option>
                              <option value="WIF">WIF (dogwifhat)</option>
                              <option value="BONK">BONK (Bonk)</option>
                            </>
                          ) : (
                            <>
                              <option value="WIG20">WIG20 (Index)</option>
                              <option value="PKN">PKN (Orlen)</option>
                              <option value="PKO">PKO (PKO BP)</option>
                              <option value="PEO">PEO (Pekao SA)</option>
                              <option value="KGH">KGH (KGHM)</option>
                              <option value="PZU">PZU (PZU SA)</option>
                              <option value="ALE">ALE (Allegro)</option>
                              <option value="CDR">CDR (CD Projekt)</option>
                              <option value="DNP">DNP (Dino Polska)</option>
                              <option value="LPP">LPP (LPP SA)</option>
                            </>
                          )}
                        </select>
                      </div>

                      <div>
                        <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Warunek</label>
                        <select
                          value={newAlertCondition}
                          onChange={(e) => setNewAlertCondition(e.target.value as any)}
                          className="w-full bg-slate-900 border border-slate-855 rounded px-2.5 py-1.5 focus:outline-none focus:border-cyan-500 text-xs font-mono text-white"
                        >
                          {newAlertType === "PRICE" && (
                            <>
                              <option value="ABOVE">Cena &gt; (Przekroczy)</option>
                              <option value="BELOW">Cena &lt; (Spadnie poniżej)</option>
                            </>
                          )}
                          {newAlertType === "RSI" && (
                            <>
                              <option value="ABOVE">RSI &gt; (Wykupienie)</option>
                              <option value="BELOW">RSI &lt; (Wyprzedanie)</option>
                            </>
                          )}
                          {newAlertType === "EMA" && (
                            <>
                              <option value="ABOVE">Cena &gt; EMA (Przecięcie w górę)</option>
                              <option value="BELOW">Cena &lt; EMA (Przecięcie w dół)</option>
                            </>
                          )}
                        </select>
                      </div>
                    </div>

                    {newAlertType !== "PRICE" && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Interwał</label>
                          <select
                            value={newAlertInterval}
                            onChange={(e) => setNewAlertInterval(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-855 rounded px-2.5 py-1.5 focus:outline-none focus:border-cyan-500 text-xs font-mono text-white"
                          >
                            <option value="1H">1H</option>
                            <option value="24H">24H (1D)</option>
                            <option value="7D">7D</option>
                            <option value="30D">30D</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Okres</label>
                          <input
                            type="number"
                            value={newAlertIndicatorPeriod}
                            onChange={(e) => setNewAlertIndicatorPeriod(e.target.value)}
                            placeholder={newAlertType === "RSI" ? "14" : "200"}
                            required
                            min="2"
                            max="500"
                            className="w-full bg-slate-900 border border-slate-855 focus:border-cyan-500 focus:outline-none rounded px-2.5 py-1.5 text-xs font-mono text-white"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">
                        {newAlertType === "PRICE" && `Docelowa Cena (${activeAssetTab === "crypto" ? "USD" : "PLN"})`}
                        {newAlertType === "RSI" && "Wartość progowa RSI (0 - 100)"}
                        {newAlertType === "EMA" && `Odniesienie do linii EMA (${activeAssetTab === "crypto" ? "USD" : "PLN"})`}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          value={newAlertPrice}
                          onChange={(e) => setNewAlertPrice(e.target.value)}
                          placeholder={
                            newAlertType === "PRICE"
                              ? (activeAssetTab === "crypto" ? "np. 72000" : "np. 110")
                              : newAlertType === "RSI"
                                ? "np. 30 lub 70"
                                : "Cena spot"
                          }
                          step="any"
                          required
                          className="flex-1 bg-slate-900 border border-slate-850 focus:border-cyan-500 focus:outline-none rounded px-2.5 py-1.5 text-xs font-mono text-white"
                        />
                        <button
                          type="submit"
                          className="px-3 bg-cyan-600 hover:bg-cyan-500 hover:text-white rounded text-slate-100 transition flex items-center justify-center cursor-pointer active:scale-95"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </form>

                  {/* Active Alerts List Group */}
                  <div className="space-y-1.5 max-h-[170px] overflow-y-auto pr-1">
                    {alerts.map((alert) => {
                      const isGpwAlert = (alert.assetType || "crypto") === "gpw";
                      const pref = isGpwAlert ? "" : "$";
                      const suff = isGpwAlert ? " zł" : "";
                      const type = alert.alertType || "PRICE";
                      return (
                        <div
                          key={alert.id}
                          className={`p-2.5 rounded-lg border transition ${alert.isActive
                              ? "bg-slate-900/50 border-slate-850/80 flex items-center justify-between"
                              : "bg-slate-950/40 border-slate-900/40 opacity-50 flex items-center justify-between"
                            }`}
                        >
                          <div>
                            <div className="text-xs font-bold font-mono">
                              {alert.symbol}{" "}
                              {type === "PRICE" && (
                                <>
                                  {alert.condition === "ABOVE" ? ">" : "<"} {pref}{alert.targetPrice.toLocaleString()}{suff}
                                </>
                              )}
                              {type === "RSI" && (
                                <span className="text-cyan-400">
                                  RSI({alert.indicatorPeriod || 14}) {alert.condition === "ABOVE" ? ">" : "<"} {alert.targetPrice} ({alert.interval || "24H"})
                                </span>
                              )}
                              {type === "EMA" && (
                                <span className="text-violet-400">
                                  Cena {alert.condition === "ABOVE" ? ">" : "<"} EMA({alert.indicatorPeriod || 200}) ({alert.interval || "24H"})
                                </span>
                              )}
                            </div>
                            <div className="text-[9px] text-slate-500 italic mt-0.5">
                              {alert.isActive ? "Monitorowanie..." : `Wyzwalany: ${alert.triggeredAt ? new Date(alert.triggeredAt).toLocaleTimeString() : "b/d"}`}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {/* Toggle status indicator */}
                            <button
                              onClick={() => handleToggleAlertStatus(alert.id)}
                              title={alert.isActive ? "Zatrzymaj alert" : "Wznów alert"}
                              className={`text-[9px] font-mono px-1.5 py-0.5 rounded cursor-pointer ${alert.isActive ? "bg-cyan-950/40 text-cyan-400 border border-cyan-800/40" : "bg-slate-800 text-slate-400"
                                }`}
                            >
                              {alert.isActive ? "Aktywny" : "Pauza"}
                            </button>

                            {/* Delete alert */}
                            <button
                              onClick={() => handleDeleteAlert(alert.id)}
                              className="p-1 hover:bg-rose-950/30 text-slate-500 hover:text-rose-400 rounded transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {alerts.length === 0 && (
                      <div className="text-center py-6 text-slate-500 text-xs font-mono">
                        Brak zdefiniowanych alertów cenowych.
                      </div>
                    )}
                  </div>

                  {/* Clear triggers */}
                  {alerts.some((a) => !a.isActive) && (
                    <button
                      onClick={handleClearTriggeredAlerts}
                      className="w-full text-center py-1.5 bg-slate-900 border border-slate-850 hover:bg-slate-850 text-slate-400 font-mono text-[10px] uppercase rounded-md transition cursor-pointer animate-pulse"
                    >
                      Przenieś wyzwolone do historii
                    </button>
                  )}

                  {/* Historia Wyzwolonych Alertów Panel */}
                  <div className="pt-3 border-t border-slate-800/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[10px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                        <History className="w-3 h-3 text-violet-400 animate-spin-slow" />
                        Historia Alertów ({alertsHistory.length})
                      </h4>
                      {alertsHistory.length > 0 && (
                        <button
                          onClick={handleClearAlertsHistory}
                          className="text-[9px] font-mono text-rose-400 hover:text-rose-300 hover:underline transition cursor-pointer"
                        >
                          Wyczyść Historię
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
                      {alertsHistory.map((alert) => {
                        const isGpwAlert = (alert.assetType || "crypto") === "gpw";
                        const pref = isGpwAlert ? "" : "$";
                        const suff = isGpwAlert ? " zł" : "";
                        const type = alert.alertType || "PRICE";

                        return (
                          <div
                            key={alert.id}
                            className="p-2 bg-slate-950/40 border border-slate-900/60 rounded text-[10px] font-mono flex flex-col gap-0.5 opacity-80 hover:opacity-100 transition"
                          >
                            <div className="flex justify-between items-center text-slate-300">
                              <span className="font-bold text-white">{alert.symbol}</span>
                              <span className="text-[8px] text-slate-500">
                                {alert.triggeredAt ? new Date(alert.triggeredAt).toLocaleString() : "Wyzwalany"}
                              </span>
                            </div>
                            <div className="text-slate-455 text-[9px]">
                              {type === "PRICE" && (
                                <>
                                  Warunek: {alert.condition === "ABOVE" ? "Cena >" : "Cena <"} {pref}{alert.targetPrice.toLocaleString()}{suff}
                                </>
                              )}
                              {type === "RSI" && (
                                <>
                                  Warunek: RSI({alert.indicatorPeriod || 14}) {alert.condition === "ABOVE" ? ">" : "<"} {alert.targetPrice} ({alert.interval || "24H"})
                                </>
                              )}
                              {type === "EMA" && (
                                <>
                                  Warunek: Cena {alert.condition === "ABOVE" ? ">" : "<"} EMA({alert.indicatorPeriod || 200}) ({alert.interval || "24H"})
                                </>
                              )}
                            </div>
                            {alert.triggerValue !== undefined && (
                              <div className="text-[9px] text-cyan-400 font-semibold">
                                Wyzwalacz: {" "}
                                {type === "RSI" ? (
                                  `RSI = ${alert.triggerValue}`
                                ) : (
                                  `${pref}${alert.triggerValue.toLocaleString()}${suff}`
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {alertsHistory.length === 0 && (
                        <div className="text-center py-4 text-slate-600 text-[10px] italic font-mono">
                          Brak historii wyzwolonych alertów.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* WIDGET 2: Zintegrowane Portfolio i Dziennik Transakcji */}
                <div id="portfolio-tracker-section" className={`p-4 lg:p-6 space-y-4 scroll-mt-14 ${rightPanelTab !== "portfolio" ? "hidden" : ""}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                      <Briefcase className="w-3.5 h-3.5 text-cyan-400" />
                      Zintegrowane Portfolio
                    </h3>
                    <div className="flex bg-slate-950 p-0.5 rounded border border-slate-800 text-[10px] font-mono font-medium shrink-0">
                      <button
                        type="button"
                        onClick={() => setPortfolioCurrency("PLN")}
                        className={`px-2 py-0.5 rounded transition cursor-pointer ${portfolioCurrency === "PLN" ? "bg-cyan-600 text-white shadow font-bold" : "text-slate-400 hover:text-slate-200"
                          }`}
                      >
                        PLN
                      </button>
                      <button
                        type="button"
                        onClick={() => setPortfolioCurrency("USD")}
                        className={`px-2 py-0.5 rounded transition cursor-pointer ${portfolioCurrency === "USD" ? "bg-cyan-600 text-white shadow font-bold" : "text-slate-400 hover:text-slate-200"
                          }`}
                      >
                        USD
                      </button>
                    </div>
                  </div>

                  {/* Portfolio Mode Toggle */}
                  <div className="grid grid-cols-2 gap-1.5 p-0.5 bg-slate-950/80 rounded-lg border border-slate-850">
                    <button
                      type="button"
                      onClick={() => setIsDemoMode(false)}
                      className={`text-center py-1 rounded text-3xs font-mono font-bold tracking-wider uppercase transition cursor-pointer ${!isDemoMode ? "bg-cyan-950 text-cyan-300 border border-cyan-800/40" : "text-slate-500 hover:text-slate-300"
                        }`}
                    >
                      💼 PORTFEL REALNY
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDemoMode(true)}
                      className={`text-center py-1 rounded text-3xs font-mono font-bold tracking-wider uppercase transition cursor-pointer ${isDemoMode ? "bg-emerald-950 text-emerald-300 border border-emerald-800/40 animate-pulse" : "text-slate-500 hover:text-slate-305"
                        }`}
                    >
                      🎮 PAPER TRADING (DEMO)
                    </button>
                  </div>

                  {/* Navigation Tabs */}
                  <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-850">
                    <button
                      type="button"
                      onClick={() => setPortfolioTab("holdings")}
                      className={`flex-1 text-center py-1.5 rounded text-2xs font-mono transition cursor-pointer ${portfolioTab === "holdings" ? "bg-cyan-950 text-cyan-300 font-bold" : "text-slate-500 hover:text-slate-350"
                        }`}
                    >
                      Aktywa
                    </button>
                    <button
                      type="button"
                      onClick={() => setPortfolioTab("transactions")}
                      className={`flex-1 text-center py-1.5 rounded text-2xs font-mono transition cursor-pointer ${portfolioTab === "transactions" ? "bg-cyan-950 text-cyan-300 font-bold" : "text-slate-500 hover:text-slate-355"
                        }`}
                    >
                      Dziennik ({transactions.filter(t => ((t.isDemo || false) === isDemoMode) && (t.assetType || "crypto") === activeAssetTab).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPortfolioTab("add")}
                      className={`flex-1 text-center py-1.5 rounded text-2xs font-mono transition cursor-pointer ${portfolioTab === "add" ? "bg-cyan-950 text-cyan-300 font-bold" : "text-slate-500 hover:text-slate-355"
                        }`}
                    >
                      + Nowa
                    </button>
                  </div>

                  {portfolioTab === "holdings" && (
                    <div className="space-y-4">
                      <React.Suspense fallback={<div className="p-4 text-xs font-mono text-slate-400">Ładowanie historii portfela...</div>}>
        <PortfolioHistory key={`${isDemoMode}:${activeAssetTab}`} isDemo={isDemoMode} transactions={transactions} points={portfolioHistory} startedAt={portfolioTrackingStartedAt} firstTransactionAt={portfolioFirstTransactionAt} backfillRunning={portfolioBackfillRunning} backfillErrors={portfolioBackfillErrors} assetType={activeAssetTab} currency={portfolioCurrency} usdPlnRate={usdPlnRate} />
      </React.Suspense>
                      {/* Overall Value Indicator */}
                      <div className="bg-slate-950/80 p-4 border border-slate-850 rounded-xl relative overflow-hidden">
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-2xs text-slate-500 uppercase font-mono">
                            {isDemoMode ? `Equity (${activeAssetTab})` : `Wycena (${activeAssetTab})`}
                          </span>
                          <span className={`text-2xs font-mono font-bold flex items-center gap-0.5 ${!portfolioStats.valuationComplete ? "text-slate-400" : portfolioStats.profitLoss >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                            {portfolioStats.valuationComplete ? `${portfolioStats.profitLoss >= 0 ? "+" : ""}${portfolioStats.profitLossPercent.toFixed(2)}%` : "Brak wyceny"}
                          </span>
                        </div>
                        <div className="text-2xl font-mono text-white font-bold tracking-tight">
                          {portfolioStats.valuationComplete
                            ? `${portfolioCurrency === "USD" ? "$" : ""}${(isDemoMode ? portfolioStats.totalCurrent + portfolioStats.virtualCash : portfolioStats.totalCurrent).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${portfolioCurrency === "PLN" ? " zł" : ""}`
                            : `Brak wyceny (${portfolioStats.missingCurrentPrices} aktywów)`}
                        </div>

                        {isDemoMode && (
                          <div className="mt-2.5 pt-2 border-t border-slate-900 flex justify-between items-center text-[10px] font-mono">
                            <span className="text-slate-500">Wartość:</span>
                            <span className="text-slate-300">{portfolioStats.valuationComplete ? `${portfolioCurrency === "USD" ? "$" : ""}${portfolioStats.totalCurrent.toLocaleString(undefined, { maximumFractionDigits: 2 })}${portfolioCurrency === "PLN" ? " zł" : ""}` : "Brak wyceny"}</span>
                            <span className="text-slate-500 ml-2">Gotówka:</span>
                            <span className="text-emerald-400 font-bold">{portfolioCurrency === "USD" ? "$" : ""}{portfolioStats.virtualCash.toLocaleString(undefined, { maximumFractionDigits: 2 })}{portfolioCurrency === "PLN" ? " zł" : ""}</span>
                          </div>
                        )}

                        {/* Belka Tax Display (GPW Only) */}
                        {activeAssetTab === "gpw" && portfolioStats.estimatedBelkiTax > 0 && (
                          <div className="mt-2.5 pt-2 border-t border-slate-900 flex justify-between items-center text-[10px] font-mono">
                            <span className="text-slate-500">Zysk zr. netto:</span>
                            <span className="text-emerald-400">+{portfolioStats.realizedGpwGains.toLocaleString(undefined, { maximumFractionDigits: 2 })} zł</span>
                            <span className="text-slate-500 ml-2">Podatek Belki:</span>
                            <span className="text-rose-400 font-bold">{portfolioStats.estimatedBelkiTax.toLocaleString(undefined, { maximumFractionDigits: 2 })} zł</span>
                          </div>
                        )}

                        {/* Zsumowany portfel (Combined Portfolio) */}
                        <div className="mt-3 pt-3 border-t border-slate-900 space-y-1 text-2xs font-mono">
                          <div className="flex justify-between items-center text-slate-400 font-bold">
                            <span>ŁĄCZNY PORTFEL:</span>
                            <span className={!portfolioStats.combinedValuationComplete ? "text-slate-400" : portfolioStats.combinedProfitLoss >= 0 ? "text-emerald-400" : "text-rose-400"}>
                              {portfolioStats.combinedValuationComplete ? `${portfolioStats.combinedProfitLoss >= 0 ? "+" : ""}${portfolioStats.combinedProfitLossPercent.toFixed(2)}%` : "Brak wyceny"}
                            </span>
                          </div>
                          <div className="flex justify-between items-baseline">
                            <span className="text-slate-500">Zainwestowane:</span>
                            <span className="text-slate-350">
                              {portfolioCurrency === "USD" ? "$" : ""}
                              {portfolioStats.combinedInvested.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              {portfolioCurrency === "PLN" ? " zł" : ""}
                            </span>
                          </div>
                          <div className="flex justify-between items-baseline">
                            <span className="text-slate-500">Obecna wartość:</span>
                            <span className="text-white font-bold">
                              {portfolioStats.combinedValuationComplete
                                ? `${portfolioCurrency === "USD" ? "$" : ""}${portfolioStats.combinedCurrent.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${portfolioCurrency === "PLN" ? " zł" : ""}`
                                : "Brak wyceny"}
                            </span>
                          </div>
                          {isDemoMode && (
                            <div className="flex justify-between items-baseline">
                              <span className="text-slate-500">Razem gotówka (Paper):</span>
                              <span className="text-emerald-400">
                                {portfolioCurrency === "USD" ? "$" : ""}
                                {portfolioStats.combinedVirtualCash.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                {portfolioCurrency === "PLN" ? " zł" : ""}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Allocation spark graph */}
                      <div className="mt-3 flex h-1.5 w-full bg-slate-800 rounded overflow-hidden">
                        {portfolioStats.filteredPortfolio.length === 0 || !portfolioStats.valuationComplete ? (
                          <div className="w-full h-full bg-slate-700"></div>
                        ) : (
                          portfolioStats.filteredPortfolio.map((p) => {
                            const activeAssetsList = activeAssetTab === "crypto" ? coins : gpwAssets;
                            const currentPrice = getVerifiedPrice(activeAssetsList, p.symbol);
                            const value = p.amount * (currentPrice ?? 0);
                            const percent = portfolioStats.totalCurrent === 0 ? 0 : (value / portfolioStats.totalCurrent) * 100;

                            let bg = "bg-yellow-500";
                            if (p.symbol === "ETH") bg = "bg-indigo-500";
                            else if (p.symbol === "SOL") bg = "bg-cyan-500";
                            else if (p.symbol === "ADA") bg = "bg-teal-500";
                            else if (p.symbol === "DOT") bg = "bg-pink-500";
                            else if (p.symbol === "UNI") bg = "bg-rose-500";
                            else if (p.symbol === "AAVE") bg = "bg-purple-600";
                            else if (p.symbol === "MKR") bg = "bg-emerald-600";
                            else if (p.symbol === "LDO") bg = "bg-sky-400";
                            else if (p.symbol === "DOGE") bg = "bg-amber-600";
                            else if (p.symbol === "SHIB") bg = "bg-orange-600";
                            else if (p.symbol === "PEPE") bg = "bg-green-500";
                            else if (p.symbol === "WIF") bg = "bg-amber-850";
                            else if (p.symbol === "BONK") bg = "bg-yellow-600";
                            else if (p.symbol === "WIG20") bg = "bg-sky-500";
                            else if (p.symbol === "PKN") bg = "bg-red-600";
                            else if (p.symbol === "PKO") bg = "bg-blue-600";
                            else if (p.symbol === "PEO") bg = "bg-red-500";
                            else if (p.symbol === "KGH") bg = "bg-amber-700";
                            else if (p.symbol === "PZU") bg = "bg-blue-800";
                            else if (p.symbol === "ALE") bg = "bg-orange-500";
                            else if (p.symbol === "CDR") bg = "bg-zinc-600";
                            else if (p.symbol === "DNP") bg = "bg-green-600";
                            else if (p.symbol === "LPP") bg = "bg-zinc-805";

                            return (
                              <div
                                key={p.symbol}
                                className={`${bg} h-full`}
                                style={{ width: `${percent}%` }}
                                title={`${p.symbol}: ${percent.toFixed(1)}%`}
                              ></div>
                            );
                          })
                        )}
                      </div>

                      <div className="flex flex-wrap justify-between mt-2.5 text-[8.5px] text-slate-400 uppercase font-mono font-semibold gap-1">
                        {portfolioStats.filteredPortfolio.length === 0 ? (
                          <span>Portfel jest pusty</span>
                        ) : !portfolioStats.valuationComplete ? (
                          <span>Podział niedostępny bez aktualnych notowań</span>
                        ) : (
                          portfolioStats.filteredPortfolio.map((p) => {
                            const activeAssetsList = activeAssetTab === "crypto" ? coins : gpwAssets;
                            const currentPrice = getVerifiedPrice(activeAssetsList, p.symbol);
                            const value = p.amount * (currentPrice ?? 0);
                            const percent = portfolioStats.totalCurrent === 0 ? 0 : (value / portfolioStats.totalCurrent) * 100;
                            return (
                              <span key={p.symbol}>
                                {p.symbol}: {percent.toFixed(0)}%
                              </span>
                            );
                          })
                        )}
                      </div>

                      {/* Dynamic portfolio listings */}
                      <div className="text-xs space-y-1.5 max-h-[190px] overflow-y-auto pr-1">
                        {portfolioStats.filteredPortfolio.map((p) => {
                          const activeAssetsList = activeAssetTab === "crypto" ? coins : gpwAssets;
                          const curPriceRaw = streamConnected ? getVerifiedPrice(activeAssetsList, p.symbol) : null;
                          const isCrypto = (p.assetType || "crypto") === "crypto";

                          let avgBuy = p.averageBuyPrice;
                          let curPrice = curPriceRaw;

                          if (isCrypto && portfolioCurrency === "PLN") {
                            avgBuy *= usdPlnRate;
                            if (curPrice !== null) curPrice *= usdPlnRate;
                          } else if (!isCrypto && portfolioCurrency === "USD") {
                            avgBuy /= usdPlnRate;
                            if (curPrice !== null) curPrice /= usdPlnRate;
                          }

                          const liveVal = curPrice === null ? null : p.amount * curPrice;
                          const liveGain = liveVal === null ? null : liveVal - p.amount * avgBuy;

                          const curPref = portfolioCurrency === "USD" ? "$" : "";
                          const curSign = portfolioCurrency === "PLN" ? " zł" : "";
                          return (
                            <div key={p.symbol} className="p-2.5 bg-slate-900 border border-slate-850 rounded-xl flex items-center justify-between hover:border-slate-700 transition duration-150">
                              <div className="flex-1 min-w-0 pr-2">
                                <span className="font-bold font-mono text-slate-200">{p.symbol}</span>
                                <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                                  {p.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} szt. @ {curPref}{(avgBuy ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}{curSign}
                                </div>
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <div className="text-right font-mono pr-1.5">
                                  <div className="font-semibold text-white">{liveVal === null ? "Brak wyceny" : `${curPref}${liveVal.toLocaleString(undefined, { maximumFractionDigits: 2 })}${curSign}`}</div>
                                  <div className={`text-[9px] ${liveGain === null ? "text-slate-500" : liveGain >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                                    {liveGain === null ? "Brak notowania" : `${liveGain >= 0 ? "+" : ""}${curPref}${liveGain.toLocaleString(undefined, { maximumFractionDigits: 1 })}${curSign}`}
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 border-l border-slate-800 pl-2">
                                  {/* Zamknij pozycję */}
                                  <button
                                    onClick={() => { if (curPriceRaw !== null) handleMarketClosePosition(p.symbol, p.amount, curPriceRaw); }}
                                    disabled={curPriceRaw === null}
                                    title={curPrice === null ? "Brak aktualnego notowania do zamknięcia pozycji" : `Zamknij pozycję ${p.symbol} po cenie rynkowej (${curPref}{curPrice.toLocaleString()}{curSign})`}
                                    className="p-1 hover:bg-emerald-950/40 text-emerald-400 hover:text-emerald-300 rounded transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>

                                  {/* Wyczyść pozycję */}
                                  <button
                                    onClick={() => handleClearPositionHistory(p.symbol)}
                                    title={`Wyczyść historię transakcji dla ${p.symbol}`}
                                    className="p-1 hover:bg-rose-950/30 text-slate-500 hover:text-rose-450 rounded transition cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}

                        {portfolioStats.filteredPortfolio.length === 0 && (
                          <div className="text-center py-6 text-slate-500 font-mono text-xs">
                            Brak otwartych pozycji. Dodaj transakcję, aby rozpocząć.
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {portfolioTab === "transactions" && (
                    <div className="space-y-3">
                      <div className="text-[10px] font-mono text-slate-400 uppercase tracking-wider flex justify-between items-center">
                        <span>Rejestr Transakcji ({activeAssetTab})</span>
                        <span className="text-[9px] text-slate-500 lowercase">najnowsze pierwsze</span>
                      </div>

                      <div className="space-y-1.5 max-h-[290px] overflow-y-auto pr-1">
                        {transactions
                          .filter((t) => (t.assetType || "crypto") === activeAssetTab && (t.isDemo || false) === isDemoMode)
                          .map((tx) => {
                            const isBuy = tx.type === "BUY";
                            const curPref = activeAssetTab === "gpw" ? "" : "$";
                            const curSign = activeAssetTab === "gpw" ? " zł" : "";
                            return (
                              <div
                                key={tx.id}
                                className="p-2 bg-slate-900 border border-slate-850 rounded flex items-center justify-between text-xs animate-fade-in"
                              >
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${isBuy ? "bg-emerald-950 text-emerald-400 border border-emerald-800/40" : "bg-rose-950 text-rose-400 border border-rose-800/40"
                                      }`}
                                  >
                                    {isBuy ? "KUP" : "SPRZ"}
                                  </span>
                                  <div>
                                    <div className="flex items-center gap-1">
                                      <span className="font-bold font-mono text-slate-200">{tx.symbol}</span>
                                      {tx.emotion && (
                                        <span className="text-[10px]" title={tx.emotion}>
                                          {tx.emotion === "CALM" ? "🧘" : tx.emotion === "FOMO" ? "🚀" : tx.emotion === "GREED" ? "🤑" : tx.emotion === "FEAR" ? "😨" : "😱"}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[9px] text-slate-500 font-mono">
                                      {new Date(tx.date).toLocaleDateString()} {new Date(tx.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </div>
                                    {tx.notes && (
                                      <div className="text-[9px] text-slate-400 italic max-w-[140px] truncate" title={tx.notes}>
                                        "{tx.notes}"
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-3">
                                  <div className="text-right font-mono text-2xs">
                                    <div className="font-semibold text-white">
                                      {tx.amount} szt.
                                    </div>
                                    <div className="text-slate-400">
                                      cena: {curPref}{tx.price.toLocaleString()}{curSign}
                                    </div>
                                    {tx.fee > 0 && (
                                      <div className="text-[8px] text-slate-500">prow: {tx.fee} zł</div>
                                    )}
                                  </div>

                                  <button
                                    onClick={() => handleDeleteTransaction(tx.id)}
                                    title="Usuń transakcję"
                                    className="p-1 hover:bg-rose-950/30 text-slate-500 hover:text-rose-400 rounded transition cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}

                        {transactions.filter((t) => (t.assetType || "crypto") === activeAssetTab).length === 0 && (
                          <div className="text-center py-10 text-slate-500 font-mono text-xs">
                            Brak transakcji w historii.
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {portfolioTab === "add" && (
                    <form onSubmit={handleAddTransaction} className="space-y-3 bg-slate-950/60 p-3 rounded-lg border border-slate-850">
                      <span className="text-2xs text-slate-400 font-bold block mb-1">Zarejestruj nową transakcję:</span>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-slate-500 font-mono uppercase block mb-1">Typ</label>
                          <div className="flex bg-slate-900 rounded p-0.5 border border-slate-850">
                            <button
                              type="button"
                              onClick={() => setNewTxType("BUY")}
                              className={`flex-1 text-center py-1 rounded text-2xs font-mono font-bold transition cursor-pointer ${newTxType === "BUY" ? "bg-emerald-900/60 text-emerald-300" : "text-slate-500 hover:text-slate-300"
                                }`}
                            >
                              Kupno
                            </button>
                            <button
                              type="button"
                              onClick={() => setNewTxType("SELL")}
                              className={`flex-1 text-center py-1 rounded text-2xs font-mono font-bold transition cursor-pointer ${newTxType === "SELL" ? "bg-rose-900/60 text-rose-300" : "text-slate-500 hover:text-slate-300"
                                }`}
                            >
                              Sprzedaż
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] text-slate-500 font-mono uppercase block mb-1">Aktywo</label>
                          <select
                            value={newTxSymbol}
                            onChange={(e) => setNewTxSymbol(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-850 rounded px-2 py-1.5 focus:outline-none focus:border-cyan-500 text-2xs font-mono text-white"
                          >
                            {activeAssetTab === "crypto" ? (
                              <>
                                <option value="BTC">BTC</option>
                                <option value="ETH">ETH</option>
                                <option value="SOL">SOL</option>
                                <option value="ADA">ADA</option>
                                <option value="DOT">DOT</option>
                                <option value="UNI">UNI</option>
                                <option value="AAVE">AAVE</option>
                                <option value="MKR">MKR</option>
                                <option value="LDO">LDO</option>
                                <option value="DOGE">DOGE</option>
                                <option value="SHIB">SHIB</option>
                                <option value="PEPE">PEPE</option>
                                <option value="WIF">WIF</option>
                                <option value="BONK">BONK</option>
                              </>
                            ) : (
                              <>
                                <option value="WIG20">WIG20</option>
                                <option value="PKN">PKN</option>
                                <option value="PKO">PKO</option>
                                <option value="PEO">PEO</option>
                                <option value="KGH">KGH</option>
                                <option value="PZU">PZU</option>
                                <option value="ALE">ALE</option>
                                <option value="CDR">CDR</option>
                                <option value="DNP">DNP</option>
                                <option value="LPP">LPP</option>
                              </>
                            )}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <div>
                          <label className="text-[9px] text-slate-500 font-mono uppercase block mb-1">Ilość</label>
                          <input
                            type="number"
                            value={newTxAmount}
                            onChange={(e) => setNewTxAmount(e.target.value)}
                            placeholder="np. 0.5"
                            step="any"
                            required
                            className="w-full bg-slate-900 border border-slate-850 focus:border-cyan-500 focus:outline-none rounded text-2xs p-1.5 font-mono text-white"
                          />
                        </div>

                        <div>
                          <label className="text-[9px] text-slate-500 font-mono uppercase block mb-1">
                            Cena ({activeAssetTab === "crypto" ? "USD" : "PLN"})
                          </label>
                          <input
                            type="number"
                            value={newTxPrice}
                            onChange={(e) => setNewTxPrice(e.target.value)}
                            placeholder="np. 62000"
                            step="any"
                            required
                            className="w-full bg-slate-900 border border-slate-850 focus:border-cyan-500 focus:outline-none rounded text-2xs p-1.5 font-mono text-white"
                          />
                        </div>

                        <div>
                          <label className="text-[9px] text-slate-500 font-mono uppercase block mb-1">Prowizja</label>
                          <input
                            type="number"
                            value={newTxFee}
                            onChange={(e) => setNewTxFee(e.target.value)}
                            placeholder="np. 5"
                            step="any"
                            className="w-full bg-slate-900 border border-slate-850 focus:border-cyan-500 focus:outline-none rounded text-2xs p-1.5 font-mono text-white"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[9px] text-slate-500 font-mono uppercase block mb-1">Emocja</label>
                          <select
                            value={newTxEmotion}
                            onChange={(e) => setNewTxEmotion(e.target.value as any)}
                            className="w-full bg-slate-900 border border-slate-850 focus:border-cyan-500 focus:outline-none rounded text-2xs p-1.5 font-mono text-white"
                          >
                            <option value="CALM">🧘 Spokój / Plan</option>
                            <option value="FOMO">🚀 FOMO / Pośpiech</option>
                            <option value="GREED">🤑 Chciwość</option>
                            <option value="FEAR">😨 Strach</option>
                            <option value="PANIC">😱 Panika</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[9px] text-slate-500 font-mono uppercase block mb-1">Notatka (Dziennik)</label>
                          <input
                            type="text"
                            value={newTxNotes}
                            onChange={(e) => setNewTxNotes(e.target.value)}
                            placeholder="np. zakupy na korekcie RSI"
                            className="w-full bg-slate-900 border border-slate-850 focus:border-cyan-500 focus:outline-none rounded text-2xs p-1.5 font-mono text-white"
                          />
                        </div>
                      </div>

                      <div className="flex justify-between items-center pt-2 border-t border-slate-900">
                        {portfolioSuccessMsg ? (
                          <span className="text-[10px] text-emerald-400 font-medium">{portfolioSuccessMsg}</span>
                        ) : (
                          <span className="text-[9px] text-slate-500 font-mono">Średnia cena DCA policzy się sama</span>
                        )}

                        <button
                          type="submit"
                          className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-2xs font-mono font-bold transition active:scale-95 cursor-pointer"
                        >
                          Dodaj Transakcję
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* WIDGET 2.5: DCA Optimizer Widget */}
                <div className={`p-4 lg:p-6 ${rightPanelTab !== "dca" ? "hidden" : ""}`}>
                  <React.Suspense fallback={<div className="p-4 text-xs font-mono text-slate-400">Ładowanie symulatora DCA...</div>}>
        <DCAOptimizerWidget selectedCoin={selectedCoin} historicalPrices={mainChartData.prices} activeInterval={chartInterval} />
      </React.Suspense>
                </div>

                {/* WIDGET 3: Live System Events and Triggered Notifications logs */}
                <div id="live-logs-section" className={`p-4 lg:p-6 space-y-4 flex-1 flex flex-col min-h-[350px] ${rightPanelTab !== "logs" ? "hidden" : ""}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                      <History className="w-3.5 h-3.5 text-cyan-400" />
                      Dziennik Zdarzeń (Live Logs)
                    </h3>
                    <span className="text-2xs text-emerald-400 font-mono">M24 Active</span>
                  </div>

                  {/* Notification Events Block */}
                  <div className="flex-1 overflow-y-auto space-y-2 max-h-[320px] pr-1">
                    {notifications.map((notif) => {
                      let badgeColor = "bg-slate-800 text-slate-400";
                      if (notif.type === "price_alert") badgeColor = "bg-rose-950/40 text-rose-300 border-rose-800/40";
                      if (notif.type === "portfolio") badgeColor = "bg-amber-950/40 text-amber-350 border-amber-800/40";
                      if (notif.type === "trend") badgeColor = "bg-cyan-950/40 text-cyan-300 border-cyan-800/40";

                      return (
                        <div key={notif.id} className="p-2.5 bg-slate-950/60 rounded border border-slate-855 text-[11px] space-y-1">
                          <div className="flex justify-between items-start">
                            <span className="font-semibold text-slate-200">{notif.title}</span>
                            <span className="text-[9px] text-slate-500 font-mono">
                              {new Date(notif.timestamp).toLocaleTimeString()}
                            </span>
                          </div>
                          <p className="text-slate-450 leading-relaxed font-sans">{notif.body}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>

              </>
            )}
          </aside>
        </main>
      </div>

      {/* FOOTER AREA */}
      <footer className="h-8 border-t border-slate-800 bg-slate-950 flex items-center px-4 justify-between text-[10px] text-slate-500 shrink-0 select-none">
        <div className="flex gap-4">
          <span>
            Sentyment Globalny: <span className="text-amber-500 font-bold uppercase tracking-widest">Chciwość (72)</span>
          </span>
          <FooterClock />
        </div>

        <div className="flex gap-4 items-center font-mono">
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-ping"></span>
            System Status: OK ({window.location.port || '80'})
          </div>
          <span className="text-slate-400 font-bold uppercase tracking-tighter">v2.5.2 PRO Edition</span>
        </div>
      </footer>

      {/* FLOATING SCREEN SCROLL CONTROL RAIL (BELKA DO PRZEWIJANIA EKRANU) */}
      <div className="fixed bottom-12 sm:bottom-6 right-3 sm:right-6 z-40 flex items-center gap-1.5 p-1.5 bg-slate-900/90 border border-slate-700/80 backdrop-blur-md rounded-xl shadow-2xl shadow-slate-950/80 transition-all duration-300 hover:border-emerald-500/50">
        <div className="px-2 py-1 bg-slate-950 rounded-lg text-2xs font-mono font-bold text-emerald-400 border border-slate-800 flex items-center gap-1" title="Postęp przewijania ekranu">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
          <span>{Math.round(scrollProgress)}%</span>
        </div>
        <button
          onClick={() => {
            if (mainScrollRef.current) {
              mainScrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
            }
          }}
          className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-cyan-300 rounded-lg text-xs font-mono transition cursor-pointer flex items-center gap-1 border border-slate-700 active:scale-95"
          title="Przewiń do samej góry"
        >
          <ChevronLeft className="w-3.5 h-3.5 rotate-90 text-cyan-400" />
          <span className="hidden sm:inline text-2xs font-semibold">Góra</span>
        </button>
        <button
          onClick={() => {
            if (mainScrollRef.current) {
              mainScrollRef.current.scrollTo({ top: mainScrollRef.current.scrollHeight, behavior: "smooth" });
            }
          }}
          className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-cyan-300 rounded-lg text-xs font-mono transition cursor-pointer flex items-center gap-1 border border-slate-700 active:scale-95"
          title="Przewiń na sam dół"
        >
          <ChevronRight className="w-3.5 h-3.5 rotate-90 text-emerald-400" />
          <span className="hidden sm:inline text-2xs font-semibold">Dół</span>
        </button>
      </div>

      {/* MOBILE BOTTOM NAVIGATION BAR */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-app-bg/95 border-t border-slate-800 backdrop-blur-md flex items-center justify-around py-1.5 px-2 sm:hidden shadow-2xl">
        <button
          onClick={() => setActiveMainTab("dashboard")}
          className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-lg text-[10px] font-mono transition ${activeMainTab === "dashboard" ? "text-cyan-400 font-bold bg-slate-800/80" : "text-slate-400"}`}
        >
          <Sliders className="w-4 h-4" />
          <span>Panel</span>
        </button>
        <button
          onClick={() => setActiveMainTab("news")}
          className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-lg text-[10px] font-mono transition ${activeMainTab === "news" ? "text-cyan-400 font-bold bg-slate-800/80" : "text-slate-400"}`}
        >
          <Newspaper className="w-4 h-4" />
          <span>Wiadomości</span>
        </button>
        <button
          onClick={() => setActiveMainTab("backtest")}
          className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-lg text-[10px] font-mono transition ${activeMainTab === "backtest" ? "text-emerald-400 font-bold bg-slate-800/80" : "text-slate-400"}`}
        >
          <FlaskConical className="w-4 h-4" />
          <span>Backtest</span>
        </button>
        <button
          onClick={() => setActiveMainTab("journal")}
          className={`flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-lg text-[10px] font-mono transition ${activeMainTab === "journal" ? "text-indigo-400 font-bold bg-slate-800/80" : "text-slate-400"}`}
        >
          <BookOpen className="w-4 h-4" />
          <span>Dziennik</span>
        </button>
        <button
          onClick={() => {
            setActiveMainTab("dashboard");
            setRightPanelTab("portfolio");
            setIsRightPanelCollapsed(false);
          }}
          className="flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-lg text-[10px] font-mono transition text-amber-400"
        >
          <Briefcase className="w-4 h-4" />
          <span>Portfel</span>
        </button>
      </div>

      {showSettingsModal && (
        <React.Suspense fallback={null}>
          <AiProviderSettings onClose={() => setShowSettingsModal(false)} onChange={setLlmProvider} />
        </React.Suspense>
      )}

    </div>
  );
}
