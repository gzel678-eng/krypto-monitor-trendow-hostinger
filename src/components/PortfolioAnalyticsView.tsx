import React, { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import {
  PieChart,
  TrendingUp,
  TrendingDown,
  ArrowUpDown,
  AlertTriangle,
  Sparkles,
  Loader2,
  Zap,
  Award,
  DollarSign,
  MessageSquare,
  Send,
  Bot,
  User,
  X,
  Download,
} from "lucide-react";
import {
  AssetType,
  CryptoData,
  PortfolioCoin,
  PortfolioHistoryPoint,
  Transaction,
} from "../types";
import { getVerifiedPrice } from "../utils/portfolioValuation";
import { buildAiRequestHeaders } from "../utils/aiHeaders";
import { PortfolioHistory } from "./PortfolioHistory";

interface PortfolioAnalyticsViewProps {
  portfolio: PortfolioCoin[];
  transactions: Transaction[];
  coins: CryptoData[];
  gpwAssets: CryptoData[];
  euAssets: CryptoData[];
  portfolioCurrency: "PLN" | "USD";
  setPortfolioCurrency: (c: "PLN" | "USD") => void;
  usdPlnRate: number;
  fxRates?: { USD: number; EUR: number; GBP: number };
  isDemoMode: boolean;
  streamConnected: boolean;
  portfolioHistory: PortfolioHistoryPoint[];
  portfolioTrackingStartedAt: string | null;
  portfolioFirstTransactionAt: string | null;
  portfolioBackfillRunning: boolean;
  portfolioBackfillErrors: string[];
  onSelectAsset: (coin: CryptoData) => void;
}

type SortKey = "value" | "pnl" | "roi" | "change24h" | "share" | "symbol";

const EUR_PLN_APPROX = 4.32;
const GBP_PLN_APPROX = 5.15;

export const PortfolioAnalyticsView: React.FC<PortfolioAnalyticsViewProps> = ({
  portfolio,
  transactions,
  coins,
  gpwAssets,
  euAssets,
  portfolioCurrency,
  setPortfolioCurrency,
  usdPlnRate,
  fxRates,
  isDemoMode,
  streamConnected,
  portfolioHistory,
  portfolioTrackingStartedAt,
  portfolioFirstTransactionAt,
  portfolioBackfillRunning,
  portfolioBackfillErrors,
  onSelectAsset,
}) => {
  const [marketFilter, setMarketFilter] = useState<"all" | AssetType>("all");
  const [sortKey, setSortKey] = useState<SortKey>("value");
  const [sortDesc, setSortDesc] = useState<boolean>(true);
  const [aiReport, setAiReport] = useState<string>("");
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [chatInput, setChatInput] = useState<string>("");
  const [chatLoading, setChatLoading] = useState<boolean>(false);
  const [chatMessages, setChatMessages] = useState<Array<{ role: "user" | "assistant"; content: string; provider?: string; model?: string }>>([]);

  const PORTFOLIO_CHAT_SUGGESTIONS = [
    "Jak zmniejszyć ryzyko koncentracji w moim portfelu?",
    "Oceń moją ekspozycję walutową (USD / PLN / EUR / GBP).",
    "Które pozycje odstają wynikowo i co warto przeanalizować?",
    "Jak zbilansować udział krypto vs akcje GPW i Europa?",
  ];

  const buildPortfolioContextText = () => {
    const posLines = sortedRows.slice(0, 20).map(
      (r) =>
        `- ${r.symbol} (${r.assetType.toUpperCase()}, waluta ${r.nativeCurrency}): ilość ${r.amount}, śr. zakup ${r.avgBuyNative.toFixed(2)} ${r.nativeCurrency}, wartość ${
          r.currentVal !== null ? fmtMoney(r.currentVal) : "brak wyceny"
        }, P&L ${r.pnl !== null ? fmtMoney(r.pnl) : "brak"}, ROI ${r.roi !== null ? `${r.roi.toFixed(2)}%` : "brak"}, 24h ${r.change24h.toFixed(2)}%, udział ${r.share.toFixed(1)}%`
    );
    return [
      `Tryb: ${isDemoMode ? "Paper Trading (Demo)" : "Realny"}, Filtr: ${marketFilter}, Waluta raportu: ${portfolioCurrency}`,
      `Wartość bieżąca: ${fmtMoney(summary.totalCurrent)}, Zainwestowano: ${fmtMoney(summary.totalInvested)}, P&L: ${fmtMoney(summary.totalPnl)} (${summary.totalRoi.toFixed(2)}%), Zmiana 24h: ${fmtMoney(summary.totalDailyPnl)} (${summary.totalDailyPct.toFixed(2)}%), Prowizje: ${fmtMoney(summary.totalFees)}`,
      `Alokacja rynkowa: Krypto ${fmtMoney(summary.marketDist.crypto)}, GPW ${fmtMoney(summary.marketDist.gpw)}, Europa ${fmtMoney(summary.marketDist.eu)}`,
      `Ekspozycja walutowa: USD ${fmtMoney(summary.currencyDist.USD || 0)}, PLN ${fmtMoney(summary.currencyDist.PLN || 0)}, EUR ${fmtMoney(summary.currencyDist.EUR || 0)}, GBP ${fmtMoney(summary.currencyDist.GBP || 0)}`,
      `Pozycje (${sortedRows.length}):\n${posLines.join("\n") || "Brak pozycji"}`,
      aiReport ? `Ostatnia ocena AI:\n${aiReport}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  };

  const handleSendPortfolioChat = async (textOverride?: string) => {
    const content = (textOverride ?? chatInput).trim();
    if (!content || chatLoading) return;
    if (!textOverride) setChatInput("");

    const nextMessages = [...chatMessages, { role: "user" as const, content }];
    setChatMessages(nextMessages);
    setChatLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: buildAiRequestHeaders(),
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
          context: {
            mode: "portfolio",
            portfolioSummary: buildPortfolioContextText(),
            coinSymbol: `PORTFEL (${marketFilter.toUpperCase()})`,
            currentPrice: parseFloat(summary.totalCurrent.toFixed(2)),
            change24h: parseFloat(summary.totalDailyPct.toFixed(2)),
            interval: "PORTFEL",
            assetType: marketFilter === "all" ? "crypto" : marketFilter,
            tips: buildPortfolioContextText(),
          },
        }),
      });
      const json = await res.json();
      if (json.success && json.text) {
        setChatMessages((prev) => [
          ...prev,
          { role: "assistant", content: json.text, provider: json.provider, model: json.model },
        ]);
      } else {
        setChatMessages((prev) => [
          ...prev,
          { role: "assistant", content: json.error || "Nie udało się uzyskać odpowiedzi agenta analitycznego." },
        ]);
      }
    } catch {
      setChatMessages((prev) => [
        ...prev,
        { role: "assistant", content: "Błąd połączenia z agentem analitycznym." },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const convertToDisplayCurrency = (
    amountInNative: number,
    assetType: AssetType,
    nativeCurrency?: string
  ): number => {
    // Normalize to PLN first, then to USD if needed
    let inPln = amountInNative;
    if (assetType === "crypto") {
      inPln = amountInNative * (fxRates?.USD ?? usdPlnRate);
    } else if (assetType === "eu") {
      const eurRate = fxRates?.EUR ?? EUR_PLN_APPROX;
      const gbpRate = fxRates?.GBP ?? GBP_PLN_APPROX;
      inPln = amountInNative * (nativeCurrency === "GBP" ? gbpRate : eurRate);
    }
    return portfolioCurrency === "PLN" ? inPln : inPln / (fxRates?.USD ?? usdPlnRate);
  };

  const rows = useMemo(() => {
    const filtered = portfolio.filter(
      (p) => marketFilter === "all" || (p.assetType || "crypto") === marketFilter
    );

    const mapped = filtered.map((p) => {
      const aType: AssetType = (p.assetType || "crypto") as AssetType;
      const pool = aType === "crypto" ? coins : aType === "gpw" ? gpwAssets : euAssets;
      const assetObj = pool.find((a) => a.symbol.toUpperCase() === p.symbol.toUpperCase());
      const curPriceRaw = streamConnected ? getVerifiedPrice(pool, p.symbol) : null;
      const nativeCurrency =
        aType === "crypto" ? "USD" : aType === "gpw" ? "PLN" : assetObj?.currency || (p.symbol.endsWith(".L") ? "GBP" : "EUR");

      const invested = convertToDisplayCurrency(p.amount * p.averageBuyPrice, aType, nativeCurrency);
      const currentVal =
        curPriceRaw !== null ? convertToDisplayCurrency(p.amount * curPriceRaw, aType, nativeCurrency) : null;
      const pnl = currentVal !== null ? currentVal - invested : null;
      const roi = pnl !== null && invested > 0 ? (pnl / invested) * 100 : null;
      const change24h = assetObj?.change24h ?? 0;
      const dailyPnl = currentVal !== null ? currentVal * (change24h / (100 + change24h || 100)) : 0;

      return {
        symbol: p.symbol,
        name: assetObj?.name || p.symbol,
        assetType: aType,
        nativeCurrency,
        amount: p.amount,
        avgBuyNative: p.averageBuyPrice,
        curPriceNative: curPriceRaw,
        invested,
        currentVal,
        pnl,
        roi,
        change24h,
        dailyPnl,
        assetObj,
      };
    });

    const totalCurrent = mapped.reduce((s, r) => s + (r.currentVal ?? 0), 0);
    return mapped.map((r) => ({
      ...r,
      share: totalCurrent > 0 && r.currentVal !== null ? (r.currentVal / totalCurrent) * 100 : 0,
    }));
  }, [portfolio, marketFilter, coins, gpwAssets, euAssets, streamConnected, portfolioCurrency, usdPlnRate]);

  const sortedRows = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      let va = 0;
      let vb = 0;
      switch (sortKey) {
        case "symbol":
          return sortDesc ? b.symbol.localeCompare(a.symbol) : a.symbol.localeCompare(b.symbol);
        case "value":
          va = a.currentVal ?? -1;
          vb = b.currentVal ?? -1;
          break;
        case "pnl":
          va = a.pnl ?? -Infinity;
          vb = b.pnl ?? -Infinity;
          break;
        case "roi":
          va = a.roi ?? -Infinity;
          vb = b.roi ?? -Infinity;
          break;
        case "change24h":
          va = a.change24h;
          vb = b.change24h;
          break;
        case "share":
          va = a.share;
          vb = b.share;
          break;
      }
      return sortDesc ? vb - va : va - vb;
    });
    return copy;
  }, [rows, sortKey, sortDesc]);

  const summary = useMemo(() => {
    const totalInvested = rows.reduce((s, r) => s + r.invested, 0);
    const totalCurrent = rows.reduce((s, r) => s + (r.currentVal ?? 0), 0);
    const totalPnl = totalCurrent - totalInvested;
    const totalRoi = totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0;
    const totalDailyPnl = rows.reduce((s, r) => s + r.dailyPnl, 0);
    const totalDailyPct = totalCurrent > 0 ? (totalDailyPnl / totalCurrent) * 100 : 0;

    const totalFees = transactions
      .filter((t) => (t.isDemo || false) === isDemoMode && (marketFilter === "all" || (t.assetType || "crypto") === marketFilter))
      .reduce((s, t) => s + convertToDisplayCurrency(t.fee || 0, (t.assetType || "crypto") as AssetType), 0);

    const byRoi = rows.filter((r) => r.roi !== null).sort((a, b) => (b.roi ?? 0) - (a.roi ?? 0));
    const topGainer = byRoi[0] || null;
    const topLoser = byRoi.length > 1 ? byRoi[byRoi.length - 1] : null;
    const maxConcentration = rows.reduce((m, r) => Math.max(m, r.share), 0);
    const topConcentrated = rows.find((r) => r.share === maxConcentration) || null;

    // Allocation by market & currency
    const marketDist = { crypto: 0, gpw: 0, eu: 0 };
    const currencyDist: Record<string, number> = { USD: 0, PLN: 0, EUR: 0, GBP: 0 };
    for (const r of rows) {
      const val = r.currentVal ?? 0;
      marketDist[r.assetType] += val;
      currencyDist[r.nativeCurrency] = (currencyDist[r.nativeCurrency] || 0) + val;
    }

    return {
      totalInvested,
      totalCurrent,
      totalPnl,
      totalRoi,
      totalDailyPnl,
      totalDailyPct,
      totalFees,
      topGainer,
      topLoser,
      maxConcentration,
      topConcentrated,
      marketDist,
      currencyDist,
    };
  }, [rows, transactions, isDemoMode, marketFilter]);

  const curPref = portfolioCurrency === "USD" ? "$" : "";
  const curSuff = portfolioCurrency === "PLN" ? " zł" : "";
  const fmtMoney = (val: number) =>
    `${curPref}${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${curSuff}`;

  const downloadCsv = (filename: string, headers: string[], csvRows: Array<Array<string | number>>) => {
    const escapeCell = (cell: string | number) => {
      const str = String(cell ?? "");
      return str.includes(";") || str.includes('"') || str.includes("\n")
        ? `"${str.replace(/"/g, '""')}"`
        : str;
    };
    const lines = [headers.map(escapeCell).join(";"), ...csvRows.map((row) => row.map(escapeCell).join(";"))];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPositionsCsv = () => {
    const dateTag = new Date().toISOString().slice(0, 10);
    downloadCsv(
      `portfel_pozycje_${isDemoMode ? "demo" : "real"}_${dateTag}.csv`,
      ["Symbol", "Nazwa", "Rynek", "Waluta bazowa", "Ilość", "Śr. cena zakupu", `Wartość (${portfolioCurrency})`, `P&L (${portfolioCurrency})`, "ROI %", "24h %", "Udział %"],
      sortedRows.map((r) => [
        r.symbol,
        r.name,
        r.assetType.toUpperCase(),
        r.nativeCurrency,
        r.amount,
        r.avgBuyNative.toFixed(4),
        r.currentVal !== null ? r.currentVal.toFixed(2) : "",
        r.pnl !== null ? r.pnl.toFixed(2) : "",
        r.roi !== null ? r.roi.toFixed(2) : "",
        r.change24h.toFixed(2),
        r.share.toFixed(2),
      ])
    );
  };

  const handleExportTransactionsCsv = () => {
    const dateTag = new Date().toISOString().slice(0, 10);
    const filteredTx = transactions.filter(
      (t) => (t.isDemo || false) === isDemoMode && (marketFilter === "all" || (t.assetType || "crypto") === marketFilter)
    );
    downloadCsv(
      `portfel_transakcje_${isDemoMode ? "demo" : "real"}_${dateTag}.csv`,
      ["Data", "Typ", "Symbol", "Rynek", "Ilość", "Cena", "Prowizja", "Emocja", "Notatki"],
      filteredTx.map((t) => [
        t.date,
        t.type,
        t.symbol,
        (t.assetType || "crypto").toUpperCase(),
        t.amount,
        t.price,
        t.fee || 0,
        t.emotion || "",
        t.notes || "",
      ])
    );
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDesc((prev) => !prev);
    else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  const handleAnalyzePortfolioAi = async () => {
    if (rows.length === 0) return;
    setAiLoading(true);
    setAiReport("");
    try {
      const holdingsText = sortedRows
        .slice(0, 12)
        .map(
          (r) =>
            `${r.symbol} (${r.assetType.toUpperCase()}/${r.nativeCurrency}): udział ${r.share.toFixed(1)}%, ROI ${
              r.roi !== null ? `${r.roi.toFixed(1)}%` : "brak"
            }, 24h ${r.change24h.toFixed(1)}%`
        )
        .join("; ");
      const prompt = `Przeanalizuj strukturę portfela inwestycyjnego (${isDemoMode ? "Paper Trading" : "Realny"}, waluta ${portfolioCurrency}, łączna wartość ${fmtMoney(summary.totalCurrent)}, ROI ${summary.totalRoi.toFixed(2)}%): ${holdingsText}. Oceń w 4 zwięzłych punktach po polsku: 1) Dywersyfikację i ryzyko koncentracji, 2) Ekspozycję walutową i rynkową, 3) Największe mocne/słabe punkty, 4) Praktyczną wskazówkę zarządzania ryzykiem.`;

      const res = await fetch("/api/trends", {
        method: "POST",
        headers: buildAiRequestHeaders(),
        body: JSON.stringify({ keyword: prompt }),
      });
      const json = await res.json();
      if (json.success && json.analysis) {
        setAiReport(json.analysis);
      } else {
        setAiReport("Nie udało się wygenerować analizy AI portfela.");
      }
    } catch {
      setAiReport("Błąd połączenia podczas analizy AI portfela.");
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header & Market Filter */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-cyan-500/10 text-cyan-400 rounded-xl border border-cyan-500/20">
            <PieChart className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
              Rozszerzona Analiza Portfela
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-cyan-400 border border-slate-700 uppercase">
                {isDemoMode ? "Paper Trading" : "Realny"}
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Alokacja międzyrynkowa, ekspozycja walutowa, ROI pozycji, prowizje i koncentracja ryzyka
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-xs font-mono">
            {([
              { id: "all", label: "Wszystkie" },
              { id: "crypto", label: "🪙 Krypto" },
              { id: "gpw", label: "🇵🇱 GPW" },
              { id: "eu", label: "🇪🇺 Europa" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMarketFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md transition cursor-pointer ${
                  marketFilter === tab.id ? "bg-slate-800 text-cyan-400 font-bold" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-xs font-mono">
            {(["PLN", "USD"] as const).map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => setPortfolioCurrency(cur)}
                className={`px-2.5 py-1.5 rounded-md transition cursor-pointer ${
                  portfolioCurrency === cur ? "bg-cyan-950 text-cyan-300 font-bold" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {cur}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleAnalyzePortfolioAi}
            disabled={aiLoading || rows.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-lg text-xs font-semibold transition cursor-pointer"
          >
            {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Analiza AI portfela
          </button>

          <button
            type="button"
            onClick={() => setChatOpen((prev) => !prev)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer border ${
              chatOpen
                ? "bg-cyan-600 text-white border-cyan-500"
                : "bg-slate-800 hover:bg-slate-700 text-cyan-300 border-slate-700"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Rozmawiaj z agentem
          </button>

          <button
            type="button"
            onClick={handleExportPositionsCsv}
            disabled={sortedRows.length === 0}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 transition cursor-pointer"
            title="Eksportuj aktualne pozycje do CSV (Excel)"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            Pozycje CSV
          </button>

          <button
            type="button"
            onClick={handleExportTransactionsCsv}
            disabled={transactions.length === 0}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 transition cursor-pointer"
            title="Eksportuj historię transakcji do CSV (PIT-38 / Excel)"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            Transakcje CSV
          </button>
        </div>
      </div>

      {/* Interactive Portfolio Analytical Agent Chat */}
      {chatOpen && (
        <div className="bg-slate-900 border border-cyan-500/40 rounded-xl shadow-2xl overflow-hidden animate-fade-in">
          <div className="px-4 py-3 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-mono uppercase tracking-wider font-bold text-slate-100">
                Agent Analityczny Portfela (AI)
              </span>
              <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">
                · analizuje Twoje pozycje, waluty i ryzyko koncentracji
              </span>
            </div>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-100 rounded transition cursor-pointer"
              aria-label="Zamknij czat portfela"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3 max-h-[340px] overflow-y-auto custom-scrollbar">
            {chatMessages.length === 0 ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">
                  Zadaj pytanie o strukturę swojego portfela, dywersyfikację, ekspozycję walutową lub wybierz gotowy temat:
                </p>
                <div className="flex flex-wrap gap-2">
                  {PORTFOLIO_CHAT_SUGGESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => handleSendPortfolioChat(q)}
                      className="text-left text-[11px] px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/50 text-slate-300 hover:text-cyan-300 transition cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              chatMessages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex gap-2.5 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {msg.role === "assistant" && (
                    <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-3.5 h-3.5 text-cyan-400" />
                    </div>
                  )}
                  <div
                    className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs ${
                      msg.role === "user"
                        ? "bg-cyan-600 text-white"
                        : "bg-slate-950/80 border border-slate-800 text-slate-200 prose prose-invert prose-xs max-w-none"
                    }`}
                  >
                    {msg.role === "assistant" ? (
                      <>
                        <ReactMarkdown>{msg.content}</ReactMarkdown>
                        {msg.model && msg.model !== "none" && (
                          <div className="mt-1.5 text-[9px] font-mono text-slate-500">
                            {msg.provider} / {msg.model}
                          </div>
                        )}
                      </>
                    ) : (
                      msg.content
                    )}
                  </div>
                  {msg.role === "user" && (
                    <div className="w-7 h-7 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                      <User className="w-3.5 h-3.5 text-slate-300" />
                    </div>
                  )}
                </div>
              ))
            )}
            {chatLoading && (
              <div className="flex items-center gap-2 text-xs font-mono text-cyan-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Agent analizuje strukturę portfela...</span>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendPortfolioChat();
            }}
            className="p-3 border-t border-slate-800 bg-slate-950/60 flex gap-2"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Zapytaj agenta o swój portfel (np. czy mam za dużo krypto, jak zbalansować waluty)..."
              className="flex-1 bg-slate-900 border border-slate-800 focus:border-cyan-500 focus:outline-none rounded-lg px-3 py-2 text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={chatLoading || !chatInput.trim()}
              className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Wyślij
            </button>
          </form>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-mono uppercase text-slate-400">Wartość bieżąca</div>
          <div className="text-xl font-mono font-bold text-slate-100 mt-1">{fmtMoney(summary.totalCurrent)}</div>
          <div className="text-[11px] font-mono text-slate-400 mt-1">
            Zainwestowano: {fmtMoney(summary.totalInvested)}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-mono uppercase text-slate-400">Zysk / Strata (ROI)</div>
          <div className={`text-xl font-mono font-bold mt-1 ${summary.totalPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
            {summary.totalPnl >= 0 ? "+" : ""}
            {fmtMoney(summary.totalPnl)}
          </div>
          <div className={`text-[11px] font-mono mt-1 ${summary.totalRoi >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
            {summary.totalRoi >= 0 ? "+" : ""}
            {summary.totalRoi.toFixed(2)}% (Prowizje: {fmtMoney(summary.totalFees)})
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-mono uppercase text-slate-400">Zmiana dzienna (24h)</div>
          <div className={`text-xl font-mono font-bold mt-1 ${summary.totalDailyPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
            {summary.totalDailyPnl >= 0 ? "+" : ""}
            {fmtMoney(summary.totalDailyPnl)}
          </div>
          <div className={`text-[11px] font-mono mt-1 ${summary.totalDailyPct >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
            {summary.totalDailyPct >= 0 ? "+" : ""}
            {summary.totalDailyPct.toFixed(2)}% w ciągu 24h
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-mono uppercase text-slate-400 flex items-center gap-1">
            <Award className="w-3.5 h-3.5 text-amber-400" />
            Lider / Maruder
          </div>
          <div className="mt-1.5 space-y-1 text-xs font-mono">
            {summary.topGainer ? (
              <div className="flex justify-between">
                <span className="text-slate-200 font-bold">{summary.topGainer.symbol}</span>
                <span className="text-emerald-400">
                  {(summary.topGainer.roi ?? 0) >= 0 ? "+" : ""}
                  {(summary.topGainer.roi ?? 0).toFixed(1)}%
                </span>
              </div>
            ) : (
              <div className="text-slate-500">Brak danych</div>
            )}
            {summary.topLoser && (
              <div className="flex justify-between">
                <span className="text-slate-300">{summary.topLoser.symbol}</span>
                <span className={(summary.topLoser.roi ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"}>
                  {(summary.topLoser.roi ?? 0) >= 0 ? "+" : ""}
                  {(summary.topLoser.roi ?? 0).toFixed(1)}%
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Concentration warning */}
      {summary.maxConcentration > 35 && summary.topConcentrated && (
        <div className="bg-amber-950/30 border border-amber-800/50 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            <strong>Wysoka koncentracja ryzyka:</strong> pozycja <strong>{summary.topConcentrated.symbol}</strong> stanowi{" "}
            <strong>{summary.maxConcentration.toFixed(1)}%</strong> wyceny analizowanego portfela.
          </span>
        </div>
      )}

      {/* AI Portfolio Report */}
      {aiReport && (
        <div className="bg-slate-900 border border-indigo-500/30 rounded-xl p-5 shadow-xl">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-indigo-300 font-bold mb-2">
            <Sparkles className="w-4 h-4" />
            Ocena AI struktury portfela
          </div>
          <div className="prose prose-invert prose-sm max-w-none text-slate-200">
            <ReactMarkdown>{aiReport}</ReactMarkdown>
          </div>
        </div>
      )}

      {/* Market & Currency Allocation Bars */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="text-xs font-mono uppercase tracking-wider text-slate-400 font-semibold">
            Alokacja według rynku
          </div>
          {(["crypto", "gpw", "eu"] as const).map((m) => {
            const val = summary.marketDist[m];
            const pct = summary.totalCurrent > 0 ? (val / summary.totalCurrent) * 100 : 0;
            const label = m === "crypto" ? "🪙 Kryptowaluty" : m === "gpw" ? "🇵🇱 GPW (Polska)" : "🇪🇺 Europa (DE/UK)";
            const color = m === "crypto" ? "bg-indigo-500" : m === "gpw" ? "bg-emerald-500" : "bg-cyan-500";
            return (
              <div key={m} className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-slate-300">{label}</span>
                  <span className="text-slate-200 font-semibold">
                    {pct.toFixed(1)}% ({fmtMoney(val)})
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                  <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="text-xs font-mono uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5 text-cyan-400" />
            Ekspozycja walutowa
          </div>
          {(["USD", "PLN", "EUR", "GBP"] as const).map((cur) => {
            const val = summary.currencyDist[cur] || 0;
            const pct = summary.totalCurrent > 0 ? (val / summary.totalCurrent) * 100 : 0;
            const color =
              cur === "USD" ? "bg-sky-500" : cur === "PLN" ? "bg-emerald-500" : cur === "EUR" ? "bg-violet-500" : "bg-amber-500";
            return (
              <div key={cur} className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-slate-300">{cur}</span>
                  <span className="text-slate-200 font-semibold">
                    {pct.toFixed(1)}% ({fmtMoney(val)})
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                  <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Portfolio History Chart (when specific market selected) */}
      {marketFilter !== "all" && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <PortfolioHistory
            isDemo={isDemoMode}
            transactions={transactions}
            points={portfolioHistory}
            startedAt={portfolioTrackingStartedAt}
            firstTransactionAt={portfolioFirstTransactionAt}
            backfillRunning={portfolioBackfillRunning}
            backfillErrors={portfolioBackfillErrors}
            assetType={marketFilter}
            currency={portfolioCurrency}
            usdPlnRate={usdPlnRate}
          />
        </div>
      )}

      {/* Sortable Holdings Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-2xl overflow-x-auto">
        <h3 className="text-sm font-semibold text-slate-100 mb-3">
          Szczegółowa tabela pozycji ({sortedRows.length})
        </h3>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-mono text-slate-400 uppercase">
              {(
                [
                  ["symbol", "Aktywo", "text-left"],
                  ["value", "Wartość", "text-right"],
                  ["pnl", "P&L", "text-right"],
                  ["roi", "ROI %", "text-right"],
                  ["change24h", "24h %", "text-right"],
                  ["share", "Udział", "text-right"],
                ] as const
              ).map(([key, label, align]) => (
                <th key={key} className={`py-2.5 px-2 ${align}`}>
                  <button
                    type="button"
                    onClick={() => toggleSort(key)}
                    className="inline-flex items-center gap-1 hover:text-cyan-400 transition cursor-pointer"
                  >
                    {label}
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
              ))}
              <th className="py-2.5 px-2 text-right">Ilość / Śr. cena</th>
              <th className="py-2.5 px-2 text-right">Analiza</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/50">
            {sortedRows.map((r) => (
              <tr key={`${r.assetType}:${r.symbol}`} className="hover:bg-slate-800/40 transition">
                <td className="py-3 px-2">
                  <div className="font-mono font-bold text-slate-100">{r.symbol}</div>
                  <div className="text-[10px] text-slate-400">
                    {r.name} · {r.assetType.toUpperCase()} ({r.nativeCurrency})
                  </div>
                </td>
                <td className="py-3 px-2 text-right font-mono font-semibold text-slate-100">
                  {r.currentVal !== null ? fmtMoney(r.currentVal) : "Brak wyceny"}
                </td>
                <td className={`py-3 px-2 text-right font-mono ${r.pnl === null ? "text-slate-500" : r.pnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                  {r.pnl !== null ? `${r.pnl >= 0 ? "+" : ""}${fmtMoney(r.pnl)}` : "—"}
                </td>
                <td className={`py-3 px-2 text-right font-mono font-bold ${r.roi === null ? "text-slate-500" : r.roi >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                  {r.roi !== null ? `${r.roi >= 0 ? "+" : ""}${r.roi.toFixed(2)}%` : "—"}
                </td>
                <td className={`py-3 px-2 text-right font-mono ${r.change24h >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                  <span className="inline-flex items-center gap-0.5">
                    {r.change24h >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                    {r.change24h >= 0 ? "+" : ""}
                    {r.change24h.toFixed(2)}%
                  </span>
                </td>
                <td className="py-3 px-2 text-right font-mono text-slate-300">{r.share.toFixed(1)}%</td>
                <td className="py-3 px-2 text-right font-mono text-[11px] text-slate-400">
                  <div>{r.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} szt.</div>
                  <div>@ {r.avgBuyNative.toLocaleString(undefined, { maximumFractionDigits: 2 })} {r.nativeCurrency}</div>
                </td>
                <td className="py-3 px-2 text-right">
                  {r.assetObj && (
                    <button
                      type="button"
                      onClick={() => onSelectAsset(r.assetObj!)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-cyan-600 text-slate-200 hover:text-white border border-slate-700 text-[11px] font-mono transition cursor-pointer"
                    >
                      <Zap className="w-3 h-3" />
                      Wykres
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {sortedRows.length === 0 && (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-500 font-mono">
                  Brak pozycji w wybranym filtrze rynku.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
