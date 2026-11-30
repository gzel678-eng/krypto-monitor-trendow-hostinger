import assert from "node:assert/strict";
import { createCopilotAdapter } from "../llm/copilotProvider";

let stopped = false;
let deleted = false;
const adapter = createCopilotAdapter(() => ({
  start: async () => {},
  stop: async () => { stopped = true; },
  listModels: async () => [{ id: "gpt-test", name: "GPT Test" }],
  createSession: async () => ({
    sessionId: "test-session",
    sendAndWait: async () => ({ data: { content: "ok" } }),
  }),
  deleteSession: async () => { deleted = true; },
}));
assert.deepEqual(await adapter.listModels(), ["gpt-test"]);
assert.equal((await adapter.generate("gpt-test", "hello")).text, "ok");
assert.equal(deleted, true);
assert.equal(stopped, true);
