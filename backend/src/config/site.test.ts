/**
 * The deployment's own details (#1177): what `GET /api/site` answers of the
 * settings, and which values of them the startup refuses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answer, routeAt } from '../api/routeTesting.js';
import { siteRoutes } from '../routes/siteRoutes.js';
import { siteDetails, siteIssues } from './site.js';
import { collectEnvIssues, validateEnv } from './validateEnv.js';

const SET = {
  OPERATOR_NAME: 'Example Travellers', OPERATOR_ADDRESS: '1 Example Street, 12345 Exampletown',
  OPERATOR_EMAIL: 'contact@example.org', HOST_LOG_DAYS: '14',
};
const UNSET = { OPERATOR_NAME: '', OPERATOR_ADDRESS: '', OPERATOR_EMAIL: '', HOST_LOG_DAYS: '' };
const NOTHING = { operatorName: null, operatorAddress: null, operatorEmail: null, hostLogDays: null };
const production = {
  NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), DB_PASSWORD: 's3cret', ADMIN_EMAIL: 'a@b.com',
  FRONTEND_URL: 'https://app.example', SMTP_HOST: 'smtp.example', SMTP_USER: 'mailer', SMTP_PASS: 'm4il',
};

describe('GET /api/site', () => {
  beforeEach(() => { for (const [key, value] of Object.entries(SET)) vi.stubEnv(key, value); });
  afterEach(() => { vi.unstubAllEnvs(); });

  const read = async () => {
    const json = vi.fn();
    await answer(routeAt(siteRoutes, '/'), {}, { json });
    return json.mock.calls[0][0] as unknown;
  };

  it('answers the four settings and nothing else of the environment', async () => {
    vi.stubEnv('JWT_SECRET', 'never-to-be-answered');
    expect(await read()).toEqual({
      operatorName: 'Example Travellers', operatorAddress: '1 Example Street, 12345 Exampletown',
      operatorEmail: 'contact@example.org', hostLogDays: 14,
    });
  });

  it('answers null for each one a deployment leaves empty', async () => {
    for (const [key, value] of Object.entries(UNSET)) vi.stubEnv(key, value);
    expect(await read()).toEqual(NOTHING);
  });
});

describe('the rules of the settings', () => {
  it('takes each unset, and takes them all set', () => {
    expect(siteIssues({})).toEqual([]);
    expect(siteIssues({ ...UNSET, OPERATOR_NAME: '   ' })).toEqual([]);
    expect(siteIssues(SET)).toEqual([]);
  });

  it('holds the email to one address, and answers none where it is not', () => {
    for (const OPERATOR_EMAIL of ['Example Travellers', 'a@b', 'a@example.org, b@example.org', 'a@example.org?bcc=x@example.org', 'https://example.org', 'javascript:alert(1)@example.org']) {
      expect(siteIssues({ ...SET, OPERATOR_EMAIL }).map(i => i.key), OPERATOR_EMAIL).toEqual(['OPERATOR_EMAIL']);
      expect(siteDetails({ ...SET, OPERATOR_EMAIL }).operatorEmail).toBeNull();
    }
  });

  it('holds the log retention to a whole number of days, 0 for a host that keeps none', () => {
    expect(['0', '9999', '00014'].map(HOST_LOG_DAYS => siteDetails({ HOST_LOG_DAYS }).hostLogDays)).toEqual([0, 9999, 14]);
    for (const HOST_LOG_DAYS of ['two weeks', '14 days', '1.5', '-1', '1e3', '0x10', '10000']) {
      expect(siteIssues({ ...SET, HOST_LOG_DAYS }).map(i => i.key), HOST_LOG_DAYS).toEqual(['HOST_LOG_DAYS']);
      expect(siteDetails({ HOST_LOG_DAYS }).hostLogDays).toBeNull();
    }
  });

  it('refuses an address with no name beside it', () => {
    const nameless = { ...SET, OPERATOR_NAME: '' };
    expect(siteIssues(nameless).map(i => i.key)).toEqual(['OPERATOR_ADDRESS']);
    expect(siteDetails(nameless).operatorAddress).toBeNull();
  });
});

describe('the startup', () => {
  const startedWith = (env: object) => {
    const warn = vi.fn();
    validateEnv({ ...production, ...env }, { warn });
    return warn.mock.calls.map(([line]) => line as string);
  };

  it('stops a production server on a bad value, and only warns in development', () => {
    const bad = { ...SET, HOST_LOG_DAYS: 'two weeks' };
    expect(() => startedWith(bad)).toThrow(/HOST_LOG_DAYS/);
    expect(collectEnvIssues({ ...production, ...bad })).toEqual([expect.objectContaining({ key: 'HOST_LOG_DAYS', scope: 'always' })]);
    expect(startedWith({ ...bad, NODE_ENV: 'development' }).join()).toContain('HOST_LOG_DAYS');
  });

  it('says once in production that nobody is named, and nothing once a name or an email is', () => {
    expect(startedWith(UNSET)).toEqual([expect.stringContaining('OPERATOR_NAME')]);
    expect(startedWith({ OPERATOR_NAME: 'Example Travellers' })).toEqual([]);
    expect(startedWith({ OPERATOR_EMAIL: 'contact@example.org' })).toEqual([]);
    expect(startedWith(SET)).toEqual([]);
  });

  it('says nothing of it in development', () => {
    expect(startedWith({ ...UNSET, NODE_ENV: 'development', JWT_SECRET: production.JWT_SECRET }).join()).not.toContain('OPERATOR_NAME');
  });
});
