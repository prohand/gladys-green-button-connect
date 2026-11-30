// -----------------------------------------------------------------------------
// Device type: GREEN BUTTON ELECTRICITY METER (an ESPI "UsagePoint").
//
// The utility publishes its readings hours or days after the fact: the meter
// carries no live index but a consumption feature fed with dated intervals
// (`publishEnergyConsumption`). Gladys derives the cost feature from it and
// prices it with the user's energy contract, like any electric meter.
//
//   - 5, 15 or 60-minute readings → `thirty-minutes-consumption`;
//   - daily readings              → `daily-consumption`.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { isDailyMeter } from '../consumption.js';

export const DEVICE_TYPE = 'meter';

// Feature key: part of the external id, forever.
export const CONSUMPTION_FEATURE = 'consumption';

// Upper bounds of the feature ranges (a large home with an EV charger).
const MAX_KWH_PER_SLOT = 100;
const MAX_KWH_PER_DAY = 2000;

/** External ids of a meter; `meterId` is the UsagePoint id of the utility. */
export function meterExternalIds(gladys, meterId) {
  return gladys.externalIds(DEVICE_TYPE, meterId);
}

export function consumptionFeatureId(gladys, meterId) {
  return meterExternalIds(gladys, meterId).feature(CONSUMPTION_FEATURE);
}

/** Discovery payload of a meter parsed by src/espi.js. */
export function buildMeterDevice(gladys, meter) {
  const ids = meterExternalIds(gladys, meter.id);
  const daily = isDailyMeter(meter);
  return {
    name: meter.name,
    external_id: ids.device,
    // Synchronized on the integration's own schedule (src/sync.js): readings
    // arrive hours late, a poll every minute would only waste quota.
    should_poll: false,
    features: [
      {
        name: daily ? 'Daily consumption' : '30-minute consumption',
        external_id: ids.feature(CONSUMPTION_FEATURE),
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: daily
          ? DEVICE_FEATURE_TYPES.ENERGY_SENSOR.DAILY_CONSUMPTION
          : DEVICE_FEATURE_TYPES.ENERGY_SENSOR.THIRTY_MINUTES_CONSUMPTION,
        unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
        min: 0,
        max: daily ? MAX_KWH_PER_DAY : MAX_KWH_PER_SLOT,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
    ],
  };
}
