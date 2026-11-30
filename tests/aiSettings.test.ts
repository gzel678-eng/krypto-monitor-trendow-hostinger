import assert from "node:assert/strict";
import { buildAiRequestHeaders, setStoredLlmProvider, setStoredModel } from "../src/utils/aiHeaders";

const values = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
};
setStoredLlmProvider("openrouter");
setStoredModel("openai/gpt-test");
values.set("kryptotrends_gemini_api_key", "sentinel-secret");
const headers = new Headers(buildAiRequestHeaders());
assert.equal(headers.get("x-llm-provider-id"), "openrouter");
assert.equal(headers.get("x-llm-model-id"), "openai/gpt-test");
assert.equal(headers.get("x-gemini-api-key"), null);
