import React, { useState, useEffect } from "react";
import { MarketNewsItem, NotificationLog } from "../types";
import { Search, Globe, Coins, TrendingUp, ChevronRight, Newspaper, AlertCircle, RefreshCw, MessageSquare, ExternalLink, ThumbsUp } from "lucide-react";
import { buildAiRequestHeaders } from "../utils/aiHeaders";

interface MarketNewsProps {
  onAddNotification: (title: string, body: string, type: "system" | "news") => void;
}

function MarketNewsComponent({ onAddNotification }: MarketNewsProps) {
  const [news, setNews] = useState<MarketNewsItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<"all" | "krypto" | "giełda" | "europa" | "globalne">("all");
  const [selectedArticle, setSelectedArticle] = useState<MarketNewsItem | null>(null);
  const [aiSummary, setAiSummary] = useState<string>("");
  const [summaryLoading, setSummaryLoading] = useState(false);

  useEffect(() => {
    fetchNews();
  }, [activeCategory]);

  const fetchNews = async (customQuery?: string) => {
    setLoading(true);
    try {
      const response = await fetch("/api/news", {
        method: "POST",
        headers: buildAiRequestHeaders(),
        body: JSON.stringify({
          query: customQuery || searchQuery || undefined,
          category: activeCategory,
        }),
      });
      const res = await response.json();
      if (res.success) {
        setNews(res.data);
        if (customQuery) {
          onAddNotification(
            "Wyszukiwanie Wiadomości AI",
            `Zakończono pobieranie najnowszych uziemionych zdarzeń dla: "${customQuery}"`,
            "news"
          );
        }
      }
    } catch (err) {
      console.error("Failed to yield market news", err);
    } finally {
      setLoading(false);
    }
  };

  const handleSearchNews = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    fetchNews(searchQuery);
  };

  const handleQuickSearch = (term: string, cat: "all" | "krypto" | "giełda" | "europa" | "globalne") => {
    setSearchQuery(term);
    setActiveCategory(cat);
    // Directly fetch with those parameters
    setLoading(true);
    fetch("/api/news", {
      method: "POST",
      headers: buildAiRequestHeaders(),
      body: JSON.stringify({
        query: term,
        category: cat,
      }),
    })
      .then((res) => res.json())
      .then((res) => {
        if (res.success) {
          setNews(res.data);
          onAddNotification(
            "Szybkie Wywołanie Wiadomości",
            `Pobrano najnowsze nagłówki powiązane z ${term}`,
            "news"
          );
        }
      })
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));
  };

  const fetchAiSummary = async (article: MarketNewsItem) => {
    setSelectedArticle(article);
    setAiSummary("");
    setSummaryLoading(true);

    try {
      const promptText = `Napisz bardzo krótkie, profesjonalne podsumowanie i komentarz ekspercki dla inwestorów rynkowych w języku polskim w formacie Markdown na temat poniższej wiadomości:
Tytuł: "${article.title}"
Streszczenie bazowe: "${article.summary}"
Źródło: ${article.source}
Kategoria: ${article.category}

Odpowiedz w 3 zwięzłych, technicznych punktach (np. wpływ na wycenę bezpośrednią, spodziewana zmienność, stopień krytycyzmu dla GPW/krypto). Maksymalna długość to 100 wyrazów. Bez zbędnych wstępów.`;

      // We use the existing technical analysis endpoint or a proxy call to get prompt answers
      const response = await fetch("/api/trends", {
        method: "POST",
        headers: buildAiRequestHeaders(),
        body: JSON.stringify({ keyword: `Komentarz prasowy: ${article.title}` }),
      });
      const res = await response.json();
      if (res.success) {
        setAiSummary(res.analysis);
      } else {
        setAiSummary(res.error || "Komentarz AI jest chwilowo niedostępny.");
      }
    } catch (err) {
      console.error(err);
      setAiSummary("Wystąpił błąd podczas generowania komentarza AI.");
    } finally {
      setSummaryLoading(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-850 rounded-xl p-5 shadow-2xl space-y-5">
      
      {/* HEADER SECTION WITH ICON */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h3 className="text-md font-sans font-semibold text-slate-100 flex items-center gap-2">
            <Newspaper className="w-5 h-5 text-cyan-400" />
            Wiadomości Rynkowe & Krypto (Live Ticker Stream)
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Aktualne analizy, wiadomości z GPW, rynków europejskich (Niemcy DAX / UK FTSE) oraz krypto
          </p>
        </div>

        {/* Live Counter Badge */}
        <div className="flex items-center gap-2 px-3 py-1 bg-slate-950 border border-slate-800 rounded-lg text-2xs font-mono">
          <span className="text-cyan-400 font-bold">LIVE STREAM</span>
          <span className="w-1.5 h-1.5 bg-cyan-400 rounded-full animate-ping"></span>
        </div>
      </div>

      {/* FILTER BUTTONS & TRENDS RAILS */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex flex-wrap gap-1.5 p-0.5 bg-slate-950 rounded-lg border border-slate-800/80 text-xs text-slate-300">
          {[
            { id: "all", label: "Wszystkie Wiadomości", icon: Globe },
            { id: "krypto", label: "Kryptowaluty", icon: Coins },
            { id: "giełda", label: "Giełda GPW", icon: TrendingUp },
            { id: "europa", label: "Europa (DE / UK)", icon: Globe },
            { id: "globalne", label: "Rynki Globalne", icon: Newspaper },
          ].map((cat) => {
            const IconComp = cat.icon;
            return (
              <button
                key={cat.id}
                onClick={() => {
                  setActiveCategory(cat.id as any);
                  setSearchQuery("");
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md transition text-2xs font-mono uppercase font-semibold ${
                  activeCategory === cat.id
                    ? "bg-cyan-600 text-white shadow-md shadow-cyan-600/10"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-850"
                }`}
              >
                <IconComp className="w-3.5 h-3.5" />
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Refresh News Button */}
        <button
          onClick={() => fetchNews("")}
          className="p-2 bg-slate-800 hover:bg-slate-705 text-slate-300 rounded-lg border border-slate-700 hover:text-cyan-400 transition flex items-center gap-1"
          title="Odśwież kanał wiadomości"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-cyan-400" : ""}`} />
        </button>
      </div>

      {/* SEARCH AND AI GROUNDING SECTION */}
      <form onSubmit={handleSearchNews} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Szukaj gorących tematów (np. WIG20, DAX 40, FTSE 100, EBC, BoE, krypto)..."
            className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 focus:outline-none rounded-xl py-2 pl-10 pr-4 text-xs font-sans text-slate-100 transition"
          />
        </div>
        <button
          type="submit"
          disabled={loading || !searchQuery.trim()}
          className="px-4 py-2 bg-slate-950 hover:bg-slate-900 border border-cyan-800/40 text-cyan-400 hover:text-cyan-300 font-sans font-semibold text-xs rounded-xl transition flex items-center gap-1.5 disabled:opacity-40"
        >
          <Globe className="w-3.5 h-3.5" />
          Realia Web Search [AI]
        </button>
      </form>

      {/* QUICK TOPIC SUGGESTION PILLS */}
      <div className="flex flex-wrap items-center gap-1.5 text-2xs px-1 text-slate-400 font-mono">
        <span>Przykłady:</span>
        <button
          onClick={() => handleQuickSearch("WIG20", "giełda")}
          className="px-2 py-0.5 bg-slate-950 hover:bg-slate-850 border border-slate-800 rounded hover:text-cyan-400 transition"
        >
          #GPW_WIG20
        </button>
        <button
          onClick={() => handleQuickSearch("regulacje kryptowalut w Polsce", "krypto")}
          className="px-2 py-0.5 bg-slate-950 hover:bg-slate-850 border border-slate-800 rounded hover:text-cyan-400 transition"
        >
          #Regulacje_KNF
        </button>
        <button
          onClick={() => handleQuickSearch("reforma stóp procentowych FED", "globalne")}
          className="px-2 py-0.5 bg-slate-950 hover:bg-slate-850 border border-slate-800 rounded hover:text-cyan-400 transition"
        >
          #FED_Stopy
        </button>
        <button
          onClick={() => handleQuickSearch("DAX 40 Niemcy Xetra", "europa")}
          className="px-2 py-0.5 bg-slate-950 hover:bg-slate-850 border border-slate-800 rounded hover:text-cyan-400 transition"
        >
          #DAX40_Niemcy
        </button>
        <button
          onClick={() => handleQuickSearch("FTSE 100 Londyn LSE Bank of England", "europa")}
          className="px-2 py-0.5 bg-slate-950 hover:bg-slate-850 border border-slate-800 rounded hover:text-cyan-400 transition"
        >
          #FTSE100_UK
        </button>
        <button
          onClick={() => handleQuickSearch("analiza ETH", "krypto")}
          className="px-2 py-0.5 bg-slate-950 hover:bg-slate-850 border border-slate-800 rounded hover:text-cyan-400 transition"
        >
          #Ethereum_Sec
        </button>
      </div>

      {/* MAIN TWO-COLUMN NEWS WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-1">
        
        {/* LEFT COLUMN: News Stream Roll (7 Columns) */}
        <div className="lg:col-span-7 space-y-2 max-h-[460px] overflow-y-auto pr-1">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-500 font-mono text-xs gap-3">
              <RefreshCw className="w-8 h-8 animate-spin text-cyan-400" />
              <span>Pobieranie najświeższego strumienia informacji rynkowych...</span>
            </div>
          ) : news.length > 0 ? (
            news.map((item) => {
              // Decide sentiment badge colors
              let sentBg = "bg-slate-950/80 border-slate-805 text-slate-400";
              let sentDot = "bg-slate-500";
              let sentLabel = "Neuralny";
              let sentimentText = item.sentiment?.toLowerCase();

              if (sentimentText === "bullish") {
                sentBg = "bg-emerald-950/45 border-emerald-900/60 text-emerald-400 border";
                sentDot = "bg-emerald-400";
                sentLabel = "Byczy / Kupuj";
              } else if (sentimentText === "bearish") {
                sentBg = "bg-rose-950/45 border-rose-900/60 text-rose-400 border";
                sentDot = "bg-rose-400";
                sentLabel = "Niedźwiedzi / Sprzedaj";
              }

              return (
                <div
                  key={item.id}
                  onClick={() => fetchAiSummary(item)}
                  className={`p-3.5 rounded-xl border transition text-left cursor-pointer relative group ${
                    selectedArticle?.id === item.id
                      ? "bg-slate-850/90 border-cyan-500/80 shadow-md shadow-cyan-950/20"
                      : "bg-slate-950/60 border-slate-850 hover:border-slate-700 hover:bg-slate-900/60"
                  }`}
                >
                  {/* Category Stamp & Sentiment Indicator */}
                  <div className="flex justify-between items-center mb-1.5">
                    <span className="text-[10px] uppercase font-mono tracking-wider font-bold text-slate-500 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                      {item.category}
                    </span>
                    
                    <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded text-[9px] font-mono font-medium ${sentBg}`}>
                      <span className={`w-1 h-1 rounded-full ${sentDot}`}></span>
                      {sentLabel}
                    </div>
                  </div>

                  {/* Title Segment */}
                  <h4 className="text-xs sm:text-sm font-sans font-bold text-slate-100 group-hover:text-cyan-400 transition leading-snug">
                    {item.title}
                  </h4>

                  {/* Summary Text */}
                  <p className="text-xs text-slate-400 line-clamp-2 mt-1.5 font-sans leading-relaxed">
                    {item.summary}
                  </p>

                  {/* Footer Meta */}
                  <div className="flex justify-between items-center mt-3 pt-2.5 border-t border-slate-900/80 text-[10px] font-mono text-slate-500">
                    <span className="flex items-center gap-1 font-semibold">
                      <ThumbsUp className="w-3 h-3 text-cyan-500" />
                      Źródło: {item.source}
                    </span>
                    <span>
                      {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • {new Date(item.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                    </span>
                  </div>

                  {/* Highlight bar hover effect */}
                  <div className="absolute top-0 bottom-0 left-0 w-1 bg-cyan-600 rounded-l opacity-0 group-hover:opacity-100 transition duration-150"></div>
                </div>
              );
            })
          ) : (
            <div className="flex flex-col items-center justify-center py-20 text-slate-500 border border-dashed border-slate-800 rounded-xl bg-slate-950/30 gap-1.5">
              <AlertCircle className="w-8 h-8 text-slate-600" />
              <span className="text-xs font-mono">Brak dopasowanych wiadomości prasowych.</span>
              <button
                onClick={() => {
                  setSearchQuery("");
                  setActiveCategory("all");
                }}
                className="mt-2 text-2xs text-cyan-400 font-mono font-semibold hover:underline"
              >
                Pokaż wszystkie domyślne wiadomości
              </button>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: AI Expert Commentary Sidebar (5 Columns) */}
        <div className="lg:col-span-5">
          {selectedArticle ? (
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-850 space-y-4">
              <div className="flex justify-between items-start pb-3 border-b border-slate-900">
                <div>
                  <h4 className="text-2xs font-mono uppercase tracking-widest text-[#6366f1] font-bold">
                    Komentarz Konsensusu AI
                  </h4>
                  <span className="text-[10px] text-slate-400">Dla wybranego artykułu</span>
                </div>

                <a
                  href={selectedArticle.url || "https://google.com"}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 text-[10px] font-mono px-2 py-1 bg-slate-900 border border-slate-800 text-slate-400 hover:text-white rounded transition"
                >
                  <span>Źródło</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {/* Title & Category Info */}
              <div className="space-y-1">
                <span className="px-1.5 py-0.5 bg-slate-900 text-[9px] font-mono text-cyan-400 rounded border border-slate-850">
                  {selectedArticle.category}
                </span>
                <h5 className="text-xs font-bold text-white leading-snug">
                  {selectedArticle.title}
                </h5>
              </div>

              {/* Content Panel */}
              <div className="p-3 bg-slate-900/60 rounded-lg border border-slate-850/60 text-xs text-slate-300 space-y-2 font-sans">
                <p className="italic text-slate-400">"{selectedArticle.summary}"</p>
              </div>

              {/* AI summary results workspace */}
              <div className="pt-3 border-t border-slate-900">
                <div className="flex items-center gap-1.5 mb-2">
                  <MessageSquare className="w-4.5 h-4.5 text-cyan-500" />
                  <span className="text-[11px] font-mono text-slate-300 font-bold">Zalecenia Strategiczne:</span>
                </div>

                {summaryLoading ? (
                  <div className="flex flex-col items-center justify-center py-10 gap-2 text-[11px] font-mono text-slate-400 bg-app-bg/40 border border-slate-900 rounded-lg">
                    <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
                    <span>Gemini generuje punkty decyzyjne...</span>
                  </div>
                ) : aiSummary ? (
                  <div className="text-xs text-slate-300 font-sans leading-relaxed space-y-2 whitespace-pre-wrap max-h-[220px] overflow-y-auto pr-1">
                    {aiSummary}
                  </div>
                ) : (
                  <button
                    onClick={() => fetchAiSummary(selectedArticle)}
                    className="w-full text-center py-2 bg-cyan-950/40 hover:bg-cyan-900/30 border border-cyan-800/50 text-cyan-400 font-mono text-[10px] uppercase rounded-md transition font-semibold"
                  >
                    Przeprowadź Analizę Inwestorską
                  </button>
                )}
              </div>
              
              <div className="text-[9px] font-mono text-slate-500 text-center pb-1">
                Treści generowane maszynowo na podbudowie wyszukiwarek giełdowych.
              </div>
            </div>
          ) : (
            <div className="bg-slate-950/45 p-12 rounded-xl border border-dashed border-slate-850 text-center flex flex-col items-center justify-center min-h-[300px] gap-2">
              <Newspaper className="w-10 h-10 text-slate-700 animate-pulse" />
              <span className="text-xs text-slate-400 font-sans font-bold">Wybierz wydarzenie ze strumienia</span>
              <p className="text-2xs text-slate-500 font-mono leading-normal max-w-[200px]">
                Kliknij na wybrany nagłówek, aby natychmiast wygenerować punkty decyzyjne i opinię ekspertów pod kątem inwestycji!
              </p>
            </div>
          )}
        </div>

      </div>

    </div>
  );
}

export const MarketNews = React.memo(MarketNewsComponent);
