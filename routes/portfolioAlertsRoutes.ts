import express from "express";
import { fetchDailyPrices } from "../portfolioHistoryBackfill";
import { benchmarks } from "../src/utils/portfolioAnalytics";
import {
  getAlerts,
  addAlert,
  toggleAlert,
  deleteAlert,
  clearTriggeredAlerts,
  getNotifications,
  addNotification,
  getTransactions,
  addTransaction,
  deleteTransaction,
  clearTransactionsForSymbol,
  getPortfolio,
  getPortfolioHistory,
  startPortfolioTracking,
  getAlertsHistory,
  clearAlertsHistory,
  savePushSubscription,
  deletePushSubscription,
} from "../alertsStore";
import { normalizeAlertInput, normalizeTransactionInput } from "../portfolioValidation";

export interface PortfolioAlertsRouterDeps {
  localMutation: express.RequestHandler;
  vapidPublicKey: string;
  recordPortfolioSnapshots: () => void;
  runPortfolioBackfill: (isDemo: boolean) => void;
  portfolioBackfillState: {
    real: { running: boolean; errors: string[] };
    demo: { running: boolean; errors: string[] };
  };
}

export function createPortfolioAlertsRouter(deps: PortfolioAlertsRouterDeps) {
  const {
    localMutation,
    vapidPublicKey,
    recordPortfolioSnapshots,
    runPortfolioBackfill,
    portfolioBackfillState,
  } = deps;
  const router = express.Router();

  // --- Web Push ---
  router.get("/api/push/public-key", (_req, res) => {
    res.json({ success: true, publicKey: vapidPublicKey });
  });

  router.post("/api/push/subscribe", localMutation, (req, res) => {
    const subscription = req.body?.subscription || req.body;
    if (!subscription?.endpoint) {
      return res.status(400).json({ success: false, error: "Subscription endpoint is required" });
    }

    try {
      const saved = savePushSubscription(subscription);
      res.json({ success: true, endpoint: saved.endpoint });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message || "Failed to save subscription" });
    }
  });

  router.delete("/api/push/subscribe", localMutation, (req, res) => {
    const endpoint = req.body?.endpoint || req.body?.subscription?.endpoint;
    if (!endpoint) {
      return res.status(400).json({ success: false, error: "Subscription endpoint is required" });
    }

    res.json({ success: deletePushSubscription(endpoint) });
  });

  // --- REST API for Alerts ---
  router.get("/api/alerts", (_req, res) => {
    res.json({ success: true, alerts: getAlerts() });
  });

  router.post("/api/alerts", localMutation, (req, res) => {
    const normalized = normalizeAlertInput(req.body || {});
    if (normalized.success === false) {
      return res.status(400).json({ success: false, error: normalized.error });
    }
    const newAlert = addAlert(normalized.value);
    res.json({ success: true, alert: newAlert });
  });

  router.get("/api/alerts/history", (_req, res) => {
    res.json({ success: true, alertsHistory: getAlertsHistory() });
  });

  router.delete("/api/alerts/history", localMutation, (_req, res) => {
    const cleared = clearAlertsHistory();
    res.json({ success: cleared });
  });

  router.put("/api/alerts/:id/toggle", localMutation, (req, res) => {
    const updated = toggleAlert(req.params.id);
    if (updated) {
      res.json({ success: true, alert: updated });
    } else {
      res.status(404).json({ success: false, error: "Alert not found" });
    }
  });

  router.delete("/api/alerts/:id", localMutation, (req, res) => {
    const deleted = deleteAlert(req.params.id);
    res.json({ success: deleted });
  });

  router.delete("/api/alerts/triggered", localMutation, (_req, res) => {
    const remaining = clearTriggeredAlerts();
    res.json({ success: true, alerts: remaining });
  });

  // --- REST API for Notifications ---
  router.get("/api/notifications", (_req, res) => {
    res.json({ success: true, notifications: getNotifications() });
  });

  router.post("/api/notifications", localMutation, (req, res) => {
    const { title, body, type } = req.body;
    if (!title || !body || !type) {
      return res.status(400).json({ success: false, error: "Missing title, body or type" });
    }
    const newLog = addNotification(title, body, type);
    res.json({ success: true, notification: newLog });
  });

  // --- REST API for Transactions ---
  router.get("/api/transactions", (_req, res) => {
    res.json({ success: true, transactions: getTransactions() });
  });

  router.post("/api/transactions", localMutation, (req, res) => {
    const assetType = req.body?.assetType === "gpw" ? "gpw" : req.body?.assetType === "eu" ? "eu" : "crypto";
    const isDemo = !!req.body?.isDemo;
    const symbol = typeof req.body?.symbol === "string" ? req.body.symbol.trim().toUpperCase() : "";
    const currentHoldingAmount = req.body?.type === "SELL"
      ? getPortfolio(isDemo).find((coin) => coin.symbol === symbol && (coin.assetType || "crypto") === assetType)?.amount ?? 0
      : undefined;

    const normalized = normalizeTransactionInput(req.body || {}, { currentHoldingAmount });
    if (normalized.success === false) {
      return res.status(400).json({ success: false, error: normalized.error });
    }

    try {
      const newTx = addTransaction(normalized.value);
      recordPortfolioSnapshots();
      res.json({ success: true, transaction: newTx });
    } catch (error: any) {
      res.status(400).json({ success: false, error: error.message || "Invalid transaction" });
    }
  });

  router.delete("/api/transactions/:id", localMutation, (req, res) => {
    const deleted = deleteTransaction(req.params.id);
    if (deleted) recordPortfolioSnapshots();
    res.json({ success: deleted });
  });

  router.delete("/api/transactions/clear/:symbol", localMutation, (req, res) => {
    const symbol = req.params.symbol;
    const isDemo = req.query.isDemo === "true";
    const assetType = (req.query.assetType as "crypto" | "gpw" | "eu") || "crypto";
    const cleared = clearTransactionsForSymbol(symbol, isDemo, assetType);
    if (cleared) recordPortfolioSnapshots();
    res.json({ success: cleared });
  });

  // --- REST API for Portfolio ---
  router.get("/api/portfolio", (req, res) => {
    const isDemo = req.query.isDemo === "true";
    res.json({ success: true, portfolio: getPortfolio(isDemo) });
  });

  router.get("/api/portfolio/benchmark/:market", async (req, res) => {
    const market = req.params.market;
    if (market !== "crypto" && market !== "gpw" && market !== "eu") {
      res.status(400).json({ success: false });
      return;
    }
    const first = getTransactions().reduce<string | null>((earliest, tx) => {
      if (tx.isDemo || (tx.assetType || "crypto") !== market) return earliest;
      return !earliest || Date.parse(tx.date) < Date.parse(earliest) ? tx.date : earliest;
    }, null);
    const through = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    if (!first || first.slice(0, 10) > through) { res.json({ success: true, prices: [] }); return; }
    try {
      const prices = await fetchDailyPrices(benchmarks[market], market, first.slice(0, 10), through);
      res.json({ success: true, prices });
    } catch {
      res.status(502).json({ success: false });
    }
  });

  router.get("/api/portfolio/history", (req, res) => {
    const isDemo = req.query.isDemo === "true";
    const state = isDemo ? portfolioBackfillState.demo : portfolioBackfillState.real;
    res.json({ success: true, ...getPortfolioHistory(isDemo), backfillRunning: state.running, backfillErrors: state.errors });
  });

  router.post("/api/portfolio/history/start", localMutation, (req, res) => {
    const isDemo = req.query.isDemo === "true";
    const state = isDemo ? portfolioBackfillState.demo : portfolioBackfillState.real;
    const startedAt = startPortfolioTracking(isDemo);
    recordPortfolioSnapshots();
    runPortfolioBackfill(isDemo);
    res.json({ success: true, startedAt, ...getPortfolioHistory(isDemo), backfillRunning: state.running, backfillErrors: state.errors });
  });

  return router;
}
