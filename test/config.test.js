import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, isConfigured, normalizeConfig, settingsSignature } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig trims the text fields typed in a form', () => {
  const config = normalizeConfig({ client_id: '  gladys ', token_url: ' https://t ' });
  assert.equal(config.client_id, 'gladys');
  assert.equal(config.token_url, 'https://t');
});

test('normalizeConfig coerces and bounds the numbers', () => {
  const config = normalizeConfig({ history_days: '90', sync_interval_hours: '0.2' });
  assert.equal(config.history_days, 90);
  assert.equal(config.sync_interval_hours, 1, 'one hour minimum');
  assert.equal(normalizeConfig({ history_days: 5000 }).history_days, 365);
  assert.equal(normalizeConfig({ history_days: '' }).history_days, DEFAULT_CONFIG.history_days);
  assert.equal(normalizeConfig({ daily_threshold_kwh: 'abc' }).daily_threshold_kwh, 0);
});

test('the integration is configured with a token, from the Connect flow or by hand', () => {
  assert.equal(isConfigured(normalizeConfig()), false);
  assert.equal(isConfigured(normalizeConfig({ manual_access_token: 't' })), true);
  assert.equal(isConfigured(normalizeConfig({ oauth_access_token: 't' })), true);
});

test('the settings signature ignores the tokens the integration writes', () => {
  const base = normalizeConfig({ client_id: 'a' });
  assert.equal(
    settingsSignature(base),
    settingsSignature(normalizeConfig({ client_id: 'a', oauth_access_token: 'new' })),
  );
  assert.notEqual(settingsSignature(base), settingsSignature(normalizeConfig({ client_id: 'b' })));
});
