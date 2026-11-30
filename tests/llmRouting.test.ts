import assert from "node:assert/strict";
import { resolveLlmSelection } from "../llm/providerSelection";

const models = ["qwen2.5:14b", "llama3.1:8b"];
assert.deepEqual(resolveLlmSelection("local", "qwen2.5:14b", models), {
  providerId: "local",
  modelId: "qwen2.5:14b",
});
assert.throws(
  () => resolveLlmSelection("local", "missing", models),
  { code: "MODEL_UNAVAILABLE" }
);
assert.throws(
  () => resolveLlmSelection("wrong", "qwen2.5:14b", models),
  { code: "PROVIDER_UNAVAILABLE" }
);
