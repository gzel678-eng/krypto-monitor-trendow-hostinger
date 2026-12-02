import { useEffect, useMemo, useRef, useState } from "react";
import { createChart, createSeriesMarkers, LineSeries, LineType, type SeriesMarker, type UTCTimestamp } from "lightweight-charts";
import type { AssetType, PortfolioHistoryPoint, Transaction } from "../types";
import { alignBenchmark, analyzeInvestment, benchmarks, buildTradeLedger, hasMissingCryptoDay, utcDay } from "../utils/portfolioAnalytics";
import { getAssetCurrencyFormat } from "../utils/assetFormat";
import { getPortfolioChartCost } from "../utils/portfolioChart";

type Mode = "value" | "profit" | "return" | "benchmark";
type Quote = { day: string; price: number };
const toTime = (date: string) => Math.floor(Date.parse(date) / 1000) as UTCTimestamp;
const dayTime = (day: string) => toTime(`${day}T00:00:00Z`);
const number = (value: number) => value.toLocaleString("pl-PL", { maximumFractionDigits: 2 });
const modes = [["value", "Wartość"], ["profit", "Wynik"], ["return", "Stopa zwrotu"], ["benchmark", "Benchmark"]] as const;
const colors = { live: "#22d3ee", reconstructed: "#a78bfa", unknown: "#94a3b8" };

interface Props {
  points: PortfolioHistoryPoint[];
  assetType: AssetType;
  transactions: Transaction[];
  currency: "PLN" | "USD";
  usdPlnRate: number;
  backfillRunning: boolean;
  backfillErrors: string[];
}

export function RealPortfolioAnalytics({ points, assetType, transactions, currency, usdPlnRate, backfillRunning, backfillErrors }: Props) {
  const [symbol, setSymbol] = useState("");
  const [mode, setMode] = useState<Mode>("value");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [hover, setHover] = useState<{ day: string; value: number; comparison?: number } | null>(null);
  const [benchmark, setBenchmark] = useState<{ prices: Quote[]; error: boolean } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const marketTrades = useMemo(() => transactions.filter(tx => !tx.isDemo && (tx.assetType || "crypto") === assetType), [transactions, assetType]);
  const marketPoints = useMemo(() => points.filter(p => p.assetType === assetType), [points, assetType]);
  const symbols = useMemo(() => [...new Set([...marketTrades.map(tx => tx.symbol.toUpperCase()), ...marketPoints.map(p => p.symbol)].filter(s => !s.startsWith("__")))].sort(), [marketTrades, marketPoints]);
  const trades = useMemo(() => buildTradeLedger(marketTrades.filter(tx => !symbol || tx.symbol.toUpperCase() === symbol)), [marketTrades, symbol]);
  const firstTrade = trades.find(tx => !symbol || tx.type === "BUY");
  const validRate = usdPlnRate > 0 && Number.isFinite(usdPlnRate);
  const unit = assetType === "eu" ? getAssetCurrencyFormat(symbol || symbols[0] || "", "eu").code : validRate ? currency : assetType === "crypto" ? "USD" : "PLN";
  const mixed = assetType === "eu" && !symbol && symbols.some(s => getAssetCurrencyFormat(s, "eu").code !== unit);
  const rate = validRate ? usdPlnRate : 1;
  const factor = assetType === "crypto" && currency === "PLN" ? rate : assetType === "gpw" && currency === "USD" ? 1 / rate : 1;

  const { analysis, gaps } = useMemo(() => {
    const snapshots = new Map<string, { value: number; count: number; expected: number; source: keyof typeof colors }>();
    if (!mixed) for (const point of marketPoints) {
      if (symbol && point.symbol !== symbol) continue;
      if (firstTrade && Date.parse(point.timestamp) < Date.parse(firstTrade.date)) continue;
      const source = point.source ?? "unknown";
      const entry = snapshots.get(point.timestamp) ?? { value: 0, count: 0, expected: point.portfolioSize, source };
      entry.value += point.amount * point.price * factor;
      entry.count++;
      if (entry.source !== source) entry.source = "unknown";
      snapshots.set(point.timestamp, entry);
    }
    const daily = new Map<string, { timestamp: string; value: number; source: keyof typeof colors }>();
    const incomplete = new Set<string>();
    for (const [timestamp, snapshot] of [...snapshots].sort(([a], [b]) => a.localeCompare(b))) {
      const day = utcDay(timestamp);
      if (!symbol && snapshot.count !== snapshot.expected) incomplete.add(day);
      else daily.set(day, { timestamp, value: snapshot.value, source: snapshot.source });
    }
    const dailyValues = [...daily.values()];
    const gaps = new Set([...incomplete].filter(day => !daily.has(day)));
    if (assetType === "crypto") for (let i = 1; i < dailyValues.length; i++) {
      if (!hasMissingCryptoDay(dailyValues[i - 1].timestamp, dailyValues[i].timestamp)) continue;
      let date = Date.parse(utcDay(dailyValues[i - 1].timestamp)) + 86_400_000;
      const end = Date.parse(utcDay(dailyValues[i].timestamp));
      for (; date < end; date += 86_400_000) gaps.add(utcDay(new Date(date).toISOString()));
    }
    return { analysis: analyzeInvestment(dailyValues, trades, factor), gaps };
  }, [marketPoints, symbol, trades, factor, assetType, mixed, firstTrade]);

  const firstDay = analysis[0] ? utcDay(analysis[0].timestamp) : "";
  const lastDay = analysis.at(-1) ? utcDay(analysis.at(-1)!.timestamp) : "";
  const from = range ? Math.min(dayTime(lastDay), Math.max(dayTime(firstDay), dayTime(range.from))) : dayTime(firstDay);
  const to = range ? Math.max(from, Math.min(dayTime(lastDay), dayTime(range.to))) : dayTime(lastDay);
  const visible = useMemo(() => analysis.filter(p => { const time = dayTime(utcDay(p.timestamp)); return time >= from && time <= to; }), [analysis, from, to]);
  const visibleGaps = useMemo(() => [...gaps].map(dayTime).filter(time => time >= from && time <= to), [gaps, from, to]);
  const tradeDays = useMemo(() => {
    const groups = new Map<string, typeof trades>();
    for (const trade of trades) {
      const day = utcDay(trade.date);
      groups.set(day, [...(groups.get(day) ?? []), trade]);
    }
    return groups;
  }, [trades]);

  useEffect(() => {
    if (mode !== "benchmark" || benchmark) return;
    const controller = new AbortController();
    fetch(`/api/portfolio/benchmark/${assetType}`, { signal: controller.signal }).then(async res => {
      if (!res.ok) throw new Error("Benchmark niedostępny");
      const data = await res.json();
      setBenchmark({ prices: data.prices, error: false });
    }).catch(() => { if (!controller.signal.aborted) setBenchmark({ prices: [], error: true }); });
    return () => controller.abort();
  }, [assetType, benchmark, mode]);

  const comparison = useMemo(() => alignBenchmark(visible, benchmark?.prices ?? []), [visible, benchmark]);
  const display = useMemo(() => {
    if (mode !== "value" && !trades.length) return [];
    if (mode === "benchmark") return comparison.map(p => ({ time: dayTime(utcDay(p.timestamp)), value: p.strategy, color: colors.live }));
    const base = visible.find(p => p.growth !== null)?.growth;
    return visible.flatMap(p => {
      const value = mode === "value" ? p.value : mode === "profit" ? p.profit : base && p.growth !== null ? 100 * (p.growth / base - 1) : null;
      return value === null ? [] : [{ time: dayTime(utcDay(p.timestamp)), value, color: colors[p.source] }];
    });
  }, [comparison, visible, mode, trades.length]);
  const cost = useMemo(() => symbol && mode === "value" && trades.length ? getPortfolioChartCost(visible, trades, factor) : [], [visible, trades, factor, symbol, mode]);
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !display.length) return;
    const chart = createChart(container, { autoSize: true, height: 300, layout: { background: { color: "transparent" }, textColor: "#94a3b8" }, grid: { vertLines: { color: "#1e293b" }, horzLines: { color: "#1e293b" } }, rightPriceScale: { borderVisible: false } });
    const gaps = [...visibleGaps].sort((a, b) => a - b);
    function addSegments<T extends { time: UTCTimestamp; value: number }>(data: T[], color: string, lineType: LineType) {
      const segments: T[][] = [];
      let gap = 0;
      for (const point of data) {
        let split = !segments.length;
        while (gap < gaps.length && gaps[gap] < point.time) { gap++; split = true; }
        if (split) segments.push([]);
        segments.at(-1)!.push(point);
      }
      return segments.map(segment => {
        const line = chart.addSeries(LineSeries, { color, lineType, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, pointMarkersVisible: segment.length === 1 });
        line.setData(segment);
        return { line, segment };
      });
    }
    const primary = addSegments(display, colors.live, LineType.Simple);
    const secondary = addSegments(cost.length ? cost.map(p => ({ time: dayTime(utcDay(p.timestamp)), value: p.value })) : mode === "benchmark" ? comparison.map(p => ({ time: dayTime(utcDay(p.timestamp)), value: p.benchmark })) : [], "#fbbf24", cost.length ? LineType.WithSteps : LineType.Simple);
    for (const { line, segment } of primary) {
      const markers: SeriesMarker<UTCTimestamp>[] = segment.flatMap(({ time }) => {
        const day = new Date(time * 1000).toISOString().slice(0, 10);
        const group = tradeDays.get(day);
        if (!group) return [];
        const buy = group.every(tx => tx.type === "BUY");
        const sell = group.every(tx => tx.type === "SELL");
        return [{ id: day, time, position: "inBar", shape: buy ? "arrowUp" : sell ? "arrowDown" : "circle", color: buy ? "#34d399" : sell ? "#fb7185" : "#fbbf24", text: String(group.length) }];
      });
      if (markers.length) createSeriesMarkers(line, markers);
    }
    chart.subscribeClick(param => {
      const day = typeof param.hoveredObjectId === "string" && tradeDays.has(param.hoveredObjectId) ? param.hoveredObjectId : typeof param.time === "number" ? utcDay(new Date(param.time * 1000).toISOString()) : null;
      if (day && tradeDays.has(day)) setSelectedDay(day);
    });
    chart.subscribeCrosshairMove(param => {
      const point = primary.map(({ line }) => param.seriesData.get(line)).find(p => p && "value" in p);
      const other = secondary.map(({ line }) => param.seriesData.get(line)).find(p => p && "value" in p);
      setHover(typeof param.time === "number" && point && "value" in point ? { day: utcDay(new Date(param.time * 1000).toISOString()), value: point.value, comparison: other && "value" in other ? other.value : undefined } : null);
    });
    chart.timeScale().fitContent();
    return () => { chart.remove(); setHover(null); };
  }, [display, mode, comparison, cost, tradeDays, visibleGaps]);

  const summary = display.reduce((acc, p) => ({ min: Math.min(acc.min, p.value), max: Math.max(acc.max, p.value) }), { min: Infinity, max: -Infinity });
  const percent = mode === "return" || mode === "benchmark";
  const format = (value: number) => `${number(value)} ${percent ? "%" : unit}`;
  const dateAt = (time: number) => utcDay(new Date(time * 1000).toISOString());
  const overview = useMemo(() => {
    if (!analysis.length) return "";
    const { min, max } = analysis.reduce((acc, p) => ({ min: Math.min(acc.min, p.value), max: Math.max(acc.max, p.value) }), { min: Infinity, max: -Infinity });
    const stride = Math.max(1, Math.ceil(analysis.length / 600));
    return analysis.flatMap((p, i) => i % stride === 0 || i === analysis.length - 1 ? [`${1000 * (analysis.length === 1 ? 0 : (dayTime(utcDay(p.timestamp)) - dayTime(firstDay)) / (dayTime(lastDay) - dayTime(firstDay)))},${38 - 34 * (p.value - min) / (max - min || 1)}`] : []).join(" ");
  }, [analysis, firstDay, lastDay]);
  const visibleTradeDays = [...tradeDays.keys()].filter(day => !range || !firstDay || (dayTime(day) >= from && dayTime(day) <= to));
  const chosen = selectedDay && visibleTradeDays.includes(selectedDay) ? tradeDays.get(selectedDay) : undefined;

  return <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs">
    <h3 className="font-bold text-slate-200">Analiza portfela realnego</h3>
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-slate-400">Widok <select className="ml-1 rounded bg-slate-900 p-1 text-slate-200" value={symbol} onChange={event => { setSymbol(event.target.value); setRange(null); setSelectedDay(null); }}>
        <option value="">Portfel na tym rynku</option>{symbols.map(s => <option key={s}>{s}</option>)}
      </select></label>
      {modes.map(([value, label]) => <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} className={`rounded px-2 py-1 ${mode === value ? "bg-cyan-950 text-cyan-300" : "bg-slate-900 text-slate-300"}`}>{label}</button>)}
    </div>
    <p className="text-slate-400">{firstTrade ? `${symbol ? "Pierwszy zakup" : "Pierwsza transakcja"}: ${utcDay(firstTrade.date)}` : "Brak zapisanych transakcji"}{firstDay && ` · Pierwsza dostępna wycena: ${firstDay}`}</p>
    {backfillRunning && <p className="text-cyan-300">Uzupełnianie wycen historycznych…</p>}
    {!!backfillErrors.length && <p className="text-amber-300">Brak części danych: {backfillErrors.join(", ")}</p>}
    {mixed && <p className="text-amber-300">Rynek obejmuje różne waluty. Wybierz aktywo — sumowanie bez historycznych kursów byłoby mylące.</p>}
    {!mixed && !display.length && <p className="text-slate-400">{mode === "benchmark" && !benchmark ? "Pobieranie benchmarku…" : benchmark?.error && mode === "benchmark" ? "Benchmark niedostępny." : "Brak danych w wybranym zakresie."}</p>}
    {!!display.length && <>
      <div ref={containerRef} className="h-[300px] w-full" role="img" aria-label="Wykres portfela realnego" />
      <p className="text-slate-300">{hover ? `${hover.day} · ${format(hover.value)}${hover.comparison === undefined ? "" : ` · ${mode === "benchmark" ? benchmarks[assetType] : "Koszt"}: ${format(hover.comparison)}`}` : `Min. ${format(summary.min)} · Maks. ${format(summary.max)} · Ostatnia ${format(display.at(-1)!.value)}`}</p>
      {mode === "benchmark" ? <p className="text-slate-400">Niebieski: portfel · żółty: {benchmarks[assetType]} w walucie rynku, bez dywidend i wpływu FX. Wspólny start: {utcDay(comparison[0].timestamp)}.</p> : <p className="text-slate-400"><span className="text-cyan-300">Niebieski: na żywo</span> · <span className="text-violet-300">fioletowy: rekonstrukcja</span> · szary: źródło nieznane{cost.length ? " · żółty: koszt nabycia" : ""}.</p>}
    </>}
    {firstDay && <fieldset className="space-y-2">
      <legend className="text-slate-300">Zakres wycen: {dateAt(from)} – {dateAt(to)} (UTC)</legend>
      <div className="flex flex-wrap gap-2">{[[30, "1M"], [90, "3M"], [365, "1R"], [0, "Całość"]].map(([days, label]) => <button key={label} type="button" className="rounded bg-slate-900 px-2 py-1 text-slate-200" onClick={() => setRange(days ? { from: dateAt(Math.max(dayTime(firstDay), dayTime(lastDay) - Number(days) * 86400)), to: lastDay } : null)}>{label}</button>)}</div>
      <svg viewBox="0 0 1000 40" preserveAspectRatio="none" className="block h-10 w-full bg-slate-900" aria-hidden="true">
        {firstDay !== lastDay && <rect x={1000 * (from - dayTime(firstDay)) / (dayTime(lastDay) - dayTime(firstDay))} width={1000 * (to - from) / (dayTime(lastDay) - dayTime(firstDay))} height="40" fill="#164e63" />}
        <polyline points={overview} fill="none" stroke="#22d3ee" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="grid grid-cols-2 gap-3 text-slate-400">
        <label>Początek<input className="block w-full accent-cyan-400" type="range" min={dayTime(firstDay)} max={dayTime(lastDay)} step={86400} value={from} aria-valuetext={dateAt(from)} onChange={event => setRange({ from: dateAt(Math.min(Number(event.target.value), to)), to: dateAt(to) })} /></label>
        <label>Koniec<input className="block w-full accent-cyan-400" type="range" min={dayTime(firstDay)} max={dayTime(lastDay)} step={86400} value={to} aria-valuetext={dateAt(to)} onChange={event => setRange({ from: dateAt(from), to: dateAt(Math.max(Number(event.target.value), from)) })} /></label>
      </div>
    </fieldset>}
    {mode === "benchmark" && benchmark?.error && <button type="button" className="text-cyan-300" onClick={() => setBenchmark(null)}>Ponów pobieranie benchmarku</button>}
    {!!visibleGaps.length && <p className="text-amber-300">Przerwy w wycenach w tym zakresie: {visibleGaps.length} dni. Wyniki między dostępnymi wycenami są szacunkowe.</p>}
    {mode === "return" || mode === "benchmark" ? <p className="text-slate-400">Szacunkowa stopa zwrotu zainwestowanej części, bez gotówki: zakupy z prowizją w mianowniku, wpływy netto ze sprzedaży w liczniku. Zwroty są łączone między wycenami.</p> : mode === "profit" && <p className="text-slate-400">Wynik narastająco od pierwszej transakcji: wycena + wpływy netto ze sprzedaży − zakupy z prowizjami.</p>}
    {((assetType === "crypto" && currency === "PLN") || (assetType === "gpw" && currency === "USD")) && <p className="text-slate-400">{usdPlnRate > 0 && Number.isFinite(usdPlnRate) ? "Dane przeliczono po bieżącym kursie USD/PLN, nie po kursach historycznych." : "Brak kursu USD/PLN — wyceny pokazano w walucie rynku."}</p>}
    {!!visibleTradeDays.length && <label className="block text-slate-400">Transakcje w zakresie <select value={selectedDay && visibleTradeDays.includes(selectedDay) ? selectedDay : ""} onChange={event => setSelectedDay(event.target.value || null)} className="ml-1 rounded bg-slate-900 p-1 text-slate-200">
      <option value="">Wybierz dzień lub znacznik</option>{visibleTradeDays.map(day => <option key={day}>{day}</option>)}
    </select></label>}
    {chosen && <div className="rounded border border-slate-700 p-3" aria-live="polite">
      <div className="flex justify-between gap-2"><strong>Transakcje · {selectedDay}</strong><button type="button" onClick={() => setSelectedDay(null)} className="text-cyan-300">Zamknij</button></div>
      <ul className="mt-2 space-y-1">{chosen.map(tx => <li key={tx.id}>{new Date(tx.date).toLocaleString("pl-PL")} · {tx.type === "BUY" ? "Kupno" : "Sprzedaż"} {tx.symbol} · {tx.amount} × {tx.price} {getAssetCurrencyFormat(tx.symbol, assetType).code} · prowizja {tx.fee || 0} · stan po transakcji {tx.positionAfter.toLocaleString("pl-PL", { maximumFractionDigits: 8 })}</li>)}</ul>
    </div>}
  </section>;
}
