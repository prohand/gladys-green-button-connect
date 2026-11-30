import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  buildDiscoveredDevices,
  buildMeterDevice,
  consumptionFeatureId,
  findMeterByDevice,
  isMeterCreated,
  meterExternalIds,
} from '../src/devices/index.js';

const gladys = createFakeGladys();
const hourly = { id: 'abc-1', name: 'Home', intervalLength: 3600, tzOffset: 0, readings: [] };
const daily = { id: 'def-2', name: 'Cabin', intervalLength: 86400, tzOffset: 0, readings: [] };

test('Gladys accepts the discovery payload', async () => {
  // The SDK fake checks the payload like the host API does (external_id
  // prefix, known category/type/unit, the NOT NULL feature columns).
  const fresh = createFakeGladys();
  await fresh.publishDiscoveredDevices(buildDiscoveredDevices(fresh, [hourly, daily]));
  assert.equal(fresh.fake.discoveredDevices.length, 2);
});

test('every feature carries the columns Gladys needs to create it', () => {
  for (const device of buildDiscoveredDevices(gladys, [hourly, daily])) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name ?? feature.external_id}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min must be a finite number`);
      assert.ok(Number.isFinite(feature.max), `${where}: max must be a finite number`);
      assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('an interval meter carries a 30-minute consumption, a daily one a daily consumption', () => {
  const [interval] = buildMeterDevice(gladys, hourly).features;
  assert.equal(interval.category, DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR);
  assert.equal(interval.type, DEVICE_FEATURE_TYPES.ENERGY_SENSOR.THIRTY_MINUTES_CONSUMPTION);
  assert.equal(interval.unit, DEVICE_FEATURE_UNITS.KILOWATT_HOUR);
  assert.equal(interval.read_only, true);
  const [day] = buildMeterDevice(gladys, daily).features;
  assert.equal(day.type, DEVICE_FEATURE_TYPES.ENERGY_SENSOR.DAILY_CONSUMPTION);
});

test('the meters are never polled: the integration synchronizes on its own schedule', () => {
  for (const device of buildDiscoveredDevices(gladys, [hourly, daily])) {
    assert.equal(device.should_poll, false);
    assert.equal(device.poll_frequency, undefined);
  }
});

test('external ids come from the usage point id, never from the name', () => {
  const renamed = buildMeterDevice(gladys, { ...hourly, name: 'Main house' });
  assert.equal(renamed.external_id, buildMeterDevice(gladys, hourly).external_id);
  assert.equal(renamed.external_id, 'ext:test-integration:meter:abc-1');
  assert.equal(
    consumptionFeatureId(gladys, 'abc-1'),
    'ext:test-integration:meter:abc-1:consumption',
  );
  // The feature external id does not depend on the reading interval either.
  assert.equal(
    buildMeterDevice(gladys, { ...hourly, intervalLength: 86400 }).features[0].external_id,
    renamed.features[0].external_id,
  );
});

test('a device external id routes back to its meter', () => {
  const meters = [hourly, daily];
  assert.equal(findMeterByDevice(gladys, meters, meterExternalIds(gladys, 'def-2').device), daily);
  assert.equal(findMeterByDevice(gladys, meters, 'ext:test-integration:meter:nope'), undefined);
});

test('a meter counts as created once the user added it', async () => {
  const fresh = createFakeGladys();
  await fresh.connect();
  assert.equal(isMeterCreated(fresh, 'abc-1'), false);
  await fresh.fake.deviceCreated(buildMeterDevice(fresh, hourly));
  assert.equal(isMeterCreated(fresh, 'abc-1'), true);
});
