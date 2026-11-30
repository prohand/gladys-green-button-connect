import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { CONSUMPTION_WIDGET, WIDGETS, refreshWidgets } from '../src/widgets.js';
import { createGreenButtonService } from '../src/sync.js';
import { meterExternalIds } from '../src/devices/index.js';
import { METER_ID, createSyncedService } from './helpers.js';

const widget = WIDGETS[CONSUMPTION_WIDGET];

// Register the widget like index.js does, so the content goes through the SDK.
function register(gladys, service) {
  gladys.onWidgetGet(CONSUMPTION_WIDGET, (request) => widget.get(gladys, { ...request, service }));
  gladys.onWidgetAction(CONSUMPTION_WIDGET, (actionKey, params, { settings }) =>
    widget.action(gladys, { actionKey, params, settings, service }),
  );
}

test('the overview shows the last day, the week, the cost and the daily bars', async () => {
  const { gladys, service } = await createSyncedService();
  register(gladys, service);
  const ack = await gladys.fake.widgetGet(CONSUMPTION_WIDGET, { language: 'fr' });
  assert.equal(ack.success, true);
  const { components } = ack.data.content;
  // [] = nothing the core would drop, truncate or trim to the content budget.
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  const tiles = components.filter((c) => c.type === 'value');
  assert.deepEqual(
    tiles.map((tile) => [tile.value, tile.unit]),
    [
      [24, 'kWh'],
      [48, 'kWh'],
      [6, 'USD'],
    ],
  );
  const chart = components.find((c) => c.type === 'chart');
  assert.equal(chart.series[0].points.length, 2);
  const status = components.find((c) => c.type === 'status');
  assert.equal(status.items.at(-1).color, 'success', 'connected');
});

test('the meter of the widget settings is the one shown', async () => {
  const { gladys, service } = await createSyncedService();
  const content = await widget.get(gladys, {
    settings: { device: meterExternalIds(gladys, METER_ID).device },
    language: 'en',
    service,
  });
  assert.deepEqual(validateWidgetContent(content), []);
  const status = content.components.find((c) => c.type === 'status');
  assert.equal(status.items[0].value, 'Home');
});

test('before any data, the widget explains what to do, in a valid content', async () => {
  const gladys = createFakeGladys();
  const service = createGreenButtonService({ gladys });
  for (const language of ['en', 'fr', 'de', 'es']) {
    const content = await widget.get(gladys, { settings: {}, language, service });
    assert.deepEqual(validateWidgetContent(content), []);
    assert.equal(content.components[0].type, 'text');
    for (const lang of ['en', 'fr', 'de', 'es']) {
      assert.ok(content.components[0].text[lang], `the empty state is translated in ${lang}`);
    }
  }
});

test('the refresh button synchronizes and answers a short toast', async () => {
  const { gladys, service, fetch } = await createSyncedService();
  register(gladys, service);
  const content = (await gladys.fake.widgetGet(CONSUMPTION_WIDGET)).data.content;
  const button = content.components.find((c) => c.type === 'button');
  const before = fetch.calls.length;
  const ack = await gladys.fake.widgetAction(
    CONSUMPTION_WIDGET,
    button.action.key,
    {},
    { settings: {} },
  );
  assert.equal(ack.success, true);
  assert.equal(fetch.calls.length, before + 1);
  for (const text of Object.values(ack.data.message ?? ack.data)) {
    assert.ok(typeof text === 'string' && text.length <= 200);
  }
  const unknown = await gladys.fake.widgetAction(CONSUMPTION_WIDGET, 'nope', {}, { settings: {} });
  assert.equal(unknown.success, false);
});

test('refreshWidgets nudges every declared widget', async () => {
  const gladys = createFakeGladys();
  await gladys.connect();
  refreshWidgets(gladys);
  assert.deepEqual(gladys.fake.widgetRefreshes, Object.keys(WIDGETS));
});
