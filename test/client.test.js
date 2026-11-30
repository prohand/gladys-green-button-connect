import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthorizeUrl,
  exchangeCode,
  fetchFeed,
  refreshToken,
  resourceUri,
  tokenConfig,
} from '../src/client.js';
import { normalizeConfig } from '../src/config.js';
import { fakeFetch } from './helpers.js';

const config = normalizeConfig({
  authorization_url: 'https://utility.example/oauth/authorize?portal=1',
  token_url: 'https://utility.example/oauth/token',
  client_id: 'gladys',
  client_secret: 's3cret',
  scope: 'FB=1_3_4_5_13_14_39;IntervalDuration=3600',
  oauth_refresh_token: 'refresh-1',
  oauth_resource_uri: 'https://utility.example/espi/1_1/resource/Batch/Subscription/5',
});

test('the authorization URL carries the OAuth parameters and keeps the existing ones', () => {
  const url = new URL(
    buildAuthorizeUrl(config, { redirectUri: 'https://gladys.local/cb', state: 'st' }),
  );
  assert.equal(url.searchParams.get('portal'), '1');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('client_id'), 'gladys');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://gladys.local/cb');
  assert.equal(url.searchParams.get('scope'), 'FB=1_3_4_5_13_14_39;IntervalDuration=3600');
  assert.equal(url.searchParams.get('state'), 'st');
});

test('connecting without the registration fields says what is missing', () => {
  assert.throws(() => buildAuthorizeUrl(normalizeConfig(), { state: 's' }), /client ID/);
  assert.throws(
    () => buildAuthorizeUrl(normalizeConfig({ authorization_url: 'nope', client_id: 'x' }), {}),
    /not a valid URL/,
  );
});

test('the code is exchanged with HTTP basic client authentication', async () => {
  const fetch = fakeFetch(() => ({
    json: { access_token: 'a', refresh_token: 'r', expires_in: 3600, resourceURI: 'https://r' },
  }));
  const body = await exchangeCode(config, { code: 'c0de', redirectUri: 'https://cb' }, fetch);
  assert.equal(body.access_token, 'a');
  const [{ url, init }] = fetch.calls;
  assert.equal(url, 'https://utility.example/oauth/token');
  assert.equal(init.method, 'POST');
  assert.equal(
    init.headers.Authorization,
    `Basic ${Buffer.from('gladys:s3cret').toString('base64')}`,
  );
  const form = new URLSearchParams(init.body);
  assert.equal(form.get('grant_type'), 'authorization_code');
  assert.equal(form.get('code'), 'c0de');
  assert.equal(form.get('redirect_uri'), 'https://cb');
});

test('a refused refresh is an authorization error', async () => {
  const fetch = fakeFetch(() => ({ status: 400, json: { error: 'invalid_grant' } }));
  await assert.rejects(refreshToken(config, fetch), (err) => err.authorization === true);
  assert.equal(new URLSearchParams(fetch.calls[0].init.body).get('refresh_token'), 'refresh-1');
  await assert.rejects(
    refreshToken(normalizeConfig(), fetch),
    (err) => err.authorization === true && /connect the integration again/.test(err.message),
  );
});

test('the stored tokens keep what a refresh response omits', () => {
  const previous = { oauth_refresh_token: 'old', oauth_resource_uri: 'https://old' };
  assert.deepEqual(tokenConfig({ access_token: 'new', expires_in: 60 }, previous, 1000), {
    oauth_access_token: 'new',
    oauth_refresh_token: 'old',
    oauth_expires_at: 61000,
    oauth_resource_uri: 'https://old',
  });
});

test('the feed is read with a bearer token over the published window', async () => {
  const fetch = fakeFetch(() => ({ text: '<feed/>' }));
  const xml = await fetchFeed(
    config,
    'tok',
    { from: new Date('2026-11-01T00:00:00.123Z'), to: new Date('2026-11-30T00:00:00Z') },
    fetch,
  );
  assert.equal(xml, '<feed/>');
  const url = new URL(fetch.calls[0].url);
  assert.equal(url.pathname, '/espi/1_1/resource/Batch/Subscription/5');
  assert.equal(url.searchParams.get('published-min'), '2026-11-01T00:00:00Z');
  assert.equal(url.searchParams.get('published-max'), '2026-11-30T00:00:00Z');
  assert.equal(fetch.calls[0].init.headers.Authorization, 'Bearer tok');
});

test('the manual subscription URL wins over the one of the token response', () => {
  assert.equal(resourceUri({ ...config, resource_uri: 'https://manual' }), 'https://manual');
  assert.equal(resourceUri(config), config.oauth_resource_uri);
});

test('a 401 on the feed is an authorization error, a 503 is not', async () => {
  await assert.rejects(
    fetchFeed(
      config,
      't',
      {},
      fakeFetch(() => ({ status: 401 })),
    ),
    (err) => err.authorization === true && err.status === 401,
  );
  await assert.rejects(
    fetchFeed(
      config,
      't',
      {},
      fakeFetch(() => ({ status: 503 })),
    ),
    (err) => err.authorization === false && err.status === 503,
  );
  await assert.rejects(
    fetchFeed(
      config,
      't',
      {},
      fakeFetch(() => {
        throw new Error('ECONNRESET');
      }),
    ),
    /unreachable \(ECONNRESET\)/,
  );
  await assert.rejects(
    fetchFeed(
      normalizeConfig(),
      't',
      {},
      fakeFetch(() => ({})),
    ),
    /No subscription URL/,
  );
});

test('error messages never carry the tokens', async () => {
  const secretConfig = { ...config, oauth_refresh_token: 'super-secret-refresh' };
  const err = await refreshToken(
    secretConfig,
    fakeFetch(() => ({ status: 401 })),
  ).catch((e) => e);
  assert.ok(!err.message.includes('super-secret-refresh'));
  assert.ok(!err.message.includes('s3cret'));
});
