import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { ACTIONS } from '../src/actions.js';
import { createGreenButtonService } from '../src/sync.js';
import { buildFeed, createSyncedService } from './helpers.js';

// Register the actions like index.js does, so the acks go through the SDK.
function register(gladys, service) {
  for (const [key, handler] of Object.entries(ACTIONS)) {
    gladys.onAction(key, (fields) => handler(gladys, { fields, service }));
  }
}

test('sync_now reads the chosen number of days and says what came', async () => {
  const { gladys, service, fetch } = await createSyncedService();
  register(gladys, service);
  const ack = await gladys.fake.action('sync_now', { days: 90 });
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /1 meter\(s\) found, 96 interval\(s\) published/);
  for (const lang of ['fr', 'de', 'es']) assert.ok(ack.data.message[lang]);
  const from = new URL(fetch.calls.at(-1).url).searchParams.get('published-min');
  assert.ok(Math.abs((Date.now() - Date.parse(from)) / 86400000 - 90) < 0.01);
});

test('sync_now explains how to connect when nothing is configured', async () => {
  const gladys = createFakeGladys();
  const service = createGreenButtonService({ gladys });
  register(gladys, service);
  const ack = await gladys.fake.action('sync_now', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /Not connected yet/);
});

test('sync_now reports a subscription without an electricity meter', async () => {
  const { gladys, service } = await createSyncedService({
    created: false,
    feed: buildFeed({ readings: [] }).replace(/<kind>0<\/kind>/, '<kind>1</kind>'),
  });
  register(gladys, service);
  const ack = await gladys.fake.action('sync_now', {});
  assert.match(ack.data.message.en, /no electricity meter/);
});

test('sync_now shows the error of a failed read under the button', async () => {
  const gladys = createFakeGladys();
  const service = createGreenButtonService({
    gladys,
    fetch: async () => ({ ok: false, status: 503 }),
  });
  service.setConfig({ manual_access_token: 't', resource_uri: 'https://utility.example/feed' });
  register(gladys, service);
  const ack = await gladys.fake.action('sync_now', {});
  assert.equal(ack.success, false);
  assert.match(ack.error, /HTTP 503/);
});
