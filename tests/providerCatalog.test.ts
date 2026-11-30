import assert from "node:assert/strict";
import { listAvailableModels } from "../llm/providerCatalog";

const fakeFetch: typeof fetch = async () => new Response(JSON.stringify({ models: [
  { name: "qwen2.5:14b" }, { name: "llama3.1:8b" },
] }), { status: 200 });
assert.deepEqual(await listAvailableModels("local", { fetchImpl: fakeFetch }), ["llama3.1:8b", "qwen2.5:14b"]);
