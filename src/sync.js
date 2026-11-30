// -----------------------------------------------------------------------------
// Green Button synchronization service.
//
// One synchronization: read the subscription feed of the utility, publish one
// device per electricity meter, feed the consumption of the meters the user
// created (`publishEnergyConsumption`), then fire the scene triggers and
// report the connection status. It runs at startup, every
// `sync_interval_hours`, when a meter is created, and on demand (manifest
// action, scene action, widget button).
//
// Everything external is injected (`gladys`, `fetch`, `store`, `now`), so the
// tests run it against the SDK's fake Gladys and a canned feed.
// -----------------------------------------------------------------------------

import { GladysApiError, createLogger } from '@gladysassistant/integration-sdk';
import { isConfigured, normalizeConfig, settingsSignature } from './config.js';
import {
  buildAuthorizeUrl,
  exchangeCode,
  fetchFeed,
  GreenButtonError,
  refreshToken,
  tokenConfig,
} from './client.js';
import { parseGreenButtonFeed } from './espi.js';
import { DAY_SECONDS, summarizeMeter, toConsumptionIntervals } from './consumption.js';
import {
  buildDiscoveredDevices,
  consumptionFeatureId,
  isMeterCreated,
  meterExternalIds,
} from './devices/index.js';
import { createStateStore } from './state.js';

const logger = createLogger({ name: 'sync' });

const DAY_MS = DAY_SECONDS * 1000;
const HOUR_MS = 60 * 60 * 1000;
// Utilities revise the last days: an incremental read starts 2 days before
// the last reading seen, and always covers the 15 days the widget shows.
const REVISION_MS = 2 * DAY_MS;
const SUMMARY_WINDOW_DAYS = 15;
// Renew the access token a minute before it expires.
const TOKEN_MARGIN_MS = 60 * 1000;
// A pending OAuth `state` is valid 15 minutes.
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;
// publishEnergyConsumption takes at most 2,000 intervals per call.
const MAX_INTERVALS_PER_CALL = 2000;

// Scene trigger keys, as declared in the manifest `scene_triggers` (forever).
export const SCENE_TRIGGERS = {
  NEW_DATA: 'new_consumption_data',
  THRESHOLD: 'daily_threshold_exceeded',
  CONNECTION_LOST: 'connection_lost',
};
export const SCENE_TRIGGER_KEYS = Object.values(SCENE_TRIGGERS);

/** Connection states shown by the widget. */
export const CONNECTION = {
  NOT_CONFIGURED: 'not_configured',
  CONNECTED: 'connected',
  ERROR: 'error',
};

const NOT_CONNECTED_MESSAGE = {
  en: 'Not connected: click "Connect" or fill in an access token.',
  fr: 'Non connecté : cliquez sur « Connecter » ou saisissez un jeton d’accès.',
  de: 'Nicht verbunden: Klicken Sie auf „Verbinden“ oder geben Sie ein Zugriffstoken ein.',
  es: 'No conectado: pulse «Conectar» o introduzca un token de acceso.',
};

function failureMessage(err) {
  if (err.authorization) {
    return {
      en: 'The utility refused the authorization: connect the integration again.',
      fr: 'Le fournisseur a refusé l’autorisation : reconnectez l’intégration.',
      de: 'Der Versorger hat die Autorisierung abgelehnt: Verbinden Sie die Integration erneut.',
      es: 'La compañía rechazó la autorización: vuelva a conectar la integración.',
    };
  }
  return {
    en: 'The utility data server is unavailable, next try at the next synchronization.',
    fr: 'Le serveur de données du fournisseur est indisponible, nouvel essai à la prochaine synchronisation.',
    de: 'Der Datenserver des Versorgers ist nicht erreichbar, neuer Versuch bei der nächsten Synchronisierung.',
    es: 'El servidor de datos de la compañía no está disponible, nuevo intento en la próxima sincronización.',
  };
}

function mergeReadings(previous = [], fresh = [], oldestStart = -Infinity) {
  const byStart = new Map(previous.map((reading) => [reading.start, reading]));
  for (const reading of fresh) {
    byStart.set(reading.start, reading);
  }
  return [...byStart.values()]
    .filter((reading) => reading.start >= oldestStart)
    .sort((a, b) => a.start - b.start);
}

/**
 * @param {object} options
 * @param {import('@gladysassistant/integration-sdk').GladysIntegration} options.gladys
 * @param {typeof fetch} [options.fetch]
 * @param {ReturnType<typeof createStateStore>} [options.store]
 * @param {() => number} [options.now] milliseconds
 * @param {() => void} [options.onChange] called when the data shown changed
 */
export function createGreenButtonService({
  gladys,
  fetch: fetchImpl = globalThis.fetch,
  store = createStateStore({ file: null }),
  now = () => Date.now(),
  onChange = () => {},
}) {
  let config = normalizeConfig();
  const meters = new Map();
  const summaries = new Map();
  const pendingStates = new Map();
  let connection = { state: CONNECTION.NOT_CONFIGURED, message: NOT_CONNECTED_MESSAGE };
  let lastSyncAt = null;
  let running = null;
  let timer = null;

  async function saveTokens(body) {
    const tokens = tokenConfig(body, config, now());
    config = { ...config, ...tokens };
    await gladys.setConfig(tokens);
  }

  async function accessToken() {
    if (config.manual_access_token) {
      return config.manual_access_token;
    }
    if (!config.oauth_access_token) {
      throw new GreenButtonError('Not connected to the utility.', { authorization: true });
    }
    if (config.oauth_expires_at && now() > config.oauth_expires_at - TOKEN_MARGIN_MS) {
      await saveTokens(await refreshToken(config, fetchImpl));
    }
    return config.oauth_access_token;
  }

  async function readFeed(window) {
    const token = await accessToken();
    try {
      return await fetchFeed(config, token, window, fetchImpl);
    } catch (err) {
      // An access token revoked or expired early: renew it once.
      if (!err.authorization || config.manual_access_token || !config.oauth_refresh_token) {
        throw err;
      }
      logger.info('Access token refused, renewing it');
      await saveTokens(await refreshToken(config, fetchImpl));
      return fetchFeed(config, config.oauth_access_token, window, fetchImpl);
    }
  }

  // Start of the read window, in milliseconds.
  function windowStart(days) {
    const nowMs = now();
    const maxDays = Math.max(config.history_days, SUMMARY_WINDOW_DAYS);
    if (days) {
      return nowMs - Math.min(days, 365) * DAY_MS;
    }
    const seen = store
      .knownMeters()
      .map((id) => store.get(id)?.lastReadingEnd)
      .filter(Number.isFinite);
    if (seen.length === 0) {
      return nowMs - config.history_days * DAY_MS;
    }
    const lastSeenMs = Math.min(...seen) * 1000;
    return Math.max(
      nowMs - maxDays * DAY_MS,
      Math.min(nowMs - SUMMARY_WINDOW_DAYS * DAY_MS, lastSeenMs - REVISION_MS),
    );
  }

  async function publishConsumption(meter, fromMs) {
    const intervals = toConsumptionIntervals(meter, { now: now() }).filter((interval) => {
      const start = interval.starts_at
        ? Date.parse(interval.starts_at)
        : Date.parse(`${interval.date}T00:00:00Z`);
      return start >= fromMs - DAY_MS;
    });
    const featureId = consumptionFeatureId(gladys, meter.id);
    let published = 0;
    for (let i = 0; i < intervals.length; i += MAX_INTERVALS_PER_CALL) {
      try {
        const { count } = await gladys.publishEnergyConsumption(
          featureId,
          intervals.slice(i, i + MAX_INTERVALS_PER_CALL),
        );
        published += count;
      } catch (err) {
        // Deleted between the check and the call: retried once re-created.
        if (err instanceof GladysApiError && err.status === 404) {
          logger.info(`Meter ${meter.id} is not created in Gladys, consumption skipped`);
          return published;
        }
        throw err;
      }
    }
    return published;
  }

  async function fireTriggers(meter, summary) {
    const previous = store.get(meter.id);
    const device = meterExternalIds(gladys, meter.id).device;
    const lastDay = summary.lastDay;

    if (
      previous?.lastReadingEnd &&
      summary.lastReadingEnd &&
      summary.lastReadingEnd > previous.lastReadingEnd
    ) {
      await gladys.publishSceneEvent(SCENE_TRIGGERS.NEW_DATA, {
        device,
        meter_name: meter.name,
        last_reading: new Date(summary.lastReadingEnd * 1000).toISOString(),
        date: lastDay?.date ?? null,
        kwh: lastDay?.kwh ?? null,
        cost: lastDay?.cost ?? null,
      });
    }

    const threshold = config.daily_threshold_kwh;
    if (threshold > 0 && lastDay) {
      // First run: only the last day, never a flood of past alerts.
      const candidates = previous?.lastCheckedDate
        ? summary.days.filter((day) => day.date > previous.lastCheckedDate)
        : [lastDay];
      for (const day of candidates.filter((candidate) => candidate.kwh > threshold)) {
        await gladys.publishSceneEvent(SCENE_TRIGGERS.THRESHOLD, {
          device,
          meter_name: meter.name,
          date: day.date,
          kwh: day.kwh,
          threshold,
        });
      }
    }

    store.set(meter.id, {
      lastReadingEnd: Math.max(previous?.lastReadingEnd ?? 0, summary.lastReadingEnd ?? 0) || null,
      lastCheckedDate: lastDay?.date ?? previous?.lastCheckedDate ?? null,
    });
  }

  async function reportFailure(err) {
    const wasConnected = connection.state === CONNECTION.CONNECTED;
    const message = failureMessage(err);
    connection = { state: CONNECTION.ERROR, message, authorization: err.authorization };
    await gladys.setConnectionStatus(false, message).catch(() => {});
    if (wasConnected) {
      // One event per transition (connected → failing), never one per retry.
      await gladys
        .publishSceneEvent(SCENE_TRIGGERS.CONNECTION_LOST, {
          reason: err.authorization ? 'authorization' : 'service',
          message: message.en,
        })
        .catch((eventErr) => logger.warn(`connection_lost not fired: ${eventErr.message}`));
    }
  }

  async function runSync({ days } = {}) {
    if (!isConfigured(config)) {
      connection = { state: CONNECTION.NOT_CONFIGURED, message: NOT_CONNECTED_MESSAGE };
      await gladys.setConnectionStatus(false, NOT_CONNECTED_MESSAGE);
      onChange();
      return { configured: false, meters: 0, intervals: 0 };
    }
    const fromMs = windowStart(days);
    let parsed;
    try {
      const xml = await readFeed({ from: new Date(fromMs), to: new Date(now()) });
      parsed = parseGreenButtonFeed(xml);
    } catch (err) {
      logger.error(`Synchronization failed: ${err.message}`);
      await reportFailure(err);
      onChange();
      throw err;
    }

    const keepFrom = Math.floor(
      (now() - Math.max(config.history_days, SUMMARY_WINDOW_DAYS, days ?? 0) * DAY_MS) / 1000,
    );
    for (const fresh of parsed) {
      const known = meters.get(fresh.id);
      meters.set(fresh.id, {
        ...fresh,
        // Keep the interval length once known: an incremental window without
        // readings must not turn a 15-minute meter into a daily one.
        intervalLength: fresh.intervalLength ?? known?.intervalLength,
        readings: mergeReadings(known?.readings, fresh.readings, keepFrom),
      });
    }
    await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, [...meters.values()]));

    let intervals = 0;
    for (const meter of meters.values()) {
      const summary = summarizeMeter(meter);
      summaries.set(meter.id, summary);
      if (!isMeterCreated(gladys, meter.id)) {
        continue;
      }
      try {
        intervals += await publishConsumption(meter, fromMs);
        await fireTriggers(meter, summary);
      } catch (err) {
        // One meter refused (rate limit, invalid interval): the others go on,
        // and the next synchronization publishes it again (upsert by instant).
        logger.error(`Meter ${meter.id} not published: ${err.message}`);
      }
    }
    await store.save();

    lastSyncAt = now();
    connection = { state: CONNECTION.CONNECTED, message: null };
    await gladys.setConnectionStatus(true);
    onChange();
    logger.info(`Synchronized ${meters.size} meter(s), ${intervals} interval(s) published`);
    return { configured: true, meters: meters.size, intervals };
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        await service.sync();
      } catch {
        // Already reported (connection status, connection_lost trigger).
      }
      schedule();
    }, config.sync_interval_hours * HOUR_MS);
  }

  const service = {
    get config() {
      return config;
    },

    /**
     * Apply a new configuration. Resolves `true` when a user-facing setting
     * changed (a reason to synchronize again), `false` for a token write.
     */
    setConfig(raw) {
      const next = normalizeConfig(raw);
      const changed = settingsSignature(next) !== settingsSignature(config);
      config = next;
      if (timer) schedule();
      return changed;
    },

    /** One synchronization at a time: a request during a run joins it. */
    sync(options) {
      if (!running) {
        running = runSync(options).finally(() => {
          running = null;
        });
      }
      return running;
    },

    meters() {
      return [...meters.values()];
    },

    summary(meterId) {
      return summaries.get(meterId) ?? null;
    },

    connection() {
      return { ...connection, lastSyncAt };
    },

    authorizeUrl(redirectUri) {
      const state = crypto.randomUUID();
      const url = buildAuthorizeUrl(config, { redirectUri, state });
      for (const [key, expiry] of pendingStates) {
        if (expiry < now()) pendingStates.delete(key);
      }
      pendingStates.set(state, now() + OAUTH_STATE_TTL_MS);
      return url;
    },

    async handleCallback({ code, state, redirectUri }) {
      const expiry = pendingStates.get(state);
      pendingStates.delete(state);
      if (!expiry || expiry < now()) {
        throw new Error('Invalid or expired OAuth state, click "Connect" again.');
      }
      if (!code) {
        throw new Error('The utility did not return an authorization code.');
      }
      await saveTokens(await exchangeCode(config, { code, redirectUri }, fetchImpl));
      connection = { state: CONNECTION.CONNECTED, message: null };
      await gladys.setConnectionStatus(true);
      onChange();
    },

    start() {
      schedule();
    },

    stop() {
      clearTimeout(timer);
      timer = null;
    },
  };
  return service;
}
