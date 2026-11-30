import { useEffect, useRef, useState } from "react";
import { DEFAULT_PROVIDER_MODELS } from "../../llm/providerSelection";
import {
  getStoredGeminiApiKey,
  getStoredLlmProvider,
  getStoredModel,
  setStoredLlmProvider,
  setStoredModel,
  type LlmProviderChoice,
} from "../utils/aiHeaders";
import { Cpu, Cloud, Key, CheckCircle, AlertCircle, RefreshCw, Zap, ExternalLink, X, ShieldCheck } from "lucide-react";

type Provider = {
  id: LlmProviderChoice;
  label: string;
  billing: "local" | "subscription" | "api";
  authMode: string;
  connected: boolean | null;
};
type CredentialMode = "environment" | "keyring";
type Model = { id: string; label: string };

const billingLabel: Record<"local" | "subscription" | "api", string> = {
  local: "Lokalny serwer (Ollama / LM Studio)",
  subscription: "Subskrypcja (CLI / Sesja)",
  api: "API Klucz",
};

export default function AiProviderSettings({
  onClose,
  onChange,
}: {
  onClose: () => void;
  onChange: (provider: LlmProviderChoice) => void;
}) {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [credentialMode, setCredentialMode] = useState<CredentialMode>("keyring");
  const [providerId, setProviderId] = useState<LlmProviderChoice>(getStoredLlmProvider);
  const [models, setModels] = useState<Model[]>([]);
  const [modelId, setModelId] = useState(() => getStoredModel(getStoredLlmProvider()));
  const [key, setKey] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState("");
  const [legacyGeminiKey, setLegacyGeminiKey] = useState(getStoredGeminiApiKey);
  const modelRequestId = useRef(0);

  const refreshProviders = async () => {
    try {
      const response = await fetch("/api/llm/providers");
      const data = await response.json();
      if (data.success) {
        setProviders(data.providers);
        setCredentialMode(data.credentialMode === "environment" ? "environment" : "keyring");
        if (data.credentialMode === "environment") setKey("");
      }
    } catch {
      setStatus("Błąd pobierania listy dostawców.");
    }
  };

  const refreshModels = async (id: LlmProviderChoice) => {
    const requestId = ++modelRequestId.current;
    try {
      setBusy(true);
      const response = await fetch(`/api/llm/providers/${id}/models`);
      const data = await response.json();
      if (requestId !== modelRequestId.current) return;
      if (!response.ok) {
        setModels([]);
        setModelId("");
        if (data.error?.code === "AUTH_REQUIRED") {
          setStatus("Połącz konto lub podaj klucz API, aby wyświetlić modele.");
        } else {
          setStatus("Nie udało się pobrać modeli z serwera.");
        }
        return;
      }

      const fetchedModels: Model[] = data.models || [];
      setModels(fetchedModels);

      // Restore previously saved model for this provider, or select best available
      const savedForProvider = getStoredModel(id);
      const exists = fetchedModels.some((m) => m.id === savedForProvider);

      if (exists) {
        setModelId(savedForProvider);
      } else if (fetchedModels.length > 0) {
        const defaultChoice = DEFAULT_PROVIDER_MODELS[id] || fetchedModels[0].id;
        const matchingDefault = fetchedModels.find((m) => m.id === defaultChoice) || fetchedModels[0];
        setModelId(matchingDefault.id);
        setStoredModel(matchingDefault.id, id);
      }

      setStatus(`Załadowano ${fetchedModels.length} modeli dla ${id}.`);
    } catch {
      if (requestId === modelRequestId.current) {
        setModels([]);
        setModelId("");
        setStatus("Nie udało się pobrać listy modeli.");
      }
    } finally {
      if (requestId === modelRequestId.current) setBusy(false);
    }
  };

  useEffect(() => {
    refreshProviders();
  }, []);

  useEffect(() => {
    const saved = getStoredModel(providerId);
    setModels([]);
    setModelId(saved);
    refreshModels(providerId);
  }, [providerId]);

  const selectProvider = (id: LlmProviderChoice) => {
    setProviderId(id);
    setStoredLlmProvider(id);
    const saved = getStoredModel(id);
    setModelId(saved);
    setQuery("");
    onChange(id);
  };

  const handleSelectModel = (id: string) => {
    setModelId(id);
    setStoredModel(id, providerId);
    onChange(providerId);
  };

  const testConnection = async () => {
    setTesting(true);
    setStatus("Testowanie połączenia...");
    try {
      const response = await fetch(`/api/llm/connections/${providerId}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await response.json();
      if (response.ok && data.success) {
        setStatus(`Połączenie prawidłowe! Odnaleziono ${data.modelCount} modeli.`);
      } else {
        setStatus(`Błąd połączenia: ${data.error?.message || "Nie można nawiązać połączenia"}`);
      }
    } catch {
      setStatus("Nie udało się przetestować połączenia.");
    } finally {
      setTesting(false);
    }
  };

  const saveKey = async (secret = key) => {
    setBusy(true);
    setStatus("Zapisywanie klucza...");
    try {
      const response = await fetch(`/api/llm/connections/${providerId}/key`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: secret }),
      });
      if (!response.ok) throw new Error("Nie udało się zapisać klucza.");
      setKey("");
      if (providerId === "gemini" && secret === legacyGeminiKey) {
        localStorage.removeItem("kryptotrends_gemini_api_key");
        setLegacyGeminiKey("");
      }
      await refreshProviders();
      await refreshModels(providerId);
      setStatus("Klucz zapisany w bezpiecznym magazynie systemowym.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Błąd zapisu klucza.");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      const response = await fetch(`/api/llm/connections/${providerId}/disconnect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error("Nie udało się odłączyć konta.");
      setModels([]);
      setModelId("");
      setStoredModel("", providerId);
      await refreshProviders();
      setStatus("Połączenie i klucz usunięte.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Błąd odłączania.");
    } finally {
      setBusy(false);
    }
  };

  const connectOpenRouter = async () => {
    const tab = window.open("", "_blank");
    setBusy(true);
    try {
      const response = await fetch("/api/llm/connections/openrouter/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await response.json();
      if (!response.ok || !data.url) throw new Error("Nie udało się rozpocząć logowania.");
      if (tab) tab.location.href = data.url;
      else window.location.href = data.url;
      setStatus("Autoryzacja w toku. Po zalogowaniu wróć do aplikacji.");
    } catch (error) {
      tab?.close();
      setStatus(error instanceof Error ? error.message : "Błąd autoryzacji OpenRouter.");
    } finally {
      setBusy(false);
    }
  };

  const selected = providers.find((p) => p.id === providerId);

  const localProviders = providers.filter((p) => p.billing === "local");
  const cloudSubscriptionProviders = providers.filter((p) => p.billing === "subscription");
  const cloudApiProviders = providers.filter((p) => p.billing === "api");

  const filteredModels = models.filter((m) =>
    m.label.toLowerCase().includes(query.toLowerCase()) || m.id.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 text-left">
      <div className="bg-[#111827] border border-slate-800 rounded-2xl p-6 w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-2xl custom-scrollbar">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white tracking-wide">Wybór Modelu & Ustawienia AI</h3>
              <p className="text-xs text-slate-400">Konfiguracja silnika LLM (Lokalny Ollama / Chmura API)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Category Tabs / Provider Selector */}
        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-cyan-400" /> Wybierz Dostawcę AI
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1.5">
              {/* Local */}
              {localProviders.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectProvider(p.id)}
                  className={`p-3 rounded-xl border text-left flex items-start justify-between transition ${
                    providerId === p.id
                      ? "bg-cyan-950/40 border-cyan-500/60 text-white shadow-lg shadow-cyan-950/50"
                      : "bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-900"
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{p.label}</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-cyan-900/60 text-cyan-300 border border-cyan-700/50">
                        Lokalny
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">Darmowy, 100% prywatny (Ollama/LM Studio)</p>
                  </div>
                  {providerId === p.id && <CheckCircle className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />}
                </button>
              ))}

              {/* Cloud Subscriptions */}
              {cloudSubscriptionProviders.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectProvider(p.id)}
                  className={`p-3 rounded-xl border text-left flex items-start justify-between transition ${
                    providerId === p.id
                      ? "bg-purple-950/40 border-purple-500/60 text-white shadow-lg shadow-purple-950/50"
                      : "bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-900"
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{p.label}</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-purple-900/60 text-purple-300 border border-purple-700/50">
                        Subskrypcja
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">Używa lokalnego logowania CLI / Codex</p>
                  </div>
                  {providerId === p.id && <CheckCircle className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />}
                </button>
              ))}
            </div>

            {/* Cloud APIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
              {cloudApiProviders.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectProvider(p.id)}
                  className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${
                    providerId === p.id
                      ? "bg-indigo-950/40 border-indigo-500/60 text-white shadow-lg shadow-indigo-950/50"
                      : "bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-900"
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="font-semibold text-xs truncate">{p.label}</span>
                    {p.connected ? (
                      <span className="w-2 h-2 rounded-full bg-emerald-400" title="Połączono" />
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-slate-600" title="Brak połączenia" />
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400 mt-1">Klucz API</span>
                </button>
              ))}
            </div>
          </div>

          {/* Provider Specific Details & Auth */}
          {selected && (
            <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-cyan-400" />
                  <span className="text-sm font-semibold text-white">{selected.label}</span>
                  <span className="text-xs text-slate-400">({billingLabel[selected.billing]})</span>
                </div>

                <button
                  type="button"
                  onClick={testConnection}
                  disabled={testing}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-400 text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testing ? "animate-spin" : ""}`} />
                  Testuj Połączenie
                </button>
              </div>

              {providerId === "local" && (
                <div className="text-xs text-slate-300 bg-slate-950/60 p-3 rounded-lg border border-slate-800 space-y-1">
                  <p className="font-medium text-cyan-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" /> Działa w trybie lokalnym
                  </p>
                  <p className="text-slate-400">
                    Weryfikowane punkty końcowe: <code>http://127.0.0.1:11434</code> (Ollama) oraz <code>/v1/models</code> (LM Studio).
                  </p>
                </div>
              )}

              {legacyGeminiKey && providerId === "gemini" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => saveKey(legacyGeminiKey)}
                  className="w-full px-3 py-2 rounded-lg bg-amber-600/80 hover:bg-amber-600 text-white text-xs font-medium transition flex items-center justify-center gap-2"
                >
                  <Key className="w-4 h-4" /> Przenieś zapisany klucz Gemini do bezpiecznego magazynu Windows
                </button>
              )}

              {providerId === "copilot" && (
                <p className="text-xs text-slate-300">
                  Wymagana aktywna sesja GitHub Copilot CLI. Jeśli lista modeli jest pusta, uruchom <code>copilot auth login</code> w terminalu.
                </p>
              )}

              {providerId === "codex" && (
                <p className="text-xs text-slate-300">
                  Korzysta z sesji ChatGPT (Codex). Aby zalogować się jednorazowo w systemie, wpisz <code>codex login</code> w terminalu.
                </p>
              )}

              {providerId === "openrouter" && credentialMode !== "environment" && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={connectOpenRouter}
                    className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Połącz konto OpenRouter (OAuth)
                  </button>
                  <span className="text-xs text-slate-400">lub wprowadź klucz API poniżej</span>
                </div>
              )}

              {selected.billing === "api" && credentialMode === "environment" && (
                <p className="pt-2 text-xs text-slate-300">
                  {selected.connected
                    ? "Klucz API jest skonfigurowany po stronie serwera."
                    : "Brak klucza API. Dodaj OPENROUTER_API_KEY do pliku .env na VPS i uruchom ponownie kontener."}
                  {providerId !== "openrouter" && " Dla tego dostawcy ustaw odpowiednią zmienną środowiskową."}
                </p>
              )}

              {selected.billing === "api" && credentialMode !== "environment" && (
                <div className="pt-2">
                  <label className="text-xs text-slate-400 block mb-1.5 font-medium">Klucz API ({selected.label})</label>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      autoComplete="off"
                      value={key}
                      onChange={(e) => setKey(e.target.value)}
                      placeholder={selected.connected ? "•••••••••••••••••••• (Klucz zapisany)" : "Wklej swój klucz API"}
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      disabled={busy || key.trim().length < 8}
                      onClick={() => saveKey()}
                      className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-bold transition"
                    >
                      Zapisz
                    </button>
                  </div>
                  {selected.connected && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={disconnect}
                      className="mt-2 text-xs text-rose-400 hover:text-rose-300 font-medium transition"
                    >
                      Usuń zapisany klucz z systemu
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Model Selector */}
          <div className="pt-2">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-amber-400" /> Wybór Aktywnego Modelu ({models.length})
              </label>
              <button
                type="button"
                onClick={() => refreshModels(providerId)}
                className="text-xs text-cyan-400 hover:text-cyan-300 font-medium flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Odśwież listę
              </button>
            </div>

            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj modelu (np. qwen2.5, gemini-2.5, gpt-4o)..."
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 mb-2"
            />

            {filteredModels.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 text-center text-slate-400 text-xs">
                Brak dostępnych modeli dla tego dostawcy lub lista ładuje się...
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-1 pr-1 custom-scrollbar">
                {filteredModels.map((m) => {
                  const isSelected = m.id === modelId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSelectModel(m.id)}
                      className={`w-full p-2.5 rounded-lg text-left text-xs flex items-center justify-between transition ${
                        isSelected
                          ? "bg-cyan-950/60 border border-cyan-500/80 text-cyan-200 font-semibold shadow-sm"
                          : "bg-slate-900/40 border border-slate-800/80 text-slate-300 hover:bg-slate-800/60 hover:text-white"
                      }`}
                    >
                      <span className="truncate pr-2">{m.label}</span>
                      {isSelected ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-900/80 text-cyan-300 shrink-0">
                          Aktywny
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 shrink-0">Wybierz</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Status Bar */}
          {status && (
            <div className="mt-3 p-3 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="flex-1">{status}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
