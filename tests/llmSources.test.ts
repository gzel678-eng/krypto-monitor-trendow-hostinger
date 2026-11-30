import assert from "node:assert/strict";
import { areEmbeddingsCompatible } from "../rag";

assert.equal(areEmbeddingsCompatible([1, 0], [1, 0], "local", "local"), true);
assert.equal(areEmbeddingsCompatible([1, 0], [1, 0, 0], "local", "local"), false);
assert.equal(areEmbeddingsCompatible([1, 0], [1, 0], "local", "gemini"), false);
