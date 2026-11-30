// -----------------------------------------------------------------------------
// Test fixtures: a Green Button (ESPI) Atom feed built in code, shaped like
// the batch feeds of the utilities' Data Custodians (namespace prefixes, full
// self/up/related links, a LocalTimeParameters, a gas usage point and a
// reverse-flow reading the integration must skip).
// -----------------------------------------------------------------------------

export const METER_UUID = '9B6C7063-0C2E-4AB2-8B2E-9F2F1A6C3D11';
export const METER_ID = METER_UUID.toLowerCase();
export const BASE = 'https://utility.example/DataCustodian/espi/1_1/resource';

const HOUR = 3600;
const DAY = 24 * HOUR;

/** Hour-aligned epoch seconds, `days` whole days before `now` (ms), at UTC midnight. */
export function daysAgo(days, now = Date.now()) {
  const midnight = Math.floor(now / 1000 / DAY) * DAY;
  return midnight - days * DAY;
}

function entry({ id, self, up, related = [], title, content }) {
  return `
  <entry>
    <id>${id}</id>
    <link rel="self" href="${self}"/>
    ${up ? `<link rel="up" href="${up}"/>` : ''}
    ${related.map((href) => `<link rel="related" href="${href}"/>`).join('\n    ')}
    ${title ? `<title>${title}</title>` : ''}
    <published>2026-11-29T00:00:00Z</published>
    <content>${content}</content>
  </entry>`;
}

function readingType(self, { uom = 72, flow = 1, length = HOUR, multiplier = 0 } = {}) {
  return entry({
    id: `urn:uuid:rt-${self.split('/').pop()}-${flow}`,
    self,
    title: 'Type of Meter Reading Data',
    content: `<espi:ReadingType xmlns:espi="http://naesb.org/espi">
      <espi:accumulationBehaviour>4</espi:accumulationBehaviour>
      <espi:commodity>1</espi:commodity>
      <espi:currency>840</espi:currency>
      <espi:dataQualifier>12</espi:dataQualifier>
      <espi:flowDirection>${flow}</espi:flowDirection>
      <espi:intervalLength>${length}</espi:intervalLength>
      <espi:kind>12</espi:kind>
      <espi:phase>769</espi:phase>
      <espi:powerOfTenMultiplier>${multiplier}</espi:powerOfTenMultiplier>
      <espi:timeAttribute>0</espi:timeAttribute>
      <espi:uom>${uom}</espi:uom>
    </espi:ReadingType>`,
  });
}

function intervalBlock(self, up, readings) {
  const start = readings[0]?.start ?? 0;
  const duration = readings.reduce((sum, r) => sum + r.duration, 0);
  return entry({
    id: `urn:uuid:ib-${self.split('/').pop()}-${start}`,
    self,
    up,
    content: `<espi:IntervalBlock xmlns:espi="http://naesb.org/espi">
      <espi:interval><espi:duration>${duration}</espi:duration><espi:start>${start}</espi:start></espi:interval>
      ${readings
        .map(
          (r) => `<espi:IntervalReading>
        ${r.cost === undefined ? '' : `<espi:cost>${r.cost}</espi:cost>`}
        <espi:timePeriod><espi:duration>${r.duration}</espi:duration><espi:start>${r.start}</espi:start></espi:timePeriod>
        <espi:value>${r.value}</espi:value>
      </espi:IntervalReading>`,
        )
        .join('\n      ')}
    </espi:IntervalBlock>`,
  });
}

/**
 * Readings of `count` intervals of `duration` seconds from `start`, each of
 * `wh` Wh (a function of the index, or a number) and 0.25 $/kWh.
 */
export function makeReadings(start, count, duration = HOUR, wh = 1000) {
  return Array.from({ length: count }, (_, i) => {
    const value = typeof wh === 'function' ? wh(i) : wh;
    return { start: start + i * duration, duration, value, cost: Math.round(value * 25) };
  });
}

/**
 * A batch feed with one electricity meter (hourly by default) and its
 * readings, one gas meter, and a reverse-flow (solar export) reading.
 */
export function buildFeed({
  readings = [],
  intervalLength = HOUR,
  tzOffset = -28800,
  title = 'Home',
  withGas = true,
  withExport = true,
} = {}) {
  const up = `${BASE}/Subscription/5/UsagePoint/1`;
  const mr = `${up}/MeterReading/1`;
  const rt = `${BASE}/ReadingType/1`;
  const exportMr = `${up}/MeterReading/2`;
  const exportRt = `${BASE}/ReadingType/2`;
  const ltp = `${BASE}/LocalTimeParameters/1`;
  const gas = `${BASE}/Subscription/5/UsagePoint/2`;

  const blocks = [];
  // One block per day, like the utilities.
  for (let i = 0; i < readings.length; i += Math.max(1, Math.round(DAY / intervalLength))) {
    blocks.push(readings.slice(i, i + Math.max(1, Math.round(DAY / intervalLength))));
  }

  const entries = [
    entry({
      id: `urn:uuid:${METER_UUID}`,
      self: up,
      up: `${BASE}/Subscription/5/UsagePoint`,
      related: [`${up}/MeterReading`, `${up}/ElectricPowerUsageSummary`, ltp],
      title,
      content: `<UsagePoint xmlns="http://naesb.org/espi"><ServiceCategory><kind>0</kind></ServiceCategory></UsagePoint>`,
    }),
    entry({
      id: 'urn:uuid:ltp-1',
      self: ltp,
      title: 'DST For North America',
      content: `<LocalTimeParameters xmlns="http://naesb.org/espi"><dstEndRule>B40E2000</dstEndRule><dstOffset>3600</dstOffset><dstStartRule>360E2000</dstStartRule><tzOffset>${tzOffset}</tzOffset></LocalTimeParameters>`,
    }),
    entry({
      id: 'urn:uuid:mr-1',
      self: mr,
      up: `${up}/MeterReading`,
      related: [`${mr}/IntervalBlock`, rt],
      title: 'Hourly Electricity Consumption',
      content: '<MeterReading xmlns="http://naesb.org/espi"/>',
    }),
    readingType(rt, { length: intervalLength }),
    ...blocks.map((block, index) =>
      intervalBlock(
        `${mr}/IntervalBlock/${index + 1}`,
        `${mr}/IntervalBlock`,
        block.map(({ start, duration, value, cost }) => ({ start, duration, value, cost })),
      ),
    ),
  ];
  if (withExport) {
    entries.push(
      entry({
        id: 'urn:uuid:mr-2',
        self: exportMr,
        up: `${up}/MeterReading`,
        related: [`${exportMr}/IntervalBlock`, exportRt],
        title: 'Solar export',
        content: '<MeterReading xmlns="http://naesb.org/espi"/>',
      }),
      readingType(exportRt, { flow: 19, length: 900 }),
      intervalBlock(
        `${exportMr}/IntervalBlock/1`,
        `${exportMr}/IntervalBlock`,
        makeReadings(readings[0]?.start ?? 0, 8, 900, 5000),
      ),
    );
  }
  if (withGas) {
    entries.push(
      entry({
        id: 'urn:uuid:gas-1',
        self: gas,
        title: 'Gas',
        content: `<UsagePoint xmlns="http://naesb.org/espi"><ServiceCategory><kind>1</kind></ServiceCategory></UsagePoint>`,
      }),
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/xsl" href="GreenButtonDataStyleSheet.xslt"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <id>urn:uuid:feed-1</id>
  <title>Green Button Usage Feed</title>
  <updated>2026-11-29T00:00:00Z</updated>
  <!-- generated for the tests -->
  ${entries.join('\n')}
</feed>`;
}

/** A `fetch` stand-in answering from a list of handlers, recording every call. */
export function fakeFetch(handler) {
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const answer = await handler(String(url), init, calls.length);
    const status = answer.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => answer.json,
      text: async () => answer.text ?? '',
    };
  };
  impl.calls = calls;
  return impl;
}

/**
 * A fake Gladys and a service synchronized once on a canned feed (two
 * complete days of 1 kWh hourly readings), the meter created when `created`.
 */
export async function createSyncedService({
  created = true,
  config = { manual_access_token: 'tok', resource_uri: 'https://utility.example/feed' },
  feed = buildFeed({ readings: makeReadings(daysAgo(3), 48), tzOffset: 0 }),
} = {}) {
  const { createFakeGladys } = await import('@gladysassistant/integration-sdk/testing');
  const { createGreenButtonService } = await import('../src/sync.js');
  const gladys = createFakeGladys({ config });
  await gladys.connect();
  const fetch = fakeFetch(() => ({ text: feed }));
  const service = createGreenButtonService({ gladys, fetch });
  service.setConfig(config);
  await service.sync();
  if (created) {
    await gladys.fake.deviceCreated(gladys.fake.discoveredDevices[0]);
    await service.sync();
  }
  return { gladys, service, fetch };
}
