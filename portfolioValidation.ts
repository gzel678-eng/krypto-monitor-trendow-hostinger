export type AssetType = "crypto" | "gpw" | "eu";
export type TransactionType = "BUY" | "SELL";
export type TransactionEmotion = "CALM" | "FOMO" | "GREED" | "FEAR" | "PANIC";
export type AlertCondition = "ABOVE" | "BELOW";
export type AlertType = "PRICE" | "RSI" | "EMA";

export interface NormalizedTransactionInput {
  symbol: string;
  type: TransactionType;
  amount: number;
  price: number;
  fee: number;
  assetType: AssetType;
  isDemo: boolean;
  notes?: string;
  emotion?: TransactionEmotion;
}

export interface NormalizedAlertInput {
  symbol: string;
  targetPrice: number;
  condition: AlertCondition;
  assetType: AssetType;
  alertType: AlertType;
  interval?: string;
  indicatorPeriod?: number;
}

export type ValidationResult<T> =
  | { success: true; value: T }
  | { success: false; error: string };

interface NormalizeOptions {
  currentHoldingAmount?: number;
}

const ASSET_TYPES = new Set<AssetType>(["crypto", "gpw", "eu"]);
const TRANSACTION_TYPES = new Set<TransactionType>(["BUY", "SELL"]);
const EMOTIONS = new Set<TransactionEmotion>(["CALM", "FOMO", "GREED", "FEAR", "PANIC"]);
const ALERT_CONDITIONS = new Set<AlertCondition>(["ABOVE", "BELOW"]);
const ALERT_TYPES = new Set<AlertType>(["PRICE", "RSI", "EMA"]);
const ALERT_INTERVALS = new Set(["1H", "4H", "24H", "7D", "30D", "6M", "1Y", "3Y", "5Y"]);

function fail(error: string): { success: false; error: string } {
  return { success: false, error };
}

function parsePositiveNumber(value: unknown, fieldName: string): ValidationResult<number> {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fail(`${fieldName} must be a positive number`);
  }
  return { success: true, value: parsed };
}

function parseNonNegativeNumber(value: unknown, fieldName: string): ValidationResult<number> {
  if (value === undefined || value === null || value === "") {
    return { success: true, value: 0 };
  }

  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fail(`${fieldName} must be a non-negative number`);
  }
  return { success: true, value: parsed };
}

export function normalizeTransactionInput(
  input: Record<string, unknown>,
  options: NormalizeOptions = {}
): ValidationResult<NormalizedTransactionInput> {
  const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  if (!symbol) {
    return fail("symbol is required");
  }

  const type = input.type;
  if ((type !== "BUY" && type !== "SELL") || !TRANSACTION_TYPES.has(type)) {
    return fail("type must be BUY or SELL");
  }

  const amount = parsePositiveNumber(input.amount, "amount");
  if (amount.success === false) return fail(amount.error);

  const price = parsePositiveNumber(input.price, "price");
  if (price.success === false) return fail(price.error);

  const fee = parseNonNegativeNumber(input.fee, "fee");
  if (fee.success === false) return fail(fee.error);

  const assetType: AssetType =
    input.assetType === "gpw" ? "gpw" : input.assetType === "eu" ? "eu" : "crypto";
  if (!ASSET_TYPES.has(assetType)) {
    return fail("assetType must be crypto, gpw or eu");
  }

  if (type === "SELL" && options.currentHoldingAmount !== undefined && amount.value > options.currentHoldingAmount) {
    return fail(`SELL amount exceeds current holding (${options.currentHoldingAmount})`);
  }

  const normalized: NormalizedTransactionInput = {
    symbol,
    type,
    amount: amount.value,
    price: price.value,
    fee: fee.value,
    assetType,
    isDemo: Boolean(input.isDemo),
  };

  if (typeof input.notes === "string" && input.notes.trim()) {
    normalized.notes = input.notes.trim();
  }

  if (typeof input.emotion === "string" && EMOTIONS.has(input.emotion as TransactionEmotion)) {
    normalized.emotion = input.emotion as TransactionEmotion;
  }

  return { success: true, value: normalized };
}

export function normalizeAlertInput(input: Record<string, unknown>): ValidationResult<NormalizedAlertInput> {
  const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  if (!symbol) {
    return fail("symbol is required");
  }

  const targetPrice = parsePositiveNumber(input.targetPrice, "targetPrice");
  if (targetPrice.success === false) return fail(targetPrice.error);

  const condition = input.condition;
  if ((condition !== "ABOVE" && condition !== "BELOW") || !ALERT_CONDITIONS.has(condition)) {
    return fail("condition must be ABOVE or BELOW");
  }

  const alertType = input.alertType === "RSI" || input.alertType === "EMA" ? input.alertType : "PRICE";
  if (!ALERT_TYPES.has(alertType)) {
    return fail("alertType must be PRICE, RSI or EMA");
  }

  const assetType: AssetType =
    input.assetType === "gpw" ? "gpw" : input.assetType === "eu" ? "eu" : "crypto";
  const normalized: NormalizedAlertInput = {
    symbol,
    targetPrice: targetPrice.value,
    condition,
    assetType,
    alertType,
  };

  if (typeof input.interval === "string" && ALERT_INTERVALS.has(input.interval)) {
    normalized.interval = input.interval;
  }

  if (input.indicatorPeriod !== undefined && input.indicatorPeriod !== null && input.indicatorPeriod !== "") {
    const indicatorPeriod = parsePositiveNumber(input.indicatorPeriod, "indicatorPeriod");
    if (indicatorPeriod.success === false) return fail(indicatorPeriod.error);
    normalized.indicatorPeriod = Math.round(indicatorPeriod.value);
  }

  return { success: true, value: normalized };
}
