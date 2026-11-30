// -----------------------------------------------------------------------------
// Green Button Connect My Data client (OAuth 2.0 + ESPI REST).
//
// Every utility runs its own "Data Custodian": the user registers Gladys as a
// third party there (client id, client secret, scope), then authorizes it with
// the standard authorization-code flow. The token response carries the
// `resourceURI` of the subscription; GET on it, with a bearer token, returns
// the Atom feed read by src/espi.js.
//
// `fetch` is injected so the tests never touch the network. Tokens never
// reach the logs nor the error messages.
// -----------------------------------------------------------------------------

const REQUEST_TIMEOUT_MS = 60 * 1000;

export class GreenButtonError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, authorization?: boolean }} [details]
   *   `authorization`: the utility refused the credentials (reconnect needed).
   */
  constructor(message, { status, authorization = false } = {}) {
    super(message);
    this.name = 'GreenButtonError';
    this.status = status;
    this.authorization = authorization;
  }
}

function basicAuth(clientId, clientSecret) {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
}

/**
 * Authorization URL of the utility, for the "Connect" button.
 * @param {object} config normalized config
 * @param {{ redirectUri: string, state: string }} params
 */
export function buildAuthorizeUrl(config, { redirectUri, state }) {
  if (!config.authorization_url || !config.client_id) {
    throw new GreenButtonError(
      'Fill in the authorization URL and the client ID of your utility, then save, before connecting.',
    );
  }
  let url;
  try {
    url = new URL(config.authorization_url);
  } catch {
    throw new GreenButtonError('The authorization URL is not a valid URL.');
  }
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.client_id);
  if (redirectUri) url.searchParams.set('redirect_uri', redirectUri);
  if (config.scope) url.searchParams.set('scope', config.scope);
  url.searchParams.set('state', state);
  return url.toString();
}

async function requestToken(config, form, fetchImpl) {
  if (!config.token_url || !config.client_id) {
    throw new GreenButtonError('Fill in the token URL and the client ID of your utility.');
  }
  let response;
  try {
    response = await fetchImpl(config.token_url, {
      method: 'POST',
      headers: {
        Authorization: basicAuth(config.client_id, config.client_secret ?? ''),
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new GreenButtonError(`The utility token endpoint is unreachable (${err.message}).`);
  }
  if (!response.ok) {
    // 400 invalid_grant / 401 invalid_client: the user must reconnect.
    throw new GreenButtonError(`The utility refused the authorization (HTTP ${response.status}).`, {
      status: response.status,
      authorization: response.status === 400 || response.status === 401,
    });
  }
  const body = await response.json();
  if (!body?.access_token) {
    throw new GreenButtonError('The utility answered without an access token.', {
      authorization: true,
    });
  }
  return body;
}

/**
 * The config keys to store (outside the config_schema) from a token response.
 * A refresh response may omit the refresh token or the resource URI: keep the
 * previous ones.
 */
export function tokenConfig(body, previous = {}, now = Date.now()) {
  const expiresIn = Number(body.expires_in);
  return {
    oauth_access_token: body.access_token,
    oauth_refresh_token: body.refresh_token ?? previous.oauth_refresh_token ?? '',
    oauth_expires_at: Number.isFinite(expiresIn) && expiresIn > 0 ? now + expiresIn * 1000 : 0,
    oauth_resource_uri: body.resourceURI ?? body.resource_uri ?? previous.oauth_resource_uri ?? '',
  };
}

/** Exchange the authorization code of the callback for tokens. */
export async function exchangeCode(config, { code, redirectUri }, fetchImpl = globalThis.fetch) {
  const form = { grant_type: 'authorization_code', code };
  if (redirectUri) form.redirect_uri = redirectUri;
  return requestToken(config, form, fetchImpl);
}

/** Renew the access token with the refresh token. */
export async function refreshToken(config, fetchImpl = globalThis.fetch) {
  if (!config.oauth_refresh_token) {
    throw new GreenButtonError('The authorization expired: connect the integration again.', {
      authorization: true,
    });
  }
  return requestToken(
    config,
    { grant_type: 'refresh_token', refresh_token: config.oauth_refresh_token },
    fetchImpl,
  );
}

/** The subscription feed to read: the manual URI wins over the OAuth one. */
export function resourceUri(config) {
  return config.resource_uri || config.oauth_resource_uri || '';
}

/**
 * GET the subscription feed, restricted to the entries published in the
 * window (ESPI `published-min` / `published-max`).
 * @returns {Promise<string>} the Atom XML
 */
export async function fetchFeed(
  config,
  accessToken,
  { from, to } = {},
  fetchImpl = globalThis.fetch,
) {
  const uri = resourceUri(config);
  if (!uri) {
    throw new GreenButtonError(
      'No subscription URL: connect the integration, or fill in the resource URL.',
    );
  }
  let url;
  try {
    url = new URL(uri);
  } catch {
    throw new GreenButtonError('The resource URL is not a valid URL.');
  }
  // ESPI dates: RFC 3339 without milliseconds.
  const stamp = (date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');
  if (from) url.searchParams.set('published-min', stamp(from));
  if (to) url.searchParams.set('published-max', stamp(to));

  let response;
  try {
    response = await fetchImpl(url.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/atom+xml, application/xml',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new GreenButtonError(`The utility data server is unreachable (${err.message}).`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new GreenButtonError(`The utility refused the access token (HTTP ${response.status}).`, {
      status: response.status,
      authorization: true,
    });
  }
  if (!response.ok) {
    throw new GreenButtonError(`The utility data server answered HTTP ${response.status}.`, {
      status: response.status,
    });
  }
  return response.text();
}
