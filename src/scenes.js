// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`), registered by index.js with
// `gladys.onSceneAction(key, ...)`.
//
//   - sync_now        : read the utility now, return what was published;
//   - get_consumption : the last complete day of a meter, for a notification
//                       ("yesterday: 23.4 kWh") or a condition.
//
// `fields` arrive resolved and validated by the core. Throwing fails the
// action only. No scene event is fired as a consequence of an action
// received here, except by the synchronization itself (new data really
// arrived), which is the very event the trigger describes.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { findMeterByDevice } from './devices/index.js';

const logger = createLogger({ name: 'scenes' });

/** The meter a field designates, or the only/first one when left empty. */
export function resolveMeter(gladys, service, deviceExternalId) {
  const meters = service.meters();
  if (deviceExternalId) {
    const meter = findMeterByDevice(gladys, meters, deviceExternalId);
    if (!meter) {
      throw new Error(`Unknown Green Button meter: ${deviceExternalId}`);
    }
    return meter;
  }
  if (meters.length === 0) {
    throw new Error('No Green Button meter yet: synchronize first.');
  }
  return meters[0];
}

export const SCENE_ACTIONS = {
  async sync_now(_gladys, { service }) {
    logger.info('Scene action sync_now');
    const result = await service.sync();
    const ends = service
      .meters()
      .map((meter) => service.summary(meter.id)?.lastReadingEnd)
      .filter(Number.isFinite);
    return {
      meters: result.meters,
      intervals: result.intervals,
      last_reading: ends.length ? new Date(Math.max(...ends) * 1000).toISOString() : '',
    };
  },

  async get_consumption(gladys, { fields, service }) {
    logger.info(`Scene action get_consumption <- ${fields.device ?? '(first meter)'}`);
    const meter = resolveMeter(gladys, service, fields.device);
    const summary = service.summary(meter.id);
    return {
      date: summary?.lastDay?.date ?? '',
      kwh: summary?.lastDay?.kwh ?? 0,
      cost: summary?.lastDay?.cost ?? 0,
      week_kwh: summary?.lastWeekKwh ?? 0,
      last_reading: summary?.lastReadingEnd
        ? new Date(summary.lastReadingEnd * 1000).toISOString()
        : '',
    };
  },
};
