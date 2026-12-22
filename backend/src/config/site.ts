/**
 * Who runs this deployment and how long its host keeps a request log (#1177).
 *
 * Anyone may run this product, so the repository names nobody: these are the
 * deployment's settings, answered by `GET /api/site` and shown on the privacy
 * page and the legal notice. Each rule is asked here, by the read and by
 * `validateEnv` alike, so a value the startup refuses in production is one the
 * read does not answer in development either.
 */

import { z } from 'zod/v4';
import type { SiteDetails } from '../api/responses/site.js';

export interface SiteEnv {
  OPERATOR_NAME?: string;
  OPERATOR_ADDRESS?: string;
  OPERATOR_EMAIL?: string;
  HOST_LOG_DAYS?: string;
}

/** What is wrong with one of the settings, as `validateEnv` reports it. */
export interface SiteIssue {
  key: keyof SiteEnv;
  message: string;
}

const Email = z.email();
/** Some 27 years. */
const MOST_DAYS = 9999;

/** A whole number of days in digits, 0 for a host that keeps no log; null for anything else. */
const wholeDays = (value: string): number | null => (/^\d+$/.test(value) && Number(value) <= MOST_DAYS ? Number(value) : null);

/** A setting with nothing in it is unset: `docker-compose.yml` passes each as `${VAR:-}`. */
const set = (value: string | undefined): string | null => (value ?? '').trim() || null;

/** The settings as the pages show them: null for one that is unset, or that its rule refuses. */
export function siteDetails(env: SiteEnv): SiteDetails {
  const name = set(env.OPERATOR_NAME);
  const email = set(env.OPERATOR_EMAIL);
  const days = set(env.HOST_LOG_DAYS);
  return {
    operatorName: name,
    operatorAddress: name && set(env.OPERATOR_ADDRESS),
    operatorEmail: email && Email.safeParse(email).success ? email : null,
    hostLogDays: days === null ? null : wholeDays(days),
  };
}

/** Every setting that says something its rule refuses. */
export function siteIssues(env: SiteEnv): SiteIssue[] {
  const read = siteDetails(env);
  const issues: SiteIssue[] = [];
  if (set(env.OPERATOR_ADDRESS) && !read.operatorName) {
    issues.push({ key: 'OPERATOR_ADDRESS', message: 'must come with OPERATOR_NAME: an address with no name is nobody\'s' });
  }
  if (set(env.OPERATOR_EMAIL) && !read.operatorEmail) {
    issues.push({ key: 'OPERATOR_EMAIL', message: 'must be one email address, such as contact@example.org' });
  }
  if (set(env.HOST_LOG_DAYS) && read.hostLogDays === null) {
    issues.push({ key: 'HOST_LOG_DAYS', message: `must be a whole number of days up to ${MOST_DAYS}, 0 where the host keeps no log` });
  }
  return issues;
}

/** Whether a visitor can tell who runs the site, or how to reach them. */
export const namesOperator = (env: SiteEnv): boolean => {
  const { operatorName, operatorEmail } = siteDetails(env);
  return operatorName !== null || operatorEmail !== null;
};
