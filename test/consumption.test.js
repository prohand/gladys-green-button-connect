import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isDailyMeter,
  localDate,
  summarizeMeter,
  toConsumptionIntervals,
  toDailyTotals,
  toThirtyMinuteSlots,
} from '../src/consumption.js';

const T0 = Date.parse('2026-11-20T00:00:00Z') / 1000;
const NOW = Date.parse('2026-11-30T12:00:00Z');
const reading = (offset, duration, kwh, cost = null) => ({
  start: T0 + offset,
  duration,
  kwh,
  cost,
});

test('an hourly reading lands as two equal half-hours', () => {
  assert.deepEqual(toThirtyMinuteSlots([reading(0, 3600, 1.2)], { now: NOW }), [
    { starts_at: '2026-11-20T00:00:00.000Z', kwh: 0.6 },
    { starts_at: '2026-11-20T00:30:00.000Z', kwh: 0.6 },
  ]);
});

test('15-minute readings are summed per half-hour, and a half-read slot waits', () => {
  const readings = [reading(0, 900, 0.1), reading(900, 900, 0.2), reading(1800, 900, 0.3)];
  assert.deepEqual(toThirtyMinuteSlots(readings, { now: NOW }), [
    { starts_at: '2026-11-20T00:00:00.000Z', kwh: 0.3 },
  ]);
});

test('a slot that is not elapsed yet is not published', () => {
  const now = (T0 + 3600 + 600) * 1000; // 10 minutes into the second hour
  const readings = [reading(0, 3600, 1), reading(3600, 3600, 1)];
  assert.equal(toThirtyMinuteSlots(readings, { now }).length, 2);
});

test('daily totals follow the local date of the utility', () => {
  // 23:00 UTC on the 20th is 15:00 on the 20th in Pacific standard time.
  const readings = [reading(23 * 3600, 3600, 1, 0.3), reading(24 * 3600 + 7 * 3600, 3600, 2)];
  assert.deepEqual(toDailyTotals(readings, -28800), [
    { date: '2026-11-20', kwh: 3, cost: 0.3, complete: false },
  ]);
  // A daily reading starting at the local midnight (08:00 UTC) stays on its day.
  assert.equal(localDate(T0 + 8 * 3600, 86400, -28800), '2026-11-20');
  assert.equal(localDate(T0, 3600, -28800), '2026-11-19');
});

test('a daily meter publishes its complete past days by date', () => {
  const meter = {
    intervalLength: 86400,
    tzOffset: 0,
    readings: [reading(0, 86400, 12.5), reading(86400, 86400, 13)],
  };
  assert.equal(isDailyMeter(meter), true);
  assert.deepEqual(toConsumptionIntervals(meter, { now: NOW }), [
    { date: '2026-11-20', kwh: 12.5 },
    { date: '2026-11-21', kwh: 13 },
  ]);
  // Today is never published, even complete in the utility's clock.
  const today = { ...meter, readings: [reading(10 * 86400, 86400, 9)] };
  assert.deepEqual(toConsumptionIntervals(today, { now: NOW }), []);
});

test('an interval meter publishes 30-minute slots', () => {
  const meter = { intervalLength: 3600, tzOffset: 0, readings: [reading(0, 3600, 1)] };
  assert.equal(isDailyMeter(meter), false);
  assert.equal(toConsumptionIntervals(meter, { now: NOW }).length, 2);
});

test('the summary gives the last complete day and the 7 last ones', () => {
  const readings = [];
  for (let day = 0; day < 9; day += 1) {
    for (let hour = 0; hour < 24; hour += 1) {
      readings.push(reading(day * 86400 + hour * 3600, 3600, day + 1, 0.1));
    }
  }
  readings.push(reading(9 * 86400, 3600, 5)); // today, one hour only
  const summary = summarizeMeter({ tzOffset: 0, currency: 'USD', readings });
  assert.equal(summary.lastDay.date, '2026-11-28');
  assert.equal(summary.lastDay.kwh, 9 * 24);
  assert.equal(summary.lastDay.cost, 2.4);
  assert.equal(summary.lastWeekKwh, (3 + 4 + 5 + 6 + 7 + 8 + 9) * 24);
  assert.equal(summary.days.length, 9, 'the incomplete day is left out');
  assert.equal(summary.lastReadingEnd, T0 + 9 * 86400 + 3600);
  assert.equal(summary.currency, 'USD');
});

test('the summary of a meter without readings is empty', () => {
  const summary = summarizeMeter({ tzOffset: 0, readings: [] });
  assert.equal(summary.lastDay, null);
  assert.equal(summary.lastWeekKwh, null);
  assert.equal(summary.lastReadingEnd, null);
});
