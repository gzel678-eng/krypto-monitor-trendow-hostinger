import assert from "node:assert/strict";
import { listRemoteModels, generateRemoteText } from "../llm/remoteProviders";

const calls: Array<{ url: string; init?: RequestInit }> = [];
const fakeFetch: typeof fetch = async (input, init) => {
  calls.push({ url: String(input), init });
  if (String(input).endsWith("/models")) {
    return new Response(JSON.stringify({ data: [{ id: "openai/gpt-test" }] }), { status: 200 });
  }
  return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 });
};

assert.deepEqual(await listRemoteModels("openrouter", "secret", fakeFetch), ["openai/gpt-test"]);
const result = await generateRemoteText("openrouter", "secret", "openai/gpt-test", [
  { role: "user", content: "hello" },
], fakeFetch);
assert.equal(result.text, "ok");
assert.equal(result.model, "openai/gpt-test");
assert.equal((calls[1].init?.headers as Record<string, string>).Authorization, "Bearer secret");
assert.equal(calls[1].url, "https://openrouter.ai/api/v1/chat/completions");

await assert.rejects(
  generateRemoteText("openrouter", "secret", "x", [{ role: "user", content: "x" }],
    async () => new Response("{}", { status: 401 })),
  { code: "AUTH_REQUIRED" }
);
