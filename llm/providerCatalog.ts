import { GoogleGenAI } from "@google/genai";
import { credentialStore, type CredentialStore } from "./credentials";
import { copilotAdapter } from "./copilotProvider";
import { listCodexModels } from "./codexProvider";
import { LlmError, type ProviderId } from "./providerSelection";
import { listRemoteModels } from "./remoteProviders";

const ENV_KEYS: Partial<Record<ProviderId, string>> = {
  gemini: "GEMINI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
};

export async function getProviderSecret(providerId: ProviderId, store: CredentialStore = credentialStore): Promise<string | null> {
  if (providerId === "local" || providerId === "copilot" || providerId === "codex") return null;
  const envName = ENV_KEYS[providerId];
  const fromEnvironment = envName ? process.env[envName]?.trim() : "";
  if (fromEnvironment) return fromEnvironment;
  if (process.env.KRYPTOTRENDS_CREDENTIALS_MODE === "environment") return null;
  return await store.get(providerId);
}

export async function listAvailableModels(
  providerId: ProviderId,
  options: { fetchImpl?: typeof fetch; store?: CredentialStore } = {}
): Promise<string[]> {
  const fetchImpl = options.fetchImpl || fetch;

  if (providerId === "local") {
    const host = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/$/, "");
    const localBaseUrl = (process.env.LOCAL_LLM_BASE_URL || "http://127.0.0.1:11434/v1").replace(/\/$/, "");
    const foundModels = new Set<string>();

    // 1. Check Ollama native /api/tags
    try {
      const response = await fetchImpl(`${host}/api/tags`, { signal: AbortSignal.timeout(5000) });
      if (response.ok) {
        const data = (await response.json()) as { models?: Array<{ name?: string }> };
        (data.models || []).forEach((model) => {
          if (model.name) foundModels.add(model.name);
        });
      }
    } catch {
      /* Proceed to try OpenAI-compatible endpoint */
    }

    // 2. Check OpenAI-compatible /models (LM Studio, LocalAI, vLLM, Ollama /v1)
    try {
      const response = await fetchImpl(`${localBaseUrl}/models`, { signal: AbortSignal.timeout(5000) });
      if (response.ok) {
        const data = (await response.json()) as { data?: Array<{ id?: string }> };
        (data.data || []).forEach((model) => {
          if (model.id) foundModels.add(model.id);
        });
      }
    } catch {
      /* Proceed */
    }

    const envDefaultModel = process.env.LOCAL_LLM_MODEL || "qwen2.5:14b";
    if (foundModels.size === 0) {
      foundModels.add(envDefaultModel);
    }
    return [...foundModels].sort();
  }

  if (providerId === "copilot") {
    try {
      const models = await copilotAdapter.listModels();
      if (models.length > 0) return models;
    } catch {
      /* fallback to defaults if list failed */
    }
    return ["gpt-4o", "gpt-4o-mini", "claude-3.5-sonnet", "o3-mini"];
  }

  if (providerId === "codex") {
    try {
      const models = await listCodexModels();
      if (models.length > 0) return models;
    } catch {
      /* fallback */
    }
    return ["gpt-4o", "o3-mini"];
  }

  const secret = await getProviderSecret(providerId, options.store);
  if (!secret) throw new LlmError("AUTH_REQUIRED");

  if (providerId === "gemini") {
    const defaultGeminiModels = [
      "gemini-2.5-flash",
      "gemini-2.5-pro",
      "gemini-2.0-flash",
      "gemini-1.5-flash",
      "gemini-1.5-pro",
    ];
    const models: string[] = [];
    try {
      for await (const model of await new GoogleGenAI({ apiKey: secret }).models.list()) {
        if (model.name) models.push(model.name.replace(/^models\//, ""));
      }
    } catch (err) {
      console.warn("[Gemini Catalog] Could not list models dynamically:", err);
    }
    return [...new Set([...models, ...defaultGeminiModels])].sort();
  }

  try {
    const remoteModels = await listRemoteModels(providerId, secret, fetchImpl);
    if (remoteModels.length > 0) return remoteModels;
  } catch (err) {
    if (err instanceof LlmError && err.code === "AUTH_REQUIRED") throw err;
  }

  if (providerId === "openai") return ["gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "o3-mini", "o1-mini"];
  if (providerId === "anthropic") return ["claude-3-5-sonnet-20241022", "claude-3-5-haiku-20241022", "claude-3-opus-20240229"];
  if (providerId === "openrouter") return ["google/gemini-2.5-flash", "anthropic/claude-3.5-sonnet", "openai/gpt-4o-mini", "deepseek/deepseek-r1"];

  return [];
}

export const PROVIDER_DETAILS: Record<ProviderId, { label: string; billing: "local" | "subscription" | "api"; authMode: string }> = {
  local: { label: "Ollama / LM Studio (Lokalny)", billing: "local", authMode: "local" },
  copilot: { label: "GitHub Copilot", billing: "subscription", authMode: "copilot-cli" },
  codex: { label: "ChatGPT (Codex)", billing: "subscription", authMode: "codex-session" },
  openrouter: { label: "OpenRouter", billing: "api", authMode: "oauth-or-key" },
  gemini: { label: "Gemini API", billing: "api", authMode: "api-key" },
  anthropic: { label: "Anthropic API", billing: "api", authMode: "api-key" },
  openai: { label: "OpenAI API", billing: "api", authMode: "api-key" },
};
