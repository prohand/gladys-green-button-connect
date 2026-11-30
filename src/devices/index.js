// -----------------------------------------------------------------------------
// Device registry.
//
// Green Button has a single device type: the electricity meter (one per
// UsagePoint of the subscription), see meter.js. The registry builds the
// discovery payload and routes an external_id back to its meter.
// -----------------------------------------------------------------------------

import { buildMeterDevice, meterExternalIds } from './meter.js';

export { buildMeterDevice, consumptionFeatureId, meterExternalIds } from './meter.js';

/** Discovery payload of every known meter. */
export function buildDiscoveredDevices(gladys, meters) {
  return meters.map((meter) => buildMeterDevice(gladys, meter));
}

/** The meter owning a device external_id, or undefined. */
export function findMeterByDevice(gladys, meters, externalId) {
  return meters.find((meter) => meterExternalIds(gladys, meter.id).device === externalId);
}

/** Whether the user created the device of a meter in Gladys. */
export function isMeterCreated(gladys, meterId) {
  const externalId = meterExternalIds(gladys, meterId).device;
  return (gladys.devices ?? []).some((device) => device.external_id === externalId);
}
