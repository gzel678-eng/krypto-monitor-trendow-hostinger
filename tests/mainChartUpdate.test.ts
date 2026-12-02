import assert from "node:assert/strict";
import { getMainChartUpdateStart } from "../src/utils/mainChartUpdate";

const data = [1, 2, 3].map((time) => ({ time, value: time, volume: 0, isUp: true }));
const last = data[2];
assert.equal(getMainChartUpdateStart([], data), null);
assert.equal(getMainChartUpdateStart(data, [...data]), 3);
assert.equal(getMainChartUpdateStart(data, [...data.slice(0, 2), { ...last, value: 4 }]), 2);
assert.equal(getMainChartUpdateStart(data, [...data, { ...last, time: 4 }]), 3);
assert.equal(getMainChartUpdateStart(data, [...data.slice(0, 2), { ...last, volume: 4 }, { ...last, time: 4 }]), 2);
assert.equal(getMainChartUpdateStart(data, [{ ...data[0], value: 4 }, ...data.slice(1)]), null);
assert.equal(getMainChartUpdateStart(data, data.slice(1)), null);
assert.equal(getMainChartUpdateStart(data, [...data.slice(0, 2), { ...last, time: 4 }]), null);
