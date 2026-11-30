import assert from "node:assert/strict";
import { modelIdsFromCodexResponse } from "../llm/codexProvider";

assert.deepEqual(modelIdsFromCodexResponse({ data: [
  { id: "gpt-a", inputModalities: ["text"] },
  { id: "image-only", inputModalities: ["image"] },
  { id: "gpt-b", hidden: true, inputModalities: ["text", "image"] },
] }), ["gpt-a"]);
