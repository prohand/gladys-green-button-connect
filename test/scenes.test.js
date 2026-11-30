import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { SCENE_TRIGGER_KEYS } from '../src/sync.js';
import { createGreenButtonService } from '../src/sync.js';
import { meterExternalIds } from '../src/devices/index.js';
import { METER_ID, createSyncedService, daysAgo } from './helpers.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const declarationOf = (list, key) => manifest[list].find((entry) => entry.key === key);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

// Register the scene actions like index.js does, so the acks go through the SDK.
function register(gladys, service) {
  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(key, (fields) => handler(gladys, { fields, service }));
  }
}

test('sync_now synchronizes and returns its declared outputs', async () => {
  const { gladys, service, fetch } = await createSyncedService();
  register(gladys, service);
  const before = fetch.calls.length;
  const ack = await gladys.fake.sceneAction('sync_now', {});
  assert.equal(ack.success, true);
  assert.equal(fetch.calls.length, before + 1, 'the utility was read again');
  assert.deepEqual(ack.data.outputs, {
    meters: 1,
    intervals: 96,
    last_reading: new Date(daysAgo(1) * 1000).toISOString(),
  });
});

test('get_consumption returns the last complete day of the chosen meter', async () => {
  const { gladys, service } = await createSyncedService();
  register(gladys, service);
  const device = meterExternalIds(gladys, METER_ID).device;
  const ack = await gladys.fake.sceneAction('get_consumption', { device });
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, {
    date: new Date(daysAgo(2) * 1000).toISOString().slice(0, 10),
    kwh: 24,
    cost: 6,
    week_kwh: 48,
    last_reading: new Date(daysAgo(1) * 1000).toISOString(),
  });
  // Without a meter: the first one.
  const first = await gladys.fake.sceneAction('get_consumption', {});
  assert.deepEqual(first.data.outputs, ack.data.outputs);
});

test('get_consumption fails cleanly on an unknown meter or before any data', async () => {
  const { gladys, service } = await createSyncedService();
  register(gladys, service);
  const unknown = await gladys.fake.sceneAction('get_consumption', {
    device: 'ext:test-integration:meter:nope',
  });
  assert.equal(unknown.success, false);
  assert.match(unknown.error, /Unknown Green Button meter/);

  const empty = createFakeGladys();
  register(empty, createGreenButtonService({ gladys: empty }));
  const none = await empty.fake.sceneAction('get_consumption', {});
  assert.equal(none.success, false);
  assert.match(none.error, /synchronize first/);
});

test('the outputs returned are exactly the declared ones', async () => {
  const { gladys, service } = await createSyncedService();
  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    const outputs = await handler(gladys, { fields: {}, service });
    assert.deepEqual(
      Object.keys(outputs).sort(),
      keysOf(declarationOf('scene_actions', key).outputs).sort(),
      `${key}: outputs`,
    );
  }
});

test('every fired trigger carries the declared fields and variables only', async () => {
  const { gladys, service } = await createSyncedService({
    config: {
      manual_access_token: 'tok',
      resource_uri: 'https://utility.example/feed',
      daily_threshold_kwh: 1,
    },
  });
  // Make the next read fail, to also fire connection_lost.
  service.setConfig({ resource_uri: 'not a url', manual_access_token: 'tok' });
  await assert.rejects(service.sync());
  const fired = new Set(gladys.fake.sceneEvents.map((event) => event.key));
  assert.ok(fired.has('daily_threshold_exceeded'));
  assert.ok(fired.has('connection_lost'));
  for (const event of gladys.fake.sceneEvents) {
    assert.ok(SCENE_TRIGGER_KEYS.includes(event.key));
    const declaration = declarationOf('scene_triggers', event.key);
    const declared = new Set([...keysOf(declaration.fields), ...keysOf(declaration.variables)]);
    for (const key of Object.keys(event.data)) {
      assert.ok(declared.has(key), `${event.key}.${key} is not declared`);
    }
  }
});
