import { execFileSync } from "node:child_process";
import path from "node:path";

const TEST_FILES = [
  "tests/portfolioValidation.test.ts",
  "tests/portfolioHistory.test.ts",
  "tests/portfolioHistoryReconstruction.test.ts",
  "tests/dcaSimulation.test.ts",
  "tests/verifiedPrices.test.ts",
  "tests/demoBalance.test.ts",
  "tests/portfolioValuation.test.ts",
  "tests/llmRouting.test.ts",
  "tests/llmCredentials.test.ts",
  "tests/llmAdapters.test.ts",
  "tests/copilotAdapter.test.ts",
  "tests/providerCatalog.test.ts",
  "tests/openrouterAuth.test.ts",
  "tests/aiSettings.test.ts",
  "tests/llmSources.test.ts",
  "tests/codexProvider.test.ts",
  "tests/gpwChartAggregation.test.ts",
  "tests/mainChartUpdate.test.ts",
  "tests/portfolioChart.test.ts",
  "tests/portfolioAnalytics.test.ts",
  "tests/euAndChartHelpers.test.ts",
];

const startedAt = Date.now();

for (const file of TEST_FILES) {
  const fullPath = path.resolve(process.cwd(), file);
  execFileSync(process.execPath, ["--import", "tsx", fullPath], {
    stdio: "inherit",
  });
}

const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);
console.log(`\nAll ${TEST_FILES.length} test suites passed in ${elapsedSec}s.`);
