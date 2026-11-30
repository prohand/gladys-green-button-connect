// -----------------------------------------------------------------------------
// From Green Button readings to what Gladys stores.
//
// The utilities read the meters every 5, 15 or 60 minutes, or once a day, and
// publish the readings hours or days later. Gladys takes such late readings
// through `publishEnergyConsumption`, on 30-minute slots (or local days for a
// daily feature): this module reshapes the readings, without any I/O.
// -----------------------------------------------------------------------------

export const SLOT_SECONDS = 30 * 60;
export const DAY_SECONDS = 24 * 60 * 60;

// Finer than an hour: published on 30-minute slots. Daily readings are
// published on local days (splitting a day in 48 equal halves would invent a
// load curve).
const MAX_SLOT_READING_SECONDS = 60 * 60;

// A day of readings is complete with at least 23 hours of them (a DST day
// can be one hour short in the utility's clock).
const COMPLETE_DAY_SECONDS = 23 * 60 * 60;

const round = (value, digits = 6) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** Whether a meter is published on a daily consumption feature. */
export function isDailyMeter(meter) {
  return (meter.intervalLength ?? 0) >= DAY_SECONDS;
}

/**
 * Spread the readings over the 30-minute slots of UTC (they are also the
 * slots of every time zone a Green Button utility serves) and keep the slots
 * fully covered and elapsed: a slot half read is published once complete.
 * An hourly reading lands as two equal halves, two 15-minute ones as a sum.
 *
 * @param {{ start: number, duration: number, kwh: number }[]} readings
 * @param {{ now?: number }} [options] `now` in milliseconds
 * @returns {{ starts_at: string, kwh: number }[]}
 */
export function toThirtyMinuteSlots(readings, { now = Date.now() } = {}) {
  const slots = new Map(); // slot start (s) → { kwh, covered }
  for (const reading of readings) {
    if (reading.duration > MAX_SLOT_READING_SECONDS) continue;
    const end = reading.start + reading.duration;
    for (
      let slot = Math.floor(reading.start / SLOT_SECONDS) * SLOT_SECONDS;
      slot < end;
      slot += SLOT_SECONDS
    ) {
      const overlap = Math.min(end, slot + SLOT_SECONDS) - Math.max(reading.start, slot);
      if (overlap <= 0) continue;
      const entry = slots.get(slot) ?? { kwh: 0, covered: 0 };
      entry.kwh += (reading.kwh * overlap) / reading.duration;
      entry.covered += overlap;
      slots.set(slot, entry);
    }
  }
  const nowSeconds = Math.floor(now / 1000);
  return [...slots.entries()]
    .filter(([slot, { covered }]) => covered >= SLOT_SECONDS && slot + SLOT_SECONDS <= nowSeconds)
    .sort(([a], [b]) => a - b)
    .map(([slot, { kwh }]) => ({
      starts_at: new Date(slot * 1000).toISOString(),
      kwh: round(kwh),
    }));
}

/**
 * Local date (`YYYY-MM-DD`) of a reading in the utility's standard time: the
 * date of its middle, so a reading of a whole day is never split.
 */
export function localDate(start, duration, tzOffset) {
  return new Date((start + duration / 2 + tzOffset) * 1000).toISOString().slice(0, 10);
}

/**
 * Daily totals of the readings, by local date, oldest first.
 * @returns {{ date: string, kwh: number, cost: number | null, complete: boolean }[]}
 */
export function toDailyTotals(readings, tzOffset = 0) {
  const days = new Map();
  for (const reading of readings) {
    const date = localDate(reading.start, reading.duration, tzOffset);
    const day = days.get(date) ?? { kwh: 0, cost: null, covered: 0 };
    day.kwh += reading.kwh;
    if (reading.cost !== null && reading.cost !== undefined) {
      day.cost = (day.cost ?? 0) + reading.cost;
    }
    day.covered += reading.duration;
    days.set(date, day);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, day]) => ({
      date,
      kwh: round(day.kwh, 3),
      cost: day.cost === null ? null : round(day.cost, 2),
      complete: day.covered >= COMPLETE_DAY_SECONDS,
    }));
}

/**
 * The intervals to publish for a meter: 30-minute slots, or the complete
 * days of a daily meter.
 */
export function toConsumptionIntervals(meter, { now = Date.now() } = {}) {
  if (isDailyMeter(meter)) {
    const today = localDate(Math.floor(now / 1000), 0, meter.tzOffset);
    return toDailyTotals(meter.readings, meter.tzOffset)
      .filter((day) => day.complete && day.date < today)
      .map((day) => ({ date: day.date, kwh: day.kwh }));
  }
  return toThirtyMinuteSlots(meter.readings, { now });
}

/**
 * What the widget, the scene action and the triggers show of a meter: the
 * last complete day, the 7 last complete days and the end of the last reading.
 */
export function summarizeMeter(meter) {
  const days = toDailyTotals(meter.readings, meter.tzOffset).filter((day) => day.complete);
  const lastDay = days.at(-1) ?? null;
  const lastWeek = days.slice(-7);
  const lastReading = meter.readings.at(-1);
  return {
    lastDay,
    lastWeekKwh: lastWeek.length
      ? round(
          lastWeek.reduce((sum, d) => sum + d.kwh, 0),
          3,
        )
      : null,
    lastWeekDays: lastWeek.length,
    lastReadingEnd: lastReading ? lastReading.start + lastReading.duration : null,
    days: days.slice(-14),
    currency: meter.currency ?? null,
  };
}
