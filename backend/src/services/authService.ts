import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import type { PoolClient } from 'pg';
import { inTransaction, pool } from '../db/index.js';
import type { PublicUser } from '../api/responses/auth.js';
import type { User, JWTPayload, AuthTokens, UserRole, AuthProvider } from '../types/auth.js';
import { userAgent } from '../config/userAgent.js';
import { ANSWER_MEGABYTES, readTextAnswer } from './outsideAnswer.js';
import { isReadOnlyPreview } from '../config/previewMode.js';

// =============================================================================
// Configuration
// =============================================================================

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production';
const JWT_ISSUER = 'track-your-regions';
const JWT_AUDIENCE = 'track-your-regions-app';
/** How long an access token lives. */
export const ACCESS_TOKEN_MINUTES = 15;
export const REFRESH_TOKEN_EXPIRY_DAYS = 7;

// =============================================================================
// Password Hashing (passwordHash.ts, ADR-0215)
// =============================================================================

export { hashPassword, needsRehash, verifyPassword } from './passwordHash.js';

// =============================================================================
// Token Hashing (for the tokens stored in DB)
// =============================================================================

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateRefreshToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

// =============================================================================
// JWT Generation
// =============================================================================

/** Now, in the seconds a JWT counts time by. */
const nowInSeconds = (): number => Date.now() / 1000;

/**
 * `signedInAt`, in a JWT's seconds, goes into the token of a session that a
 * sign-in starts and into no other: a refreshed token names none, so it never
 * reads as a sign-in just made (`signedInWithin`).
 */
export function generateAccessToken(user: User, signedInAt?: number): string {
  const payload: JWTPayload = {
    sub: user.id,
    uuid: user.uuid,
    role: user.role,
    // To the millisecond (RFC 7519 allows a fraction), so a token issued in the
    // same second as a deletion request is told from one issued before it.
    iat: nowInSeconds(),
    ...(signedInAt === undefined ? {} : { auth_time: signedInAt }),
  };

  return jwt.sign(payload, JWT_SECRET, {
    expiresIn: `${ACCESS_TOKEN_MINUTES}m`,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    jwtid: crypto.randomUUID(),
  });
}

// =============================================================================
// Access Token Blacklist (in-memory, for logout invalidation — ASVS V7.4.1)
// =============================================================================
// Tokens only live 15 minutes, so the blacklist stays small.
// Entries are auto-cleaned every 5 minutes to remove expired JTIs.

const tokenBlacklist = new Map<string, number>(); // jti → expiry timestamp (ms)

/**
 * The accounts whose tokens issued up to a moment are refused, because the
 * account was asked to be deleted then (#1176): user id → that moment (ms). A
 * cut lasts as long as a token does, and cancelling the deletion does not lift
 * it: the tokens from before stay refused. `access_token_cuts` holds the same
 * for the next start of the server (`services/accessTokenCuts.ts`).
 */
const tokenCuts = new Map<number, number>();

/** Refuses every access token of the account issued up to `cutMs`. */
export function refuseTokensIssuedBefore(userId: number, cutMs: number): void {
  tokenCuts.set(userId, cutMs);
}

function isCut(payload: JWTPayload): boolean {
  const cutMs = tokenCuts.get(payload.sub);
  return cutMs !== undefined && Math.round((payload.iat ?? 0) * 1000) <= cutMs;
}

// Clean up expired blacklist entries and cuts every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [jti, expiresAt] of tokenBlacklist) {
    if (expiresAt <= now) {
      tokenBlacklist.delete(jti);
    }
  }
  for (const [userId, cutMs] of tokenCuts) {
    if (cutMs + ACCESS_TOKEN_MINUTES * 60_000 <= now) tokenCuts.delete(userId);
  }
}, 5 * 60 * 1000).unref();

/** A token this server signed and that has not expired, or null. */
function signedLivePayload(token: string): (JWTPayload & { jti?: string; exp?: number }) | null {
  try {
    return jwt.verify(token, JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    }) as unknown as JWTPayload & { jti?: string; exp?: number };
  } catch {
    return null;
  }
}

/**
 * Ends a live token this server signed. Logout is a public route, so the token
 * is verified before it is stored: a forged one names no session, and storing
 * an unverified jti with any `exp` it claims would let anyone grow the
 * blacklist without bound. An expired token needs no entry either.
 */
export function blacklistAccessToken(token: string): void {
  const payload = signedLivePayload(token);
  if (payload?.jti && payload.exp) {
    tokenBlacklist.set(payload.jti, payload.exp * 1000);
  }
}

function isBlacklisted(jti: string): boolean {
  return tokenBlacklist.has(jti);
}

export function verifyAccessToken(token: string): JWTPayload | null {
  const payload = signedLivePayload(token);
  if (!payload) return null;
  // A logged-out token is refused until it expires (V7.4.1).
  if (payload.jti && isBlacklisted(payload.jti)) {
    return null;
  }
  // So is one of an account asked to be deleted since.
  if (isCut(payload)) return null;
  return payload;
}

/** Whether the session's own sign-in was at most `minutes` ago. False for a refreshed token, which names none. */
export function signedInWithin(payload: JWTPayload | undefined, minutes: number): boolean {
  return payload?.auth_time !== undefined && nowInSeconds() - payload.auth_time <= minutes * 60;
}

// =============================================================================
// Refresh Token Management
// =============================================================================

const MAX_REFRESH_TOKENS_PER_USER = 10;

/**
 * Writes a session's refresh token. Null, with nothing written, for an account
 * waiting to be erased or gone, for which no session starts (ADR-0282), and
 * where `verifiedHash`, the password hash a sign-in was checked against, is not
 * the account's any more. The account's row is held in the mode a deletion
 * request and a change of the password conflict with, so of the two the second
 * sees the first: the other revokes the token written here, or this finds the
 * account waiting or its password changed.
 */
async function insertRefreshToken(
  db: Pick<PoolClient, 'query'>, userId: number, verifiedHash: string | null, familyId: string | null,
): Promise<string | null> {
  const token = generateRefreshToken();
  const tokenHash = hashToken(token);
  const family = familyId ?? crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

  const { rowCount } = await db.query(
    `WITH open_account AS (
       SELECT id FROM users
        WHERE id = $1 AND deletion_requested_at IS NULL AND ($5::text IS NULL OR password_hash = $5)
          FOR SHARE
     )
     INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at)
     SELECT id, $2, $3, $4 FROM open_account`,
    [userId, tokenHash, family, expiresAt, verifiedHash]
  );
  return rowCount === 0 ? null : token;
}

/** Enforces the limit of sessions at once: revokes the oldest tokens beyond the cap. */
async function capSessions(userId: number): Promise<void> {
  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = NOW()
     WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
       AND id NOT IN (
         SELECT id FROM refresh_tokens
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
         ORDER BY created_at DESC
         LIMIT $2
       )`,
    [userId, MAX_REFRESH_TOKENS_PER_USER]
  );
}

/**
 * The refresh token of a session that a sign-in starts, or null where the
 * account starts none (`insertRefreshToken`). `verifiedHash` is null for a
 * sign-in by a provider, which checks no password. The caller makes the access
 * token first, so that one issued beside a deletion request is older than its
 * cut (`refuseTokensIssuedBefore`).
 */
export async function createRefreshToken(userId: number, verifiedHash: string | null = null): Promise<string | null> {
  const token = await insertRefreshToken(pool, userId, verifiedHash, null);
  if (token) await capSessions(userId);
  return token;
}

/** Whose session a refresh token is, or null for one that is unknown, expired or used. A used one ends its whole family, in `db`'s transaction where it has one. */
export async function verifyRefreshToken(
  token: string, db: Pick<PoolClient, 'query'> = pool,
): Promise<{ userId: number; familyId: string | null } | null> {
  const tokenHash = hashToken(token);

  const result = await db.query(
    `SELECT user_id, family_id, revoked_at FROM refresh_tokens
     WHERE token_hash = $1
       AND expires_at > NOW()`,
    [tokenHash]
  );

  if (result.rows.length === 0) {
    return null;
  }

  const row = result.rows[0];

  // Token reuse detection: if this token was already revoked (used),
  // an attacker may have stolen it. Revoke the entire token family.
  if (row.revoked_at) {
    if (row.family_id) {
      console.warn(`[Auth] Refresh token reuse detected for family ${row.family_id} (user ${row.user_id}). Revoking entire family.`);
      await db.query(
        `UPDATE refresh_tokens SET revoked_at = NOW()
         WHERE family_id = $1 AND revoked_at IS NULL`,
        [row.family_id]
      );
    }
    return null;
  }

  return { userId: row.user_id, familyId: row.family_id };
}

export async function revokeRefreshToken(token: string): Promise<void> {
  const tokenHash = hashToken(token);

  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1`,
    [tokenHash]
  );
}

export async function revokeAllUserRefreshTokens(userId: number): Promise<void> {
  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId]
  );
}

/**
 * Uses a refresh token up for the next of its family, in one transaction, or
 * answers null where it is refused. The account's row is taken before the token
 * is read, as whatever ends every session of an account takes it (a deletion
 * request, a change of the password): it ends the token written here, or this
 * finds the old one ended. A refusal commits, since the end of a used token's
 * family is part of it.
 */
export async function rotateRefreshToken(oldToken: string): Promise<string | null> {
  const next = await inTransaction(async (client) => {
    await client.query(
      'SELECT id FROM users WHERE id = (SELECT user_id FROM refresh_tokens WHERE token_hash = $1) FOR NO KEY UPDATE',
      [hashToken(oldToken)],
    );
    const verified = await verifyRefreshToken(oldToken, client);
    if (!verified) return null;
    // A sign-out takes no account's row, so the token may be ended since it was read.
    const { rowCount } = await client.query(
      'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL', [hashToken(oldToken)],
    );
    if (rowCount === 0) return null;
    const token = await insertRefreshToken(client, verified.userId, null, verified.familyId);
    return token === null ? null : { token, userId: verified.userId };
  });
  if (!next) return null;
  await capSessions(next.userId);
  return next.token;
}

// =============================================================================
// User Management
// =============================================================================

export async function findUserById(id: number): Promise<User | null> {
  const result = await pool.query(
    `SELECT id, uuid, email, display_name, role, avatar_url, 
            auth_provider, provider_id, email_verified, created_at, last_seen_at
     FROM users WHERE id = $1`,
    [id]
  );

  if (result.rows.length === 0) {
    return null;
  }

  return mapUserRow(result.rows[0]);
}

export async function findUserByEmail(email: string): Promise<User | null> {
  const result = await pool.query(
    `SELECT id, uuid, email, display_name, role, avatar_url,
            auth_provider, provider_id, email_verified, created_at, last_seen_at,
            password_hash
     FROM users WHERE email = $1`,
    [email.toLowerCase()]
  );

  if (result.rows.length === 0) {
    return null;
  }

  return mapUserRow(result.rows[0]);
}

export async function findUserByProvider(provider: AuthProvider, providerId: string): Promise<User | null> {
  // First check primary auth provider
  let result = await pool.query(
    `SELECT id, uuid, email, display_name, role, avatar_url,
            auth_provider, provider_id, email_verified, created_at, last_seen_at
     FROM users WHERE auth_provider = $1 AND provider_id = $2`,
    [provider, providerId]
  );

  if (result.rows.length > 0) {
    return mapUserRow(result.rows[0]);
  }

  // Then check linked providers
  result = await pool.query(
    `SELECT u.id, u.uuid, u.email, u.display_name, u.role, u.avatar_url,
            u.auth_provider, u.provider_id, u.email_verified, u.created_at, u.last_seen_at
     FROM users u
     JOIN user_auth_providers uap ON u.id = uap.user_id
     WHERE uap.provider = $1 AND uap.provider_id = $2`,
    [provider, providerId]
  );

  if (result.rows.length > 0) {
    return mapUserRow(result.rows[0]);
  }

  return null;
}

/** Makes an account. Its address is recorded as proven, so the caller has proven it, or vouches for it as the setup does (ADR-0310). `db` is the caller's transaction, where it has one. */
export async function createUser(data: {
  email: string;
  passwordHash?: string;
  displayName: string;
  authProvider?: AuthProvider;
  providerId?: string;
  avatarUrl?: string;
  role?: UserRole;
}, db: Pick<PoolClient, 'query'> = pool): Promise<User> {
  const uuid = crypto.randomUUID();

  const result = await db.query(
    `INSERT INTO users (uuid, email, password_hash, display_name, auth_provider, provider_id, avatar_url, email_verified, role)
     VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8)
     RETURNING id, uuid, email, display_name, role, avatar_url, auth_provider, provider_id, email_verified, created_at, last_seen_at`,
    [
      uuid,
      data.email.toLowerCase(),
      data.passwordHash || null,
      data.displayName,
      data.authProvider || (data.passwordHash ? 'local' : null),
      data.providerId || null,
      data.avatarUrl || null,
      data.role ?? 'user',
    ]
  );

  return mapUserRow(result.rows[0]);
}

/** Mark the account seen now; a read-only preview of a branch (#2966) touches nothing, so its requests send no write the database would refuse. */
export async function updateUserLastSeen(userId: number): Promise<void> {
  if (isReadOnlyPreview()) return;
  await pool.query(
    `UPDATE users SET last_seen_at = NOW() WHERE id = $1`,
    [userId]
  );
}

export async function getPasswordHash(userId: number): Promise<string | null> {
  const result = await pool.query(
    `SELECT password_hash FROM users WHERE id = $1`,
    [userId]
  );

  return result.rows[0]?.password_hash || null;
}

export async function updatePasswordHash(userId: number, passwordHash: string): Promise<void> {
  await pool.query(
    `UPDATE users SET password_hash = $1 WHERE id = $2`,
    [passwordHash, userId]
  );
}

/**
 * Stores `newHash` only while the account still holds `verifiedHash`, the one
 * a sign-in just checked: a password changed in between keeps its new hash
 * (ADR-0215 decision 3).
 */
export async function replacePasswordHash(userId: number, verifiedHash: string, newHash: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = $3`,
    [newHash, userId, verifiedHash]
  );
  return rowCount === 1;
}

/**
 * How long the breached-password check may take, the answer's body included,
 * before a sign-up or a password change goes on without it (#2356).
 */
export const BREACH_CHECK_TIMEOUT_MS = 3000;

/**
 * Check if a password appears in the Have I Been Pwned breached password database.
 * Uses k-Anonymity: only the first 5 characters of the SHA-1 hash are sent to HIBP,
 * with `Add-Padding`, which pads the answer with suffixes counted 0 so its size
 * says nothing of the prefix; a padded line is no breach.
 * Returns the breach count (0 means not found / safe). Fails open: a host that
 * is down, refuses or does not answer within `BREACH_CHECK_TIMEOUT_MS` answers 0.
 */
export async function checkBreachedPassword(password: string): Promise<number> {
  // eslint-disable-next-line sonarjs/hashing -- SHA-1 is mandated by the Have I Been Pwned k-Anonymity API protocol; only the first 5 hex chars of the digest are sent to the service. The hash is never stored and never used as a password verifier.
  const sha1 = crypto.createHash('sha1').update(password).digest('hex').toUpperCase();
  const prefix = sha1.substring(0, 5);
  const suffix = sha1.substring(5);

  try {
    const response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { 'User-Agent': userAgent(), 'Add-Padding': 'true' },
      signal: AbortSignal.timeout(BREACH_CHECK_TIMEOUT_MS),
    });

    if (!response.ok) return 0; // Fail open — don't block a sign-up if HIBP is down

    const text = await readTextAnswer(response, { service: 'Have I Been Pwned', megabytes: ANSWER_MEGABYTES.breachedPasswords });
    for (const line of text.split('\n')) {
      const [hashSuffix, count] = line.trim().split(':');
      if (hashSuffix === suffix) {
        // A padded line counts 0 and is no breach; a match whose count cannot be read still is one.
        const breaches = Number.parseInt(count, 10);
        return Number.isFinite(breaches) ? breaches : 1;
      }
    }

    return 0;
  } catch {
    return 0; // Fail open on network errors
  }
}

// =============================================================================
// Token Pair Generation
// =============================================================================

/** A session's two tokens, or null where the account starts none for that `verifiedHash` (`createRefreshToken`). `signedInAt`: `generateAccessToken`. */
export async function generateTokenPair(user: User, verifiedHash: string | null, signedInAt?: number): Promise<AuthTokens | null> {
  const accessToken = generateAccessToken(user, signedInAt);
  const refreshToken = await createRefreshToken(user.id, verifiedHash);

  return refreshToken === null ? null : { accessToken, refreshToken };
}

// =============================================================================
// Public User Mapper
// =============================================================================

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    uuid: user.uuid,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    avatarUrl: user.avatarUrl,
    emailVerified: user.emailVerified,
    authProvider: user.authProvider,
    createdAt: user.createdAt?.toISOString() ?? null,
  };
}

// =============================================================================
// Helper Functions
// =============================================================================

function mapUserRow(row: Record<string, unknown>): User {
  return {
    id: row.id as number,
    uuid: row.uuid as string,
    email: row.email as string | null,
    displayName: row.display_name as string | null,
    role: (row.role as UserRole) || 'user',
    avatarUrl: row.avatar_url as string | null,
    authProvider: row.auth_provider as AuthProvider | null,
    providerId: row.provider_id as string | null,
    emailVerified: row.email_verified as boolean,
    createdAt: row.created_at instanceof Date ? row.created_at : null,
    lastSeenAt: row.last_seen_at as Date,
  };
}
