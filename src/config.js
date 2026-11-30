// -----------------------------------------------------------------------------
// Integration configuration.
//
// The user fills in the `config_schema` of `gladys-assistant-integration.json`;
// the SDK fetches it (`gladys.getConfig()`) and notifies every change
// (`gladys.onConfigUpdated()`). This module provides the defaults and
// normalizes the received object, so the rest of the code never deals with
// `undefined` or numbers typed as strings.
// -----------------------------------------------------------------------------

// The `default` values MUST match the `config_schema` of the manifest (checked
// by test/manifest.test.js).
export const DEFAULT_CONFIG = {
  // Registration of Gladys at the utility's Data Custodian.
  authorization_url: '',
  token_url: '',
  client_id: '',
  client_secret: '',
  scope: '',
  // Optional: subscription feed URL, when the utility gives it out of band
  // (otherwise the `resourceURI` of the token response is used).
  resource_uri: '',
  // Optional: a token issued by the utility or a Green Button data hub,
  // replacing the "Connect" flow.
  manual_access_token: '',
  // How far back the first synchronization reads, in days.
  history_days: 30,
  // Hours between two synchronizations.
  sync_interval_hours: 6,
  // kWh per day above which `daily_threshold_exceeded` fires (0 = disabled).
  daily_threshold_kwh: 0,

  // OAuth tokens, stored with setConfig OUTSIDE the config_schema: never
  // shown in the UI, never sent through the front.
  oauth_access_token: '',
  oauth_refresh_token: '',
  oauth_expires_at: 0,
  oauth_resource_uri: '',
};

// Keys the integration writes itself: a change of them alone is not a reason
// to synchronize again.
export const TOKEN_KEYS = [
  'oauth_access_token',
  'oauth_refresh_token',
  'oauth_expires_at',
  'oauth_resource_uri',
];

const text = (value) => (typeof value === 'string' ? value.trim() : '');

function bounded(value, fallback, min, max) {
  const number = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, number));
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    authorization_url: text(raw.authorization_url),
    token_url: text(raw.token_url),
    client_id: text(raw.client_id),
    client_secret: text(raw.client_secret),
    scope: text(raw.scope),
    resource_uri: text(raw.resource_uri),
    manual_access_token: text(raw.manual_access_token),
    history_days: Math.round(bounded(raw.history_days, DEFAULT_CONFIG.history_days, 1, 365)),
    sync_interval_hours: bounded(
      raw.sync_interval_hours,
      DEFAULT_CONFIG.sync_interval_hours,
      1,
      24,
    ),
    daily_threshold_kwh: bounded(raw.daily_threshold_kwh, 0, 0, 100000),
    oauth_access_token: text(raw.oauth_access_token),
    oauth_refresh_token: text(raw.oauth_refresh_token),
    oauth_expires_at: bounded(raw.oauth_expires_at, 0, 0, Number.MAX_SAFE_INTEGER),
    oauth_resource_uri: text(raw.oauth_resource_uri),
  };
}

/** Whether the integration has a way to read the data. */
export function isConfigured(config) {
  return Boolean(config.manual_access_token || config.oauth_access_token);
}

/** A signature of the user-facing settings (token writes excluded). */
export function settingsSignature(config) {
  return JSON.stringify(
    Object.keys(DEFAULT_CONFIG)
      .filter((key) => !TOKEN_KEYS.includes(key))
      .map((key) => config[key]),
  );
}
