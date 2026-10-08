import { LlmError } from "./providerSelection";

export type RemoteProviderId = "openrouter" | "anthropic" | "openai";
export type ChatMessage = { role: "user" | "assistant" | "system"; content: string };

const BASE_URL: Record<RemoteProviderId, string> = {
  openrouter: "https://openrouter.ai/api/v1",
  anthropic: "https://api.anthropic.com/v1",
  openai: "https://api.openai.com/v1",
};

function providerHeaders(provider: RemoteProviderId, apiKey: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    ...(provider === "anthropic"
      ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
      : { Authorization: `Bearer ${apiKey}` }),
  };
}

async function requestJson(
  provider: RemoteProviderId,
  apiKey: string,
  path: string,
  init: RequestInit,
  fetchImpl: typeof fetch
): Promise<any> {
  const response = await fetchImpl(`${BASE_URL[provider]}${path}`, {
    ...init,
    headers: { ...providerHeaders(provider, apiKey), ...(init.headers as Record<string, string> || {}) },
    signal: init.signal ?? AbortSignal.timeout(90000),
  });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new LlmError("AUTH_REQUIRED");
    if (response.status === 429) throw new LlmError("RATE_LIMITED");
    if (response.status === 402) throw new LlmError("QUOTA_EXCEEDED");
    throw new LlmError("PROVIDER_UNAVAILABLE", `${provider} HTTP ${response.status}`);
  }
  return response.json();
}

export async function listRemoteModels(
  provider: RemoteProviderId,
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<string[]> {
  const models: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const params = provider === "anthropic" ? `?limit=100${cursor ? `&after_id=${encodeURIComponent(cursor)}` : ""}`
      : provider === "openai" && cursor ? `?after=${encodeURIComponent(cursor)}` : "";
    const result = await requestJson(provider, apiKey, `/models${params || ""}`, { method: "GET" }, fetchImpl);
    const items = Array.isArray(result.data) ? result.data : [];
    for (const item of items) if (typeof item.id === "string") models.push(item.id);
    if (!result.has_more || items.length === 0 || provider === "openrouter") break;
    cursor = result.last_id || items[items.length - 1]?.id;
    if (!cursor) break;
  }
  return [...new Set(models)].sort();
}

export async function generateRemoteText(
  provider: RemoteProviderId,
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  fetchImpl: typeof fetch = fetch
): Promise<{ text: string; model: string; sources: { title: string; url: string }[]; usedGoogleSearch: false }> {
  const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
  const conversation = messages.filter((message) => message.role !== "system");
  let path: string;
  let body: Record<string, unknown>;
  if (provider === "anthropic") {
    path = "/messages";
    body = { model, max_tokens: 1800, system, messages: conversation };
  } else {
    path = "/chat/completions";
    body = { model, max_tokens: 1800, messages };
  }
  const result = await requestJson(provider, apiKey, path, { method: "POST", body: JSON.stringify(body) }, fetchImpl);
  const text = provider === "anthropic"
    ? result.content?.filter((part: any) => part.type === "text").map((part: any) => part.text).join("\n")
    : result.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new LlmError("INVALID_OUTPUT");
  return { text, model, sources: [], usedGoogleSearch: false };
}
