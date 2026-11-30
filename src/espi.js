// -----------------------------------------------------------------------------
// Green Button (NAESB REQ.21 "ESPI") feed reader.
//
// Green Button Connect My Data serves an Atom feed whose entries are linked
// resources: UsagePoint (a meter) > MeterReading > IntervalBlock >
// IntervalReading, plus the ReadingType (unit, multiplier, interval length)
// and the LocalTimeParameters (time zone of the utility). The same format is
// used by the "Download My Data" XML files, so this module is pure: it turns a
// document into meters and dated readings, without any network.
//
// Only the ELECTRICITY consumption is kept (service kind 0, Wh delivered to
// the customer): Gladys' consumption pipeline is in kWh, and the exported
// energy of a solar installation (reverse flow) is not a consumption.
// -----------------------------------------------------------------------------

import { child, childText, children, parseXml } from './xml.js';

// ESPI enumerations (NAESB REQ.21).
const SERVICE_KIND_ELECTRICITY = 0;
const UOM_WATT_HOUR = 72;
const FLOW_DIRECTION_FORWARD = 1;
// accumulationBehaviour: bulkQuantity (1) and cumulative (3) are register
// readings, not the consumption of an interval.
const CUMULATIVE_BEHAVIOURS = new Set([1, 3]);

// Utilities express the cost in hundred-thousandths of the currency.
const COST_DIVISOR = 100000;

// ISO 4217 numeric codes the Green Button utilities use.
const CURRENCIES = { 840: 'USD', 124: 'CAD' };

const toNumber = (text) => {
  if (text === undefined || text === '') return undefined;
  const number = Number(text);
  return Number.isFinite(number) ? number : undefined;
};

function normalizeHref(href) {
  if (!href) return undefined;
  return href.split(/[?#]/)[0].replace(/\/+$/, '');
}

/**
 * The stable identifier the platform gives a usage point: the Atom entry id
 * (`urn:uuid:...`), else the path of its self link. Lowercase, `[a-z0-9-]`.
 */
export function usagePointPlatformId(entryId, selfHref) {
  const raw = entryId
    ? entryId.replace(/^urn:uuid:/i, '')
    : (selfHref ?? '').split('/').slice(-2).join('-');
  const id = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!id) {
    throw new Error('Usage point without an identifier');
  }
  return id;
}

function readEntry(entry) {
  const links = children(entry, 'link').map((link) => ({
    rel: link.attributes.rel ?? 'alternate',
    href: normalizeHref(link.attributes.href),
  }));
  const content = child(entry, 'content');
  return {
    id: childText(entry, 'id'),
    title: childText(entry, 'title') || undefined,
    self: links.find((link) => link.rel === 'self')?.href,
    up: links.find((link) => link.rel === 'up')?.href,
    related: links.filter((link) => link.rel === 'related' && link.href).map((link) => link.href),
    resources: content ? content.children : [],
  };
}

// The resource owning `href`: the longest self link that prefixes it.
function findParent(candidates, href) {
  if (!href) return undefined;
  let best;
  for (const candidate of candidates) {
    if (candidate.self && href.startsWith(`${candidate.self}/`)) {
      if (!best || candidate.self.length > best.self.length) {
        best = candidate;
      }
    }
  }
  return best;
}

function attach(candidates, entry) {
  return (
    findParent(candidates, entry.self) ??
    findParent(candidates, entry.up) ??
    (candidates.length === 1 ? candidates[0] : undefined)
  );
}

function readReadingType(node) {
  return {
    uom: toNumber(childText(node, 'uom')),
    powerOfTenMultiplier: toNumber(childText(node, 'powerOfTenMultiplier')) ?? 0,
    flowDirection: toNumber(childText(node, 'flowDirection')),
    accumulationBehaviour: toNumber(childText(node, 'accumulationBehaviour')),
    intervalLength: toNumber(childText(node, 'intervalLength')),
    currency: CURRENCIES[toNumber(childText(node, 'currency'))],
  };
}

/** Whether a ReadingType describes the electricity delivered to the home, in Wh. */
export function isConsumptionReadingType(readingType) {
  if (!readingType) return true; // the ReadingType is optional: Wh by default
  if (readingType.uom !== undefined && readingType.uom !== UOM_WATT_HOUR) return false;
  if (
    readingType.flowDirection !== undefined &&
    readingType.flowDirection !== FLOW_DIRECTION_FORWARD
  ) {
    return false;
  }
  return !CUMULATIVE_BEHAVIOURS.has(readingType.accumulationBehaviour);
}

function readIntervalReadings(block, readingType) {
  const multiplier = 10 ** (readingType?.powerOfTenMultiplier ?? 0);
  const readings = [];
  for (const reading of children(block, 'IntervalReading')) {
    const period = child(reading, 'timePeriod');
    const start = toNumber(childText(period, 'start'));
    const duration = toNumber(childText(period, 'duration'));
    const value = toNumber(childText(reading, 'value'));
    if (start === undefined || !duration || duration <= 0 || value === undefined) {
      continue;
    }
    const cost = toNumber(childText(reading, 'cost'));
    readings.push({
      start,
      duration,
      // Wh × 10^multiplier → kWh. A negative value is a correction artefact,
      // never a consumption: clamp it.
      kwh: Math.max(0, Math.round(((value * multiplier) / 1000) * 1e9) / 1e9),
      cost: cost === undefined ? null : cost / COST_DIVISOR,
    });
  }
  return readings;
}

/**
 * Read a Green Button feed (Connect My Data batch, or a Download My Data
 * file) and return its electricity meters with their readings, sorted.
 *
 * @param {string} xml
 * @returns {{ id: string, name: string, tzOffset: number, currency: string | undefined,
 *   intervalLength: number | undefined,
 *   readings: { start: number, duration: number, kwh: number, cost: number | null }[] }[]}
 */
export function parseGreenButtonFeed(xml) {
  const root = parseXml(xml);
  const entryNodes = root.name === 'entry' ? [root] : children(root, 'entry');
  if (root.name !== 'feed' && root.name !== 'entry') {
    throw new Error(`Not a Green Button feed (root element <${root.name}>)`);
  }
  const entries = entryNodes.map(readEntry);

  const byResource = (name) =>
    entries.flatMap((entry) =>
      entry.resources
        .filter((resource) => resource.name === name)
        .map((resource) => ({ ...entry, node: resource })),
    );

  const usagePoints = byResource('UsagePoint').map((entry) => ({
    ...entry,
    kind: toNumber(childText(child(entry.node, 'ServiceCategory'), 'kind')),
    meterReadings: [],
  }));
  const readingTypes = byResource('ReadingType').map((entry) => ({
    ...entry,
    readingType: readReadingType(entry.node),
  }));
  const localTimes = byResource('LocalTimeParameters').map((entry) => ({
    ...entry,
    tzOffset: toNumber(childText(entry.node, 'tzOffset')) ?? 0,
  }));
  const meterReadings = byResource('MeterReading').map((entry) => ({ ...entry, blocks: [] }));

  for (const meterReading of meterReadings) {
    meterReading.readingType = (
      readingTypes.find((rt) => meterReading.related.includes(rt.self)) ??
      (readingTypes.length === 1 ? readingTypes[0] : undefined)
    )?.readingType;
    attach(usagePoints, meterReading)?.meterReadings.push(meterReading);
  }
  for (const blockEntry of byResource('IntervalBlock')) {
    attach(meterReadings, blockEntry)?.blocks.push(blockEntry.node);
  }

  const meters = [];
  for (const usagePoint of usagePoints) {
    if (usagePoint.kind !== undefined && usagePoint.kind !== SERVICE_KIND_ELECTRICITY) {
      continue;
    }
    const localTime =
      localTimes.find((lt) => usagePoint.related.includes(lt.self)) ??
      (localTimes.length === 1 ? localTimes[0] : undefined);

    // Several readings can describe the same meter (15-minute and daily,
    // delivered and received): keep the finest consumption one, so the
    // energy is never counted twice.
    const candidates = usagePoint.meterReadings
      .filter((mr) => isConsumptionReadingType(mr.readingType))
      .map((mr) => {
        const readings = mr.blocks.flatMap((block) => readIntervalReadings(block, mr.readingType));
        const shortest = readings.reduce((min, r) => Math.min(min, r.duration), Infinity);
        return { mr, readings, length: mr.readingType?.intervalLength ?? shortest };
      })
      .filter((candidate) => candidate.readings.length > 0)
      .sort((a, b) => a.length - b.length);
    const chosen = candidates[0];

    const byStart = new Map();
    for (const reading of chosen?.readings ?? []) {
      byStart.set(reading.start, reading); // a later block corrects an earlier one
    }
    const id = usagePointPlatformId(usagePoint.id, usagePoint.self);
    meters.push({
      id,
      name: usagePoint.title ?? `Green Button meter ${id.slice(0, 8)}`,
      tzOffset: localTime?.tzOffset ?? 0,
      currency: chosen?.mr.readingType?.currency,
      intervalLength: Number.isFinite(chosen?.length) ? chosen.length : undefined,
      readings: [...byStart.values()].sort((a, b) => a.start - b.start),
    });
  }
  return meters;
}
