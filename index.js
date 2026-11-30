// -----------------------------------------------------------------------------
// Entry point of the Green Button Connect integration.
//
// SDK wiring only: the handlers are registered BEFORE connect(), and every
// piece of work lives in src/ (the synchronization in src/sync.js).
//
// Environment variables provided by the Gladys supervisor to the container
// (read by the SDK): GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN,
// GLADYS_INTEGRATION_SELECTOR.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { createGreenButtonService } from './src/sync.js';
import { createStateStore } from './src/state.js';
import { buildDiscoveredDevices, findMeterByDevice } from './src/devices/index.js';
import { ACTIONS } from './src/actions.js';
import { SCENE_ACTIONS } from './src/scenes.js';
import { WIDGETS, refreshWidgets } from './src/widgets.js';

const gladys = new GladysIntegration();
const store = createStateStore();
const service = createGreenButtonService({
  gladys,
  store,
  onChange: () => refreshWidgets(gladys),
});

// A synchronization error is already reported (connection status, the
// `connection_lost` trigger): background runs only log it.
const syncInBackground = (options) =>
  service.sync(options).catch((err) => logger.warn(`Synchronization failed: ${err.message}`));

// --- Discovery: the meters found at the last synchronization ----------------
gladys.onScanRequest(async () => {
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, service.meters()));
  syncInBackground();
});

// --- A meter was added: publish its history ----------------------------------
gladys.onDeviceCreated(async (device) => {
  if (findMeterByDevice(gladys, service.meters(), device.external_id)) {
    logger.info(`Meter created: ${device.external_id}, publishing its history`);
    syncInBackground({ days: service.config.history_days });
  }
});

// --- OAuth 2.0 "Connect" button (Green Button Connect My Data) ---------------
gladys.onOAuthAuthorizeUrl(async (_key, redirectUri) => service.authorizeUrl(redirectUri));

gladys.onOAuthCallback(async (_key, { code, state, redirectUri }) => {
  await service.handleCallback({ code, state, redirectUri });
  // The first synchronization reads the whole history: do not hold the ack.
  syncInBackground({ days: service.config.history_days });
});

// --- Manifest actions (Configuration screen) ---------------------------------
for (const [key, handler] of Object.entries(ACTIONS)) {
  gladys.onAction(key, (fields) => handler(gladys, { fields, service }));
}

// --- Scene actions -----------------------------------------------------------
// Scene TRIGGERS need no handler: src/sync.js fires them.
for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
  gladys.onSceneAction(key, (fields) => handler(gladys, { fields, service }));
}

// --- Dashboard widgets -------------------------------------------------------
for (const [key, widget] of Object.entries(WIDGETS)) {
  gladys.onWidgetGet(key, (request) => widget.get(gladys, { ...request, service }));
  gladys.onWidgetAction(key, (actionKey, params, { settings }) =>
    widget.action(gladys, { actionKey, params, settings, service }),
  );
}

// --- Configuration updated by the user ---------------------------------------
gladys.onConfigUpdated(async (newConfig) => {
  // The integration's own token writes come back here too: synchronize only
  // when a user-facing setting changed.
  if (service.setConfig(newConfig)) {
    logger.info('Configuration updated, synchronizing');
    syncInBackground();
  }
});

// --- Connection lifecycle ----------------------------------------------------
gladys.on('connected', async () => {
  try {
    service.setConfig(await gladys.getConfig());
    service.start();
    syncInBackground();
  } catch (err) {
    logger.error('Post-connection initialization failed', err);
    await gladys
      .setConnectionStatus(false, {
        en: 'Initialization failed, check the integration logs.',
        fr: 'L’initialisation a échoué, consultez les logs de l’intégration.',
        de: 'Die Initialisierung ist fehlgeschlagen, prüfen Sie die Logs der Integration.',
        es: 'La inicialización falló, consulte los registros de la integración.',
      })
      .catch(() => {});
  }
});

gladys.on('disconnected', () => {
  service.stop();
});

gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  service.stop();
});

logger.info('Starting the Green Button Connect integration...');
// Once, before the first synchronization: a reconnection keeps the memory.
await store.load();
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
