/**
 * The AI spending limits' rule both sides apply (#2930).
 *
 * `SPENDING_LIMIT_MAX_USD` is the largest limit, per day or per month, an
 * admin may set: the request schema refuses a larger one
 * (`aiSpendingLimitsBodySchema`), and the AI Settings page's card says so
 * under the field before it is sent (`AISpendingLimitsCard`).
 */

export const SPENDING_LIMIT_MAX_USD = 1_000_000;
