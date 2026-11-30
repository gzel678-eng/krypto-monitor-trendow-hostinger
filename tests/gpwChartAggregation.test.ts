import assert from "node:assert/strict";
import { aggregateHourlyOhlcv, type YahooOhlcvSeries } from "../marketData";

function runTests() {
  // 2026-11-23 (Monday) and 2026-11-24 (Tuesday) in Europe/Warsaw
  const tsMon10 = Math.floor(new Date("2026-11-23T09:00:00Z").getTime() / 1000);
  const tsMon11 = Math.floor(new Date("2026-11-23T10:00:00Z").getTime() / 1000);
  const tsTue10 = Math.floor(new Date("2026-11-24T09:00:00Z").getTime() / 1000);
  // Next week & next month: 2026-12-01 (Tuesday)
  const tsDec01 = Math.floor(new Date("2026-12-01T09:00:00Z").getTime() / 1000);

  const hourly: YahooOhlcvSeries = {
    timestamps: [tsMon10, tsMon11, tsTue10, tsDec01],
    opens: [2200, 2210, 2250, 2300],
    highs: [2230, 2260, 2270, 2350],
    lows: [2190, 2205, 2240, 2280],
    prices: [2215, 2255, 2260, 2340],
    volumes: [100, 150, 200, 300],
  };

  // Daily aggregation: 3 distinct days
  const daily = aggregateHourlyOhlcv(hourly, "1d");
  assert.equal(daily.prices.length, 3);
  assert.equal(daily.opens[0], 2200);
  assert.equal(daily.highs[0], 2260);
  assert.equal(daily.lows[0], 2190);
  assert.equal(daily.prices[0], 2255);
  assert.equal(daily.volumes[0], 250);
  assert.equal(daily.timestamps[0], tsMon11);

  // Weekly aggregation: 2 distinct weeks (Nov 23 week and Nov 30 week)
  const weekly = aggregateHourlyOhlcv(hourly, "1wk");
  assert.equal(weekly.prices.length, 2);
  assert.equal(weekly.opens[0], 2200);
  assert.equal(weekly.highs[0], 2270);
  assert.equal(weekly.lows[0], 2190);
  assert.equal(weekly.prices[0], 2260);
  assert.equal(weekly.volumes[0], 450);

  // Monthly aggregation: 2 distinct months (2026-11 and 2026-12)
  const monthly = aggregateHourlyOhlcv(hourly, "1mo");
  assert.equal(monthly.prices.length, 2);
  assert.equal(monthly.prices[0], 2260);
  assert.equal(monthly.prices[1], 2340);

  console.log("ok - aggregateHourlyOhlcv groups OHLCV into 1d, 1wk and 1mo bars");
}

runTests();
