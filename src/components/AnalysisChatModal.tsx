import React, { useState, useEffect, useRef } from "react";
import ReactMarkdown from "react-markdown";
import { X, Send, Bot, User, Sparkles, Loader2, MessageSquare, ArrowRight } from "lucide-react";
import type { AssetType } from "../types";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  provider?: string;
  model?: string;
}

interface AnalysisChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  coinSymbol: string;
  coinName: string;
  currentPrice: number;
  change24h: number;
  interval: string;
  assetType: AssetType;
  tipsText: string;
  metrics: any;
  onChat: (messages: Array<{ role: string; content: string }>, context: any) => Promise<any>;
}

const SUGGESTED_QUESTIONS = [
  "Zinterpretuj obecny poziom wskaźnika RSI.",
  "Gdzie znajdują się kluczowe poziomy wsparcia i oporu?",
  "Podsumuj główne czynniki ryzyka dla tej rekomendacji.",
  "Jak ustawić bezpieczny Stop Loss i Take Profit?",
];

export const AnalysisChatModal: React.FC<AnalysisChatModalProps> = ({
  isOpen,
  onClose,
  coinSymbol,
  coinName,
  currentPrice,
  change24h,
  interval,
  assetType,
  tipsText,
  metrics,
  onChat,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  // Reset messages when modal opens or symbol changes
  useEffect(() => {
    if (isOpen) {
      setMessages([
        {
          role: "assistant",
          content: `Cześć! Przeanalizowałem właśnie dane dla **${coinName} (${coinSymbol})** w horyzoncie **${interval}** (bieżąca cena to **${currentPrice} ${assetType === "gpw" ? "PLN" : "USD"}**). \n\nO co chciałbyś zapytać w kontekście tej analizy technicznej?`,
        },
      ]);
      setError(null);
      setInputValue("");
    }
  }, [isOpen, coinSymbol, interval]);

  // Scroll to bottom on new message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  if (!isOpen) return null;

  const handleSendMessage = async (text: string) => {
    if (!text.trim() || loading) return;

    const userMsg: ChatMessage = { role: "user", content: text };
    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setLoading(true);
    setError(null);

    // Build api-compatible history (system instruction is sent separately)
    // Filter out the initial greeting message to ensure Gemini conversation starts with a 'user' turn.
    const history = [...messages, userMsg]
      .filter((m, index) => !(index === 0 && m.role === "assistant"))
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    const context = {
      coinSymbol,
      currentPrice,
      change24h,
      interval,
      assetType,
      metrics,
      tips: tipsText,
    };

    try {
      const data = await onChat(history, context);
      if (data.success) {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: data.text,
            provider: data.provider,
            model: data.model,
          },
        ]);
      } else {
        throw new Error(data.error || "Wystąpił nieznany błąd.");
      }
    } catch (err: any) {
      console.error("Analysis chat error:", err);
      setError(err.message || "Błąd połączenia z serwerem AI.");
    } finally {
      setLoading(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage(inputValue);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden animate-zoom-in">
        
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-950 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                Dyskutuj z AI: {coinSymbol}
                <span className="text-[10px] bg-indigo-500/20 text-indigo-300 font-mono px-2 py-0.5 rounded-full uppercase tracking-wider">
                  {interval}
                </span>
              </h2>
              <p className="text-3xs text-slate-400 mt-0.5">
                Kontekstowy dialog z modelem AI w oparciu o aktualne dane rynkowe
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Messages Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 min-h-[300px]">
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex gap-3.5 max-w-[85%] ${
                msg.role === "user" ? "ml-auto flex-row-reverse" : "mr-auto"
              }`}
            >
              {/* Avatar */}
              <div
                className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs border ${
                  msg.role === "user"
                    ? "bg-indigo-500/15 border-indigo-500/30 text-indigo-300"
                    : "bg-slate-800 border-slate-700 text-slate-300"
                }`}
              >
                {msg.role === "user" ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
              </div>

              {/* Message Content */}
              <div className="space-y-1.5">
                <div
                  className={`p-4 rounded-2xl text-sm leading-relaxed text-slate-300 select-text ${
                    msg.role === "user"
                      ? "bg-indigo-600/90 text-white rounded-tr-none shadow-md shadow-indigo-600/10"
                      : "bg-slate-800/80 border border-slate-800 rounded-tl-none"
                  }`}
                >
                  <div className="prose prose-invert max-w-none text-slate-200 antialiased space-y-2
                    prose-headings:text-slate-100 prose-headings:font-sans prose-headings:font-semibold prose-headings:text-xs
                    prose-strong:text-indigo-300 prose-strong:font-mono
                    prose-ul:list-disc prose-ul:pl-5 prose-li:my-0.5 prose-p:my-1">
                    <ReactMarkdown>{msg.content}</ReactMarkdown>
                  </div>
                </div>

                {/* Message Meta (provider / model info) */}
                {msg.role === "assistant" && (msg.provider || msg.model) && (
                  <div className="text-[10px] text-slate-500 font-mono px-1.5 flex items-center gap-1.5">
                    <span>Model: {msg.model || msg.provider}</span>
                    {msg.model && <span className="opacity-60">({msg.model})</span>}
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Loading Indicator */}
          {loading && (
            <div className="flex gap-3.5 max-w-[85%] mr-auto">
              <div className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center bg-slate-800 border border-slate-700 text-indigo-400 animate-pulse">
                <Bot className="w-4 h-4" />
              </div>
              <div className="bg-slate-850/60 border border-slate-800/50 rounded-2xl rounded-tl-none p-4 flex items-center gap-2.5">
                <Loader2 className="w-4 h-4 text-indigo-400 animate-spin" />
                <span className="text-xs text-slate-400 font-medium">Asystent formułuje odpowiedź...</span>
              </div>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="p-4 bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs rounded-xl flex items-center gap-2">
              <span>⚠️ {error}</span>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Suggestion list */}
        {messages.length === 1 && !loading && (
          <div className="px-6 pb-4 shrink-0 space-y-2">
            <p className="text-[10px] text-slate-500 font-mono uppercase tracking-wide">
              Sugerowane pytania na start:
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_QUESTIONS.map((q, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSendMessage(q)}
                  className="px-3 py-1.5 bg-slate-850 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-slate-200 text-2xs font-medium rounded-lg cursor-pointer transition flex items-center gap-1"
                >
                  {q}
                  <ArrowRight className="w-3 h-3 opacity-50" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Input Footer */}
        <div className="p-4 bg-slate-950 border-t border-slate-800 flex items-center gap-3 shrink-0">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyPress}
            disabled={loading}
            placeholder={loading ? "Oczekiwanie na odpowiedź AI..." : "Wpisz swoje pytanie rynkowe..."}
            className="flex-1 bg-slate-900 border border-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-slate-200 text-sm rounded-xl px-4 py-3 outline-none disabled:opacity-50 transition"
          />
          <button
            onClick={() => handleSendMessage(inputValue)}
            disabled={!inputValue.trim() || loading}
            className="p-3 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white disabled:text-slate-600 rounded-xl cursor-pointer disabled:cursor-not-allowed transition flex items-center justify-center shrink-0 shadow-lg shadow-indigo-600/10"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
