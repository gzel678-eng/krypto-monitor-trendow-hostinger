import React from "react";
import { Bell, History, Plus, Trash2 } from "lucide-react";
import { AssetType, CryptoData, PriceAlert } from "../types";
import { getAssetCurrencyFormat } from "../utils/assetFormat";

interface AlertsSidebarProps {
  visible: boolean;
  alerts: PriceAlert[];
  alertsHistory: PriceAlert[];
  activeAssetTab: AssetType;
  activeAssets: CryptoData[];
  pushPermissionStatus: string;
  onTogglePushNotifications: () => void;
  newAlertType: "PRICE" | "RSI" | "EMA";
  setNewAlertType: (t: "PRICE" | "RSI" | "EMA") => void;
  newAlertSymbol: string;
  setNewAlertSymbol: (s: string) => void;
  newAlertCondition: "ABOVE" | "BELOW";
  setNewAlertCondition: (c: "ABOVE" | "BELOW") => void;
  newAlertInterval: string;
  setNewAlertInterval: (i: string) => void;
  newAlertIndicatorPeriod: string;
  setNewAlertIndicatorPeriod: (p: string) => void;
  newAlertPrice: string;
  setNewAlertPrice: (p: string) => void;
  onCreateAlert: (e: React.FormEvent) => void;
  onToggleAlertStatus: (id: string) => void;
  onDeleteAlert: (id: string) => void;
  onClearTriggeredAlerts: () => void;
  onClearAlertsHistory: () => void;
}

export const AlertsSidebar = React.memo(function AlertsSidebar({
  visible,
  alerts,
  alertsHistory,
  activeAssetTab,
  activeAssets,
  pushPermissionStatus,
  onTogglePushNotifications,
  newAlertType,
  setNewAlertType,
  newAlertSymbol,
  setNewAlertSymbol,
  newAlertCondition,
  setNewAlertCondition,
  newAlertInterval,
  setNewAlertInterval,
  newAlertIndicatorPeriod,
  setNewAlertIndicatorPeriod,
  newAlertPrice,
  setNewAlertPrice,
  onCreateAlert,
  onToggleAlertStatus,
  onDeleteAlert,
  onClearTriggeredAlerts,
  onClearAlertsHistory,
}: AlertsSidebarProps) {
  const activeCurrencyCode =
    activeAssetTab === "crypto"
      ? "USD"
      : activeAssetTab === "gpw"
        ? "PLN"
        : newAlertSymbol.toUpperCase().endsWith(".L")
          ? "GBP"
          : "EUR";

  return (
    <div id="alert-creator-section" className={`p-4 lg:p-6 space-y-4 ${!visible ? "hidden" : ""}`}>
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
          <Bell className="w-3.5 h-3.5 text-cyan-400" />
          Alerty Cenowe ({alerts.filter((a) => a.isActive).length})
        </h3>
        <span className="text-[10px] text-slate-500 font-mono">Real-time Check</span>
      </div>

      {pushPermissionStatus === "default" && (
        <div className="p-3 bg-slate-900 border border-slate-850 rounded-xl flex flex-col justify-between gap-2">
          <p className="text-2xs text-slate-400 leading-normal">
            Połącz swój pulpit z powiadomieniami przeglądarki, aby otrzymywać powiadomienia w tle o nagłych skokach cen!
          </p>
          <button
            onClick={onTogglePushNotifications}
            className="w-full text-center py-1 bg-cyan-950 hover:bg-cyan-900 border border-cyan-800/60 text-cyan-300 font-mono text-[10px] uppercase rounded-md transition"
          >
            Aktywuj Powiadomienia Push
          </button>
        </div>
      )}

      <form onSubmit={onCreateAlert} className="space-y-2.5 bg-slate-950/60 p-3 rounded-lg border border-slate-850">
        <div>
          <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Typ Alertu</label>
          <div className="grid grid-cols-3 gap-1.5">
            {(["PRICE", "RSI", "EMA"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setNewAlertType(t)}
                className={`py-1 text-center text-3xs font-mono font-bold border rounded transition cursor-pointer ${
                  newAlertType === t
                    ? "bg-cyan-950 text-cyan-300 border-cyan-800"
                    : "bg-slate-900 text-slate-400 border-slate-855 hover:text-slate-350"
                }`}
              >
                {t === "PRICE" ? "CENA" : t}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">
              {activeAssetTab === "crypto" ? "Kryptowaluta" : "Spółka/Indeks"}
            </label>
            <select
              value={newAlertSymbol}
              onChange={(e) => setNewAlertSymbol(e.target.value)}
              className="w-full bg-slate-900 border border-slate-850 rounded px-2.5 py-1.5 focus:outline-none focus:border-cyan-500 text-xs font-mono text-white select-none"
            >
              {activeAssets.map((asset) => (
                <option key={asset.symbol} value={asset.symbol}>
                  {asset.symbol} ({asset.name})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Warunek</label>
            <select
              value={newAlertCondition}
              onChange={(e) => setNewAlertCondition(e.target.value as "ABOVE" | "BELOW")}
              className="w-full bg-slate-900 border border-slate-855 rounded px-2.5 py-1.5 focus:outline-none focus:border-cyan-500 text-xs font-mono text-white"
            >
              {newAlertType === "PRICE" && (
                <>
                  <option value="ABOVE">Cena &gt; (Przekroczy)</option>
                  <option value="BELOW">Cena &lt; (Spadnie poniżej)</option>
                </>
              )}
              {newAlertType === "RSI" && (
                <>
                  <option value="ABOVE">RSI &gt; (Wykupienie)</option>
                  <option value="BELOW">RSI &lt; (Wyprzedanie)</option>
                </>
              )}
              {newAlertType === "EMA" && (
                <>
                  <option value="ABOVE">Cena &gt; EMA (Przecięcie w górę)</option>
                  <option value="BELOW">Cena &lt; EMA (Przecięcie w dół)</option>
                </>
              )}
            </select>
          </div>
        </div>

        {newAlertType !== "PRICE" && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Interwał</label>
              <select
                value={newAlertInterval}
                onChange={(e) => setNewAlertInterval(e.target.value)}
                className="w-full bg-slate-900 border border-slate-855 rounded px-2.5 py-1.5 focus:outline-none focus:border-cyan-500 text-xs font-mono text-white"
              >
                <option value="1H">1H</option>
                <option value="24H">24H (1D)</option>
                <option value="7D">7D</option>
                <option value="30D">30D</option>
              </select>
            </div>
            <div>
              <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Okres</label>
              <input
                type="number"
                value={newAlertIndicatorPeriod}
                onChange={(e) => setNewAlertIndicatorPeriod(e.target.value)}
                placeholder={newAlertType === "RSI" ? "14" : "200"}
                required
                min="2"
                max="500"
                className="w-full bg-slate-900 border border-slate-855 focus:border-cyan-500 focus:outline-none rounded px-2.5 py-1.5 text-xs font-mono text-white"
              />
            </div>
          </div>
        )}

        <div>
          <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">
            {newAlertType === "PRICE" && `Docelowa Cena (${activeCurrencyCode})`}
            {newAlertType === "RSI" && "Wartość progowa RSI (0 - 100)"}
            {newAlertType === "EMA" && `Odniesienie do linii EMA (${activeCurrencyCode})`}
          </label>
          <div className="flex gap-2">
            <input
              type="number"
              value={newAlertPrice}
              onChange={(e) => setNewAlertPrice(e.target.value)}
              placeholder={
                newAlertType === "PRICE"
                  ? activeAssetTab === "crypto"
                    ? "np. 72000"
                    : "np. 110"
                  : newAlertType === "RSI"
                    ? "np. 30 lub 70"
                    : "Cena spot"
              }
              step="any"
              required
              className="flex-1 bg-slate-900 border border-slate-850 focus:border-cyan-500 focus:outline-none rounded px-2.5 py-1.5 text-xs font-mono text-white"
            />
            <button
              type="submit"
              className="px-3 bg-cyan-600 hover:bg-cyan-500 hover:text-white rounded text-slate-100 transition flex items-center justify-center cursor-pointer active:scale-95"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </form>

      <div className="space-y-1.5 max-h-[170px] overflow-y-auto pr-1 custom-scrollbar">
        {alerts.map((alert) => {
          const { prefix: pref, suffix: suff } = getAssetCurrencyFormat(alert.symbol, alert.assetType || "crypto");
          const type = alert.alertType || "PRICE";
          return (
            <div
              key={alert.id}
              className={`p-2.5 rounded-lg border transition ${
                alert.isActive
                  ? "bg-slate-900/50 border-slate-850/80 flex items-center justify-between"
                  : "bg-slate-950/40 border-slate-900/40 opacity-50 flex items-center justify-between"
              }`}
            >
              <div>
                <div className="text-xs font-bold font-mono">
                  {alert.symbol}{" "}
                  {type === "PRICE" && (
                    <>
                      {alert.condition === "ABOVE" ? ">" : "<"} {pref}
                      {alert.targetPrice.toLocaleString()}
                      {suff}
                    </>
                  )}
                  {type === "RSI" && (
                    <span className="text-cyan-400">
                      RSI({alert.indicatorPeriod || 14}) {alert.condition === "ABOVE" ? ">" : "<"} {alert.targetPrice} ({alert.interval || "24H"})
                    </span>
                  )}
                  {type === "EMA" && (
                    <span className="text-violet-400">
                      Cena {alert.condition === "ABOVE" ? ">" : "<"} EMA({alert.indicatorPeriod || 200}) ({alert.interval || "24H"})
                    </span>
                  )}
                </div>
                <div className="text-[9px] text-slate-500 italic mt-0.5">
                  {alert.isActive ? "Monitorowanie..." : `Wyzwalany: ${alert.triggeredAt ? new Date(alert.triggeredAt).toLocaleTimeString() : "b/d"}`}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => onToggleAlertStatus(alert.id)}
                  title={alert.isActive ? "Zatrzymaj alert" : "Wznów alert"}
                  className={`text-[9px] font-mono px-1.5 py-0.5 rounded cursor-pointer ${
                    alert.isActive ? "bg-cyan-950/40 text-cyan-400 border border-cyan-800/40" : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {alert.isActive ? "Aktywny" : "Pauza"}
                </button>
                <button
                  onClick={() => onDeleteAlert(alert.id)}
                  className="p-1 hover:bg-rose-950/30 text-slate-500 hover:text-rose-400 rounded transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}

        {alerts.length === 0 && (
          <div className="text-center py-6 text-slate-500 text-xs font-mono">
            Brak zdefiniowanych alertów cenowych.
          </div>
        )}
      </div>

      {alerts.some((a) => !a.isActive) && (
        <button
          onClick={onClearTriggeredAlerts}
          className="w-full text-center py-1.5 bg-slate-900 border border-slate-850 hover:bg-slate-850 text-slate-400 font-mono text-[10px] uppercase rounded-md transition cursor-pointer animate-pulse"
        >
          Przenieś wyzwolone do historii
        </button>
      )}

      <div className="pt-3 border-t border-slate-800/60 space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-[10px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
            <History className="w-3 h-3 text-violet-400 animate-spin-slow" />
            Historia Alertów ({alertsHistory.length})
          </h4>
          {alertsHistory.length > 0 && (
            <button
              onClick={onClearAlertsHistory}
              className="text-[9px] font-mono text-rose-400 hover:text-rose-300 hover:underline transition cursor-pointer"
            >
              Wyczyść Historię
            </button>
          )}
        </div>

        <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1 custom-scrollbar">
          {alertsHistory.map((alert) => {
            const { prefix: pref, suffix: suff } = getAssetCurrencyFormat(alert.symbol, alert.assetType || "crypto");
            const type = alert.alertType || "PRICE";

            return (
              <div
                key={alert.id}
                className="p-2 bg-slate-950/40 border border-slate-900/60 rounded text-[10px] font-mono flex flex-col gap-0.5 opacity-80 hover:opacity-100 transition"
              >
                <div className="flex justify-between items-center text-slate-300">
                  <span className="font-bold text-white">{alert.symbol}</span>
                  <span className="text-[8px] text-slate-500">
                    {alert.triggeredAt ? new Date(alert.triggeredAt).toLocaleString() : "Wyzwalany"}
                  </span>
                </div>
                <div className="text-slate-455 text-[9px]">
                  {type === "PRICE" && (
                    <>
                      Warunek: {alert.condition === "ABOVE" ? "Cena >" : "Cena <"} {pref}
                      {alert.targetPrice.toLocaleString()}
                      {suff}
                    </>
                  )}
                  {type === "RSI" && (
                    <>
                      Warunek: RSI({alert.indicatorPeriod || 14}) {alert.condition === "ABOVE" ? ">" : "<"} {alert.targetPrice} ({alert.interval || "24H"})
                    </>
                  )}
                  {type === "EMA" && (
                    <>
                      Warunek: Cena {alert.condition === "ABOVE" ? ">" : "<"} EMA({alert.indicatorPeriod || 200}) ({alert.interval || "24H"})
                    </>
                  )}
                </div>
                {alert.triggerValue !== undefined && (
                  <div className="text-[9px] text-cyan-400 font-semibold">
                    Wyzwalacz:{" "}
                    {type === "RSI" ? (
                      `RSI = ${alert.triggerValue}`
                    ) : (
                      `${pref}${alert.triggerValue.toLocaleString()}${suff}`
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {alertsHistory.length === 0 && (
            <div className="text-center py-4 text-slate-600 text-[10px] italic font-mono">
              Brak historii wyzwolonych alertów.
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
