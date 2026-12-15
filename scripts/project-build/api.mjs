/**
 * The admin API as a build drives it (#2076, ADR-0257): the same endpoints the
 * admin panel calls, with an access token of the build's own account.
 *
 * Every call is one of `OPERATIONS`, named by its method and its path as the
 * OpenAPI document spells it (`packages/shared/src/openapi.generated.json`),
 * which the spec beside this file holds them to, so an endpoint renamed in the
 * backend fails the spec rather than a build hours in. The token is minted in
 * the backend's container (`mintToken`) and lives 15 minutes; a new one is
 * minted after `TOKEN_REFRESH_MS`, and once more when the server answers 401.
 * It is kept in memory only.
 */

/** Every operation a build calls: [method, path with `{param}`s]. */
export const OPERATIONS = {
  health: ['get', '/health'],
  sources: ['get', '/api/admin/sync/sources'],
  setGate: ['put', '/api/admin/sync/sources/{sourceId}/curation-gate'],
  setReader: ['put', '/api/admin/sync/sources/{sourceId}/wikidata-reader'],
  startSync: ['post', '/api/admin/sync/sources/{sourceId}/start'],
  syncStatus: ['get', '/api/admin/sync/sources/{sourceId}/status'],
  fixImages: ['post', '/api/admin/sync/sources/{sourceId}/fix-images'],
  findComponentItems: ['post', '/api/admin/sync/sources/{sourceId}/find-component-items'],
  dumps: ['get', '/api/admin/dumps'],
  keepDump: ['post', '/api/admin/dumps/{dump}/keep'],
  cancelDump: ['post', '/api/admin/dumps/{dump}/cancel'],
  setSchedule: ['put', '/api/admin/dumps/{dump}/schedule'],
  baseLayerImport: ['post', '/api/admin/wv-import/base-layer'],
  importStatus: ['get', '/api/admin/wv-import/import/status'],
  computeGeometries: ['post', '/api/world-views/{worldViewId}/compute-geometries'],
  computationStatus: ['get', '/api/world-views/{worldViewId}/compute-geometries/status'],
  geometryStatus: ['get', '/api/world-views/{worldViewId}/display-geometry-status'],
};

/** A new token after ten of its fifteen minutes. */
export const TOKEN_REFRESH_MS = 10 * 60 * 1000;

/** An answer of the API other than a success, with its status and the server's message. */
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** `path` with each `{param}` replaced by the value `params` gives it. */
export function fillPath(path, params = {}) {
  return path.replace(/\{(\w+)\}/g, (_, name) => {
    if (params[name] === undefined) throw new Error(`${path} needs ${name}`);
    return encodeURIComponent(String(params[name]));
  });
}

export class AdminApi {
  /**
   * @param {object} options
   * @param {string} options.base the backend's origin, e.g. http://localhost:5401
   * @param {() => Promise<string>} options.mintToken a fresh access token of the build's account
   */
  constructor({ base, mintToken, fetchImpl = fetch, now = Date.now, sleep = null }) {
    this.base = base;
    this.mintToken = mintToken;
    this.fetch = fetchImpl;
    this.now = now;
    this.sleep = sleep;
    this.token = null;
    this.mintedAt = 0;
  }

  async bearer(fresh) {
    if (fresh || !this.token || this.now() - this.mintedAt >= TOKEN_REFRESH_MS) {
      this.token = await this.mintToken();
      this.mintedAt = this.now();
    }
    return this.token;
  }

  /** Call the operation `name` and answer its JSON body; throws `ApiError` on any status but 2xx. */
  async call(name, { params, body, query } = {}) {
    const [method, path] = OPERATIONS[name];
    const url = new URL(fillPath(path, params), this.base);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, String(value));
    const send = async (fresh) => this.fetch(url, {
      method: method.toUpperCase(),
      headers: {
        Authorization: `Bearer ${await this.bearer(fresh)}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let response = await send(false);
    if (response.status === 401) response = await send(true);
    // The expensive admin actions allow five a minute: a quick rerun may meet the limit, and waits it out once.
    if (response.status === 429 && this.sleep) {
      await this.sleep(1000 * (Number(response.headers.get('retry-after')) || 60));
      response = await send(false);
    }
    const text = await response.text();
    const json = parsed(text);
    if (!response.ok) throw new ApiError(response.status, `${method.toUpperCase()} ${url.pathname}: ${response.status} ${json?.error ?? text.slice(0, 200)}`);
    return json;
  }
}

function parsed(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/**
 * Wait until the backend at `base` answers its health check, asking every
 * `everyMs` for `attempts` tries; throws once they are spent. The check needs
 * no session, so none is minted for it.
 */
export async function waitForHealth({ base, fetchImpl = fetch, sleep, everyMs = 2000, attempts = 90 }) {
  const url = new URL(OPERATIONS.health[1], base);
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      if ((await fetchImpl(url)).ok) return;
    } catch {
      // Not listening yet: asked again below.
    }
    await sleep(everyMs);
  }
  throw new Error(`The backend at ${url.origin} did not answer its health check in ${Math.round((everyMs * attempts) / 1000)} s; docker compose logs backend says why.`);
}
