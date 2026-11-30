import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { CONNECTION, SCENE_TRIGGERS, createGreenButtonService } from '../src/sync.js';
import { createStateStore } from '../src/state.js';
import { consumptionFeatureId, meterExternalIds } from '../src/devices/index.js';
import { METER_ID, buildFeed, daysAgo, fakeFetch, makeReadings } from './helpers.js';

const MANUAL = { manual_access_token: 'tok', resource_uri: 'https://utility.example/feed' };

// Two complete UTC days of hourly readings (1 kWh each), ending 1 day ago.
const twoDays = () => makeReadings(daysAgo(3), 48);
const threeDays = () => makeReadings(daysAgo(3), 72);

async function setup({
  config = MANUAL,
  feed = buildFeed({ readings: twoDays(), tzOffset: 0 }),
  handler,
  store,
} = {}) {
  const gladys = createFakeGladys({ config });
  await gladys.connect();
  const fetch = fakeFetch(handler ?? (() => ({ text: feed })));
  let changes = 0;
  const service = createGreenButtonService({
    gladys,
    fetch,
    store,
    onChange: () => {
      changes += 1;
    },
  });
  service.setConfig(config);
  return { gladys, service, fetch, changes: () => changes };
}

async function createMeter(gladys) {
  const device = gladys.fake.discoveredDevices.find(
    (candidate) => candidate.external_id === meterExternalIds(gladys, METER_ID).device,
  );
  await gladys.fake.deviceCreated(device);
  return device;
}

test('without credentials, the status says so and nothing is fetched', async () => {
  const { gladys, service, fetch } = await setup({ config: {} });
  const result = await service.sync();
  assert.deepEqual(result, { configured: false, meters: 0, intervals: 0 });
  assert.equal(fetch.calls.length, 0);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.equal(service.connection().state, CONNECTION.NOT_CONFIGURED);
});

test('a synchronization publishes the meter, and its consumption once created', async () => {
  const { gladys, service, changes } = await setup();
  const first = await service.sync();
  assert.deepEqual(first, { configured: true, meters: 1, intervals: 0 });
  assert.equal(gladys.fake.discoveredDevices.length, 1, 'one device, gas skipped');
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.equal(gladys.fake.publishedEnergyConsumption.length, 0, 'not created yet');
  assert.ok(changes() > 0, 'the widget is nudged');

  await createMeter(gladys);
  const second = await service.sync();
  assert.equal(second.intervals, 96, '48 hours → 96 half-hours');
  const states = gladys.fake.energyConsumption[consumptionFeatureId(gladys, METER_ID)];
  assert.equal(states.length, 96);
  assert.ok(states.every((state) => state.kwh === 0.5));
});

test('the read window covers the history first, then the days since the last reading', async () => {
  const { gladys, service, fetch } = await setup({
    config: { ...MANUAL, history_days: 60 },
  });
  await service.sync();
  await createMeter(gladys);
  await service.sync();
  await service.sync();
  const windows = fetch.calls.map((call) => {
    const url = new URL(call.url);
    return (Date.now() - Date.parse(url.searchParams.get('published-min'))) / 86400000;
  });
  assert.ok(Math.abs(windows[0] - 60) < 0.01, 'the whole history at first');
  assert.ok(windows[2] < 16, 'then the summary window only');
  assert.ok(new URL(fetch.calls[0].url).searchParams.get('published-max'));
  assert.equal(fetch.calls[0].init.headers.Authorization, 'Bearer tok');
});

test('new_consumption_data fires when newer readings arrive, never on the baseline', async () => {
  let feed = buildFeed({ readings: twoDays(), tzOffset: 0 });
  const { gladys, service } = await setup({ handler: () => ({ text: feed }) });
  await service.sync();
  await createMeter(gladys);
  await service.sync(); // baseline
  await service.sync(); // nothing new
  assert.equal(gladys.fake.sceneEvents.length, 0);

  feed = buildFeed({ readings: threeDays(), tzOffset: 0 });
  await service.sync();
  const events = gladys.fake.sceneEvents.filter((e) => e.key === SCENE_TRIGGERS.NEW_DATA);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].data, {
    device: meterExternalIds(gladys, METER_ID).device,
    meter_name: 'Home',
    last_reading: new Date(daysAgo(0) * 1000).toISOString(),
    date: new Date(daysAgo(1) * 1000).toISOString().slice(0, 10),
    kwh: 24,
    cost: 6,
  });
});

test('daily_threshold_exceeded fires once per day above the threshold', async () => {
  let feed = buildFeed({ readings: twoDays(), tzOffset: 0 });
  const { gladys, service } = await setup({
    config: { ...MANUAL, daily_threshold_kwh: 20 },
    handler: () => ({ text: feed }),
  });
  await service.sync();
  await createMeter(gladys);
  await service.sync();
  await service.sync();
  const alerts = () => gladys.fake.sceneEvents.filter((e) => e.key === SCENE_TRIGGERS.THRESHOLD);
  assert.equal(alerts().length, 1, 'the last day only, not every past day, and once');
  assert.equal(alerts()[0].data.kwh, 24);
  assert.equal(alerts()[0].data.threshold, 20);
  assert.equal(alerts()[0].data.date, new Date(daysAgo(2) * 1000).toISOString().slice(0, 10));

  feed = buildFeed({ readings: threeDays(), tzOffset: 0 });
  await service.sync();
  assert.equal(alerts().length, 2);
  assert.equal(alerts()[1].data.date, new Date(daysAgo(1) * 1000).toISOString().slice(0, 10));
});

test('a failure after a success fires connection_lost once and reports it', async () => {
  let status = 200;
  const feed = buildFeed({ readings: twoDays(), tzOffset: 0 });
  const { gladys, service } = await setup({ handler: () => ({ status, text: feed }) });
  await service.sync();
  status = 503;
  await assert.rejects(service.sync(), /HTTP 503/);
  await assert.rejects(service.sync(), /HTTP 503/);
  const lost = gladys.fake.sceneEvents.filter((e) => e.key === SCENE_TRIGGERS.CONNECTION_LOST);
  assert.equal(lost.length, 1, 'one event per transition');
  assert.equal(lost[0].data.reason, 'service');
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.equal(service.connection().state, CONNECTION.ERROR);

  status = 200;
  await service.sync();
  assert.equal(gladys.fake.connectionStatus.connected, true, 'back to connected');
});

test('an expired access token is renewed and saved before the read', async () => {
  const feed = buildFeed({ readings: twoDays(), tzOffset: 0 });
  const config = {
    token_url: 'https://utility.example/oauth/token',
    client_id: 'gladys',
    client_secret: 'x',
    oauth_access_token: 'old',
    oauth_refresh_token: 'refresh',
    oauth_expires_at: Date.now() - 1000,
    oauth_resource_uri: 'https://utility.example/feed',
  };
  const { gladys, service, fetch } = await setup({
    config,
    handler: (url) =>
      url.endsWith('/oauth/token')
        ? { json: { access_token: 'new', expires_in: 3600 } }
        : { text: feed },
  });
  await service.sync();
  assert.equal(fetch.calls[1].init.headers.Authorization, 'Bearer new');
  assert.equal(gladys.fake.config.oauth_access_token, 'new');
  assert.equal(gladys.fake.config.oauth_refresh_token, 'refresh', 'kept when not renewed');
});

test('a refused access token is renewed once, then reported as an authorization loss', async () => {
  const config = {
    token_url: 'https://utility.example/oauth/token',
    client_id: 'gladys',
    oauth_access_token: 'old',
    oauth_refresh_token: 'refresh',
    oauth_resource_uri: 'https://utility.example/feed',
  };
  let refreshOk = true;
  const feed = buildFeed({ readings: twoDays(), tzOffset: 0 });
  const { gladys, service } = await setup({
    config,
    handler: (url, init) => {
      if (url.endsWith('/oauth/token')) {
        return refreshOk ? { json: { access_token: 'fresh' } } : { status: 400 };
      }
      return init.headers.Authorization === 'Bearer fresh' ? { text: feed } : { status: 401 };
    },
  });
  await service.sync();
  assert.equal(gladys.fake.connectionStatus.connected, true);

  service.setConfig({ ...config, oauth_access_token: 'revoked' });
  refreshOk = false;
  await assert.rejects(service.sync(), (err) => err.authorization === true);
  const [lost] = gladys.fake.sceneEvents.filter((e) => e.key === SCENE_TRIGGERS.CONNECTION_LOST);
  assert.equal(lost.data.reason, 'authorization');
});

test('the OAuth callback checks the state, then stores the tokens', async () => {
  const { gladys, service } = await setup({
    config: {
      authorization_url: 'https://utility.example/oauth/authorize',
      token_url: 'https://utility.example/oauth/token',
      client_id: 'gladys',
    },
    handler: () => ({
      json: {
        access_token: 'a',
        refresh_token: 'r',
        expires_in: 3600,
        resourceURI: 'https://utility.example/espi/1_1/resource/Batch/Subscription/5',
      },
    }),
  });
  const state = new URL(service.authorizeUrl('https://gladys.local/cb')).searchParams.get('state');
  await assert.rejects(
    service.handleCallback({ code: 'c', state: 'forged', redirectUri: 'https://gladys.local/cb' }),
    /Invalid or expired OAuth state/,
  );
  await service.handleCallback({ code: 'c', state, redirectUri: 'https://gladys.local/cb' });
  assert.equal(gladys.fake.config.oauth_access_token, 'a');
  assert.equal(gladys.fake.config.oauth_refresh_token, 'r');
  assert.equal(
    gladys.fake.config.oauth_resource_uri,
    'https://utility.example/espi/1_1/resource/Batch/Subscription/5',
  );
  assert.equal(gladys.fake.connectionStatus.connected, true);
  await assert.rejects(
    service.handleCallback({ code: 'c', state, redirectUri: 'https://gladys.local/cb' }),
    /Invalid or expired/,
    'a state is single use',
  );
});

test('a token write alone is not a reason to synchronize again', async () => {
  const { service } = await setup();
  assert.equal(service.setConfig({ ...MANUAL, oauth_access_token: 'x' }), false);
  assert.equal(service.setConfig({ ...MANUAL, history_days: 90 }), true);
});

test('two synchronization requests share one run', async () => {
  const { service, fetch } = await setup();
  const [a, b] = await Promise.all([service.sync(), service.sync()]);
  assert.equal(a, b);
  assert.equal(fetch.calls.length, 1);
});

test('the state survives a restart: no trigger fired again for the same readings', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'green-button-'));
  try {
    const file = join(dir, 'state.json');
    const first = await setup({ store: createStateStore({ file }) });
    await first.service.sync();
    await createMeter(first.gladys);
    await first.service.sync();
    const saved = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(saved.meters[METER_ID].lastReadingEnd, daysAgo(1));

    const store = createStateStore({ file });
    await store.load();
    const second = await setup({ store });
    await second.service.sync();
    await createMeter(second.gladys);
    await second.service.sync();
    assert.equal(second.gladys.fake.sceneEvents.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a failure before any success sets the status but fires no connection_lost', async () => {
  const { gladys, service } = await setup({ handler: () => ({ status: 401 }) });
  await assert.rejects(service.sync(), (err) => err.authorization === true);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.equal(gladys.fake.sceneEvents.length, 0);
});

test('a meter Gladys refuses does not stop the synchronization', async (t) => {
  const { gladys, service } = await setup();
  await service.sync();
  await createMeter(gladys);
  t.mock.method(gladys, 'publishEnergyConsumption', async () => {
    throw new Error('RATE_LIMIT_EXCEEDED');
  });
  const result = await service.sync();
  assert.equal(result.intervals, 0);
  assert.equal(gladys.fake.connectionStatus.connected, true);
});
