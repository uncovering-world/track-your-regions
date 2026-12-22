import { namesOperator, siteIssues, type SiteEnv } from './site.js';
import { isUsableContact } from './userAgent.js';
import {
  isOsmReaderName, OSM_READER_NAMES, OSM_READER_VARIABLE, UNSET_OSM_READER,
} from '../services/sync/osm/readerChoice.js';

export interface RawEnv extends SiteEnv {
  NODE_ENV?: string;
  JWT_SECRET?: string;
  DB_PASSWORD?: string;
  ADMIN_EMAIL?: string;
  FRONTEND_URL?: string;
  USER_AGENT_CONTACT?: string;
  OSM_READER?: string;
  SMTP_HOST?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
}

/**
 * 'always'     — an insecure VALUE that should warn in dev and block prod boot.
 * 'production' — config REQUIRED in production but legitimately absent in dev
 *                (so it must NOT produce dev noise, e.g. ADMIN_EMAIL, https URL).
 */
export type IssueScope = 'always' | 'production';

export interface EnvIssue {
  key: string;
  message: string;
  scope: IssueScope;
}

/** Known placeholder secrets that must never be used as a real signing key. */
const KNOWN_DEFAULT_SECRETS = new Set(['dev-secret-change-in-production']);

/** Fail-closed: an unset NODE_ENV is treated as production for guard purposes. */
export function isProductionMode(nodeEnv: string | undefined): boolean {
  return nodeEnv !== 'development' && nodeEnv !== 'test';
}

export function collectEnvIssues(env: RawEnv): EnvIssue[] {
  const issues: EnvIssue[] = [];
  const secret = (env.JWT_SECRET ?? '').trim();
  if (KNOWN_DEFAULT_SECRETS.has(secret) || secret.length < 32) {
    issues.push({ key: 'JWT_SECRET', message: 'must be a non-default value of at least 32 characters', scope: 'always' });
  }
  if ((env.DB_PASSWORD ?? '') === 'postgres') {
    issues.push({ key: 'DB_PASSWORD', message: 'must not be the default "postgres"', scope: 'always' });
  }
  if (!env.ADMIN_EMAIL) {
    issues.push({ key: 'ADMIN_EMAIL', message: 'must be set in production so the first admin can be bootstrapped', scope: 'production' });
  }
  if (!(env.FRONTEND_URL ?? '').toLowerCase().startsWith('https://')) {
    issues.push({ key: 'FRONTEND_URL', message: 'must use https:// in production', scope: 'production' });
  }
  // Without SMTP the verification email falls back to the console, which
  // prints the address and the link with its one-time token: a personal
  // contact and a secret in the log (SECURITY.md § Data Classification). That
  // is the developer's mailbox, never production's, and a production server
  // without SMTP could not verify anyone, so it does not start. Refused here
  // rather than at the send, where a failure only some registrations reach
  // would tell an existing address from a new one.
  if (!(env.SMTP_HOST ?? '').trim() || !(env.SMTP_USER ?? '').trim() || !(env.SMTP_PASS ?? '').trim()) {
    issues.push({ key: 'SMTP_HOST, SMTP_USER, SMTP_PASS', message: 'must be set in production so verification emails are sent rather than printed', scope: 'production' });
  }
  // Only when it says something: the built-in default is a contact that
  // answers, and an instance that overrides it publishes the new value to
  // Wikimedia, Nominatim and UNESCO alike. A value none of them could act on
  // tells them nothing, which is the state their policies allow them to block
  // for, and one carrying a character no header may hold is worse still — it
  // makes every outbound `fetch` throw at header construction, far from here
  // (#864). `isUsableContact` is that rule, asked where the header is built
  // rather than spelled again here. Blank is not such a value —
  // `docker-compose.yml` passes every optional variable as `${VAR:-}`, so an
  // unset one arrives empty and the header falls back to the built-in contact.
  const contact = (env.USER_AGENT_CONTACT ?? '').trim();
  if (contact !== '' && !isUsableContact(contact)) {
    issues.push({
      key: 'USER_AGENT_CONTACT',
      message:
        'must be a contact a stranger can act on and a header may carry: a website, an email address, or a wiki user — printable Latin-1 only',
      scope: 'always',
    });
  }
  // The door a run reads OpenStreetMap through, by name. Blank is the layer
  // while a fresh one is in place and the mirror otherwise; a name the
  // catalogue does not have is refused here and again where the door is built
  // (`parseOsmReaderName`), so an operator who mistyped it in the middle of an
  // outage learns at boot rather than from a run that then failed on the
  // mirror. The rule is the reader module's; this only asks it.
  const reader = (env.OSM_READER ?? '').trim();
  if (reader !== '' && !isOsmReaderName(reader)) {
    issues.push({
      key: OSM_READER_VARIABLE,
      message: `must be one of ${OSM_READER_NAMES.join(', ')}, or ${UNSET_OSM_READER}`,
      scope: 'always',
    });
  }
  // The operator's details and the host's log retention, shown to every visitor
  // (`site.ts`, which holds the rules). Unset is no issue: `validateEnv` warns.
  issues.push(...siteIssues(env).map(issue => ({ ...issue, scope: 'always' as const })));
  return issues;
}

/** Said once at the startup of a production server no visitor can tell the operator of (#1177). */
const NO_OPERATOR = '⚠️  OPERATOR_NAME and OPERATOR_EMAIL are unset, so the site shows no legal notice and its privacy page no contact. '
  + 'A public deployment usually needs both: some countries require an operator to publish a name and a postal address (OPERATOR_ADDRESS).';

/**
 * Throws in production when ANY issue exists. In development, warns only about
 * 'always'-scope issues (insecure values actually present); 'production'-scope
 * requirements are legitimately absent in dev and must not create noise. A
 * production server that starts without naming its operator is told so once.
 */
export function validateEnv(env: RawEnv, logger: { warn: (m: string) => void } = console): void {
  const issues = collectEnvIssues(env);
  if (issues.length === 0) {
    if (isProductionMode(env.NODE_ENV) && !namesOperator(env)) logger.warn(NO_OPERATOR);
    return;
  }
  const fmt = (list: EnvIssue[]) => list.map(i => `  - ${i.key}: ${i.message}`).join('\n');
  if (isProductionMode(env.NODE_ENV)) {
    throw new Error(`Refusing to start: insecure configuration detected:\n${fmt(issues)}`);
  }
  const devIssues = issues.filter(i => i.scope === 'always');
  if (devIssues.length === 0) return;
  logger.warn(`⚠️  Insecure configuration (allowed in dev, would FAIL in production):\n${fmt(devIssues)}`);
}
