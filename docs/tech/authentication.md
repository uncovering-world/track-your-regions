# Authentication System

This document describes the authentication system for Track Your Regions, including setup, configuration, and usage.

## Overview

The authentication system uses:
- **JWT tokens** for stateless authentication (no server sessions)
- **Passport.js** for authentication strategies
- **bcryptjs** for password hashing, over a digest of the whole password (§ Password Security)
- **OAuth 2.0** for social login (Google, Apple)

## Access Levels

| Access Level | Permissions |
|--------------|-------------|
| **Public** | Browse world views, regions, and experiences; view map; explore hierarchies |
| **User** (authenticated) | Everything public + mark/unmark visited regions and experiences, view own profile |
| **Curator** | Everything user + curate experiences within assigned scope (reject/unreject, edit, manual assign/create) |
| **Admin** | Everything curator + create/edit/delete world views, sync experiences, run region assignments, curator management, editor access |

### What's Public (No Login Required)
- View all active world views (including the default GADM world view)
- Browse region hierarchies
- View region geometries on the map
- Navigate through regions and subregions
- Browse all experiences (UNESCO World Heritage Sites, etc.)
- View experience details, locations, and images
- Search and filter experiences

### What Requires Login
- Mark regions as visited
- Mark experiences as visited
- View visited regions and experiences statistics
- Access user profile
- The account area (`/account`) — who you are, and changing your password

### What Requires Admin
- Create, edit, delete world views
- Add/remove regions and members
- Compute geometries
- Sync experiences from external sources (UNESCO, etc.)
- Run region assignment for experiences
- View sync logs and history, reorder sources
- Manage curator assignments and activity
- AI-assisted features

### What Requires Curator (or Admin)
- Reject/unreject experiences per region
- Edit experience fields (`name`, descriptions, `type`, `image_url`, tags)
- Manually assign/unassign experiences to regions
- Create manual experiences (stored under **Curator Picks** source)
- View curation audit history
- Locate a place for an experience: the place search (Nominatim), AI geocoding and the image suggestion (`/api/geocode/*`)

## Environment Variables

Add these to your `.env` file:

### Required

```bash
# JWT secret for signing tokens - MUST be changed in production!
# Generate with: openssl rand -base64 32
JWT_SECRET=your-secure-random-secret-here

# Frontend URL for OAuth redirects
FRONTEND_URL=http://localhost:5173
```

### Google OAuth (Optional)

To enable "Sign in with Google":

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select existing
3. Navigate to "APIs & Services" → "Credentials"
4. Create "OAuth 2.0 Client ID" (Web application)
5. Add authorized redirect URI: `http://localhost:3001/api/auth/google/callback`
6. Copy the Client ID and Client Secret

```bash
GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-client-secret
```

### Apple Sign-In (Optional)

> **Note:** Apple Sign-In is implemented but **untested** as it requires an Apple Developer account ($99/year).

To enable "Sign in with Apple":

1. Enroll in [Apple Developer Program](https://developer.apple.com/programs/)
2. Create an App ID with "Sign in with Apple" capability
3. Create a Service ID for web authentication
4. Create a private key for Sign in with Apple
5. Configure the following:

```bash
APPLE_CLIENT_ID=com.yourcompany.yourapp.web
APPLE_TEAM_ID=XXXXXXXXXX
APPLE_KEY_ID=XXXXXXXXXX
# Private key content with \n for newlines
APPLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIGT...\n-----END PRIVATE KEY-----"
```

### A refused OAuth sign-in

A callback that does not sign the person in redirects to `/auth/callback?error=…` with one of the strategies' own refusals (`OAUTH_REFUSALS` in `backend/src/auth/strategies/oauthRefusals.ts`: an email already registered with a password, an email the provider did not give) or "Authentication failed". Nothing else reaches that address (#1021). A thrown error's text is logged instead. A provider's `error_description`, which passport-oauth2 hands over as `info.message`, arrives on the callback's query string, so whoever sends the request controls it, and `oauthRefusal()` lets only the listed sentences through.

## Email Verification

Local accounts (email/password) must verify their email before logging in. OAuth accounts (Google, Apple) are automatically verified.

### Flow

1. User submits the registration form
2. Server creates the user with `email_verified = false` and sends a verification email
3. Registration always returns `{ message: "Check your email to verify your account" }` — same response regardless of whether the email is new or already registered (credential enumeration resistance)
4. User clicks the verification link in the email → `GET /verify-email?token=...`
5. Frontend sends the token to `POST /api/auth/verify-email`
6. Server verifies the token hash, sets `email_verified = true`, and returns an access token (auto-login)
7. Login is blocked for unverified accounts with error code `EMAIL_NOT_VERIFIED`

### Anti-Enumeration

Registration no longer returns 409 for existing emails. Both new and existing emails produce the identical "Check your email" response. If an existing unverified account re-registers, the verification email is silently resent. This eliminates credential enumeration (OWASP ASVS V6.3.8).

### Verification Tokens

- 32 random bytes (256-bit entropy), stored as SHA-256 hash in `email_verification_tokens` table
- 24-hour expiry
- One-time use: consumed and deleted after successful verification
- All tokens for a user are deleted on resend (prevents stale token accumulation)
- Expired tokens cleaned up every 6 hours alongside refresh token cleanup

### Email Transport

- **Development**: No SMTP needed — emails are printed to the backend console with a clickable verification link
- **Production**: Standard SMTP via `nodemailer` (Resend, SendGrid, or any SMTP provider)
- See `docs/tech/email-setup.md` for full setup instructions

### API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/verify-email` | Verify email with token, auto-login on success |
| POST | `/api/auth/resend-verification` | Resend verification email (rate-limited: 3/hour) |

### Rate Limiting

- **Resend verification**: 3 requests per hour per IP

## Database Setup

Auth tables are created automatically when running the init scripts (via `npm run db:create`).

The schema includes:
- `user_role` enum (`user`, `curator`, `admin`)
- `auth_provider` enum (`local`, `google`, `apple`)
- `users` table with authentication columns (email, password_hash, role, etc.)
- `user_auth_providers` table for linking multiple OAuth accounts
- `refresh_tokens` table for JWT token rotation
- `email_verification_tokens` table for email verification flow

## First Admin and Role Bootstrap

### Setup script (recommended)

`npm run setup` (run once before `npm run dev`) creates a
pre-verified admin account directly in the database via an
interactive CLI. The admin can log in immediately — no
email-verification step is required. Credentials and display name
are collected interactively; a strong JWT secret is generated
automatically and written to `.env`.

### Automatic promotion via `ADMIN_EMAIL`

`maybePromoteToAdmin()` runs at startup and after every email
verification. It promotes the matching account to admin when:

- `ADMIN_EMAIL` is set in `.env` and a **verified** account with
  that address exists, **or**
- `ADMIN_EMAIL` is unset and `NODE_ENV=development` — the first
  verified sign-up becomes admin.

Promotion is race-safe (PostgreSQL advisory transaction lock) and
non-fatal: a failure is logged but does not block startup or login.
Privilege is only ever granted to a verified account — unverified
accounts are ignored.

### Manual promotion (break-glass)

If you need to grant admin outside the setup flow:

```bash
npm run db:make-admin you@example.com
```

Or directly via SQL (requires the account to already exist and be
verified):

```bash
docker exec -i tyr-ng-db psql -U postgres -d track_regions \
  -c "UPDATE users SET role = 'admin'
      WHERE email = 'you@example.com'
        AND email_verified = true;"
```

### The build's own account

`npm run build:project` (`docs/tech/first-run-setup.md` § Building the
project in one command, ADR-0257) drives the admin API as an account of
its own, `build@track-your-regions.invalid`: an admin with no password
and no sign-in provider: the password login refuses it (the local
strategy refuses an account with no hash), and no mail, a reset link
included, reaches its `.invalid` address. It is
created on the first call of `backend/src/scripts/buildToken.ts`, run
inside the backend's container, which prints one 15-minute access token
for it to stdout and nothing else. The command keeps the token in memory,
renews it before it ends or on a 401, and never prints or stores it. A
shell in that container already holds the database and the JWT secret, so
the script opens no way in that was not open. It refuses an existing
account of that address that has a provider or is not an admin.

### The curator role follows the assignments

Nobody sets `role = 'curator'` by hand. An admin granting the first
scope in `curator_assignments` promotes the account, and revoking the
last one takes the role back — the role is a summary of the rows, and
each half of the pair is useless alone: an assignment whose owner is
back to `user` is locked out of every curation screen by
`requireCurator`, and a `curator` with no rows left has authority over
nothing.

Both writes therefore take `SELECT role FROM users WHERE id = $1 FOR NO
KEY UPDATE` as the first statement of their transaction
(`USER_ROLE_LOCK` in `controllers/admin/curatorController.ts`), and
decide the promotion from *that* read rather than from the reference
check before it. Two admins acting on one account at the same moment
otherwise leave the halves disagreeing: two revokes each counting the
other's assignment as still standing and neither demoting, or a grant
deciding "already a curator" against a role a concurrent revoke has
just taken away. The mode is the one `db/locks.ts` argues for — it
self-conflicts, so the two serialise, and it stays compatible with the
key share `curator_assignments`' foreign key takes on the same row.
Granting and revoking lock in the same order, which is what keeps them
from deadlocking rather than merely serialising.

## API Endpoints

### Administrators in the curator directory (#905)

`GET /api/admin/curators` includes every administrator, even without a
`curator_assignments` row, alongside curators with assigned scopes. It
reads the people first (every admin, and every curator with an
assignment), then their assignments with `CURATOR_SCOPES_SQL`, the
statement the account read uses too, each mapped by `curatorScopeOf`
(`controllers/admin/curatorScopeRows.ts`). A person with none answers
`scopes: []`. The answer is `Curators` in `backend/src/api/responses/admin.ts`
(ADR-0066), whose `CuratorScope` is the account read's. The panel derives a non-revocable **Global, by role**
scope from `role = 'admin'`; it has no assignment id or grant date.
Existing assignments remain visible and revocable, but revoking one
does not remove an administrator's role-based authority.

The same list supplies the entry point to each person's activity log.
`GET /api/admin/curators/:userId/activity` reads by author id without
requiring that author to have an assignment, and so does the feed across
curators, `GET /api/admin/curation-activity` (#611). The feed's curator menu
is not this directory but everyone the log names as having acted, since an
audit is often of a curator whose last scope was revoked and who the
directory no longer lists. Both reads remain behind
`requireAuth` and `requireAdmin`; listing an administrator does not
change who may read the directory or its activity logs. Future curator
selectors should reuse this directory rather than enumerate assignments.

### Authentication

| Method | Endpoint | Description | Auth Required |
|--------|----------|-------------|---------------|
| POST | `/api/auth/register` | Register with email/password (sends verification email) | No |
| POST | `/api/auth/login` | Login with email/password (requires verified email) | No |
| POST | `/api/auth/verify-email` | Verify email with token (auto-login) | No |
| POST | `/api/auth/resend-verification` | Resend verification email | No |
| POST | `/api/auth/refresh` | Rotate tokens | No (uses httpOnly cookie) |
| POST | `/api/auth/logout` | Invalidate refresh token | No |
| POST | `/api/auth/change-password` | Change password (local accounts) | Yes |
| POST | `/api/auth/delete-account` | Ask for the account to be deleted (§ Deleting an account) | Yes |
| POST | `/api/auth/cancel-deletion` | Keep an account that waits to be erased, and sign in to it | No (takes the sign-in's `deletionToken`) |
| POST | `/api/auth/erase-account` | Erase an account that waits to be erased now | No (takes the sign-in's `deletionToken`) |
| POST | `/api/auth/exchange-code` | Exchange one-time OAuth code for tokens | No |
| GET | `/api/auth/me` | Get current user profile | Yes |
| GET | `/api/auth/google` | Redirect to Google OAuth | No |
| GET | `/api/auth/google/callback` | Google OAuth callback (redirects with code) | No |
| GET | `/api/auth/apple` | Redirect to Apple Sign-In | No |
| POST | `/api/auth/apple/callback` | Apple Sign-In callback (redirects with code) | No |

### What the answers carry

Every answer above, `GET /api/users/me` and the preferences routes are declared as a strict schema in `backend/src/api/responses/auth.ts` (ADR-0066) and sent through `respond()`, after the handler's `try` so a body that fails its schema reaches the error handler as the named 500:
- **A session started**, by signing in, verifying an email or renewing from the refresh cookie (`SessionStarted`), carries the access token and the account (`PublicUser`: id, uuid, email, display name, role, avatar, whether the email is verified, and the provider, null where none is recorded).
- **The OAuth code exchange** (`CodeExchanged`) carries the access token alone. The client reads the account afterwards through `GET /api/auth/me`.
- **A sign-in to an account that waits to be erased** (`DeletionPending`), by the login or by the code exchange, carries no session: the moment it is erased after and a one-time `deletionToken` (§ Deleting an account). Both answers are a union (`SignInAnswer`, `CodeExchangeAnswer`), told apart by which of the two tokens is there.
- **A password change** (`PasswordChanged`) carries the new access token and the sentence to show.
- **Registration and a resent verification** (`AuthMessage`) carry one message, the same whether or not the address has an account.
- **The account read** (`MyAccount`, `GET /api/users/me`) carries the profile and, for a curator or an admin, what their assignments reach (`CuratorScope`).
- **The visitor's own preferences** (`MyPreferences`, `GET` and `PUT /api/users/me/preferences`, #1604) carry the maps app places open in, null for *ask each time*, and the reading languages a Wikipedia link opens in, first choice first, null for the browser's (#2209); the `PUT` body names either or both and keeps the one it leaves out, and accepts only the values of `MAPS_APPS` or null, and at most `MAX_READING_LANGUAGES` distinct codes matching `READING_LANGUAGE`, English not among them since the list is what is read ahead of it, or null (`@tyr/shared/preferences`).
- **The traveller's own data as a file** (`MyExport`, `GET /api/users/me/export`, and the CSV of `GET /api/users/me/export/csv`, #591) carries the account by name (never a hash, a token or a provider's id), the settings and every visit, for its owner alone ([data-export.md](data-export.md)).

No schema names the refresh token: it travels only in its httpOnly cookie. `routerOf` (`backend/src/api/route.ts`) refuses at startup a route whose response schema declares `accessToken`, in any answer of a union too, under any cache policy but `token`, so a new one is marked `private, no-store` the moment it declares the key. On the web, `frontend/src/api/auth.ts` re-exports these types, and the session refresh in `fetchUtils.ts` reads `SessionStarted`.

### Request/Response Examples

#### Register

```bash
curl -X POST http://localhost:3001/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com",
    "password": "MySecurePassword123",
    "displayName": "John Doe"
  }'
```

Response (always the same, regardless of whether email exists):
```json
{
  "message": "Check your email to verify your account"
}
```

#### Login

```bash
curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com",
    "password": "MySecurePassword123"
  }'
```

#### Authenticated Request

```bash
curl http://localhost:3001/api/world-views \
  -H "Authorization: Bearer $ACCESS_TOKEN"
```

#### Refresh Tokens

The refresh token is sent automatically via httpOnly cookie:

```bash
curl -X POST http://localhost:3001/api/auth/refresh \
  -b "tyr-refresh-token=<cookie-value>" \
  -H "Content-Type: application/json"
```

## Token Lifecycle

1. **Access Token**: Short-lived (15 minutes), sent in `Authorization: Bearer <token>` header, kept in memory only. Exception: SSE endpoints (`EventSource`) pass JWT as `token` query parameter since `EventSource` can't send custom headers. The `requireAuth` middleware checks both `Authorization` header and `req.query.token`. A stream's `requireAuth` reads the token before the route's schema parses the query, and the schema names `token` so the parameters it documents are the ones sent
2. **Refresh Token**: Long-lived (7 days), stored as httpOnly cookie (`tyr-refresh-token`, path `/api/auth`, SameSite=Strict in prod), hashed (SHA-256) in DB
3. **Token Rotation**: Each refresh invalidates the old refresh token and issues a new one within the same token family
4. **Token Family Tracking**: All rotated tokens share a `family_id`. If a revoked token is reused (indicating theft), the entire family is revoked, forcing re-login on all devices that shared that session chain
5. **JWT Claims**: Tokens include `iss` (track-your-regions), `aud` (track-your-regions-app), and `jti` (unique token ID), verified on every request. Payload contains only `sub` (user ID), `uuid`, and `role` — no PII. `iat` is to the millisecond. A token a sign-in issues also says when that sign-in was (`auth_time`); one a refresh issues does not, so `signedInWithin()` never reads a refresh as a sign-in
6. **Logout Blacklist**: On logout, the access token's `jti` is added to an in-memory blacklist. `verifyAccessToken()` checks this blacklist, immediately rejecting logged-out tokens instead of waiting for expiry. Blacklist entries auto-clean every 5 minutes. The server can only blacklist a token the logout request carries, so the web's `logout()` (`frontend/src/api/auth.ts`) sends the session's token as it stands. `useAuth` takes that token before it clears its own state, and never refreshes it first, since a refresh would rotate the cookie being revoked. Logout is a public route, so `blacklistAccessToken()` stores only a live token this server signed. It verifies the token as `verifyAccessToken()` does, and a forged or expired one adds no entry, which keeps the blacklist bounded by the tokens actually issued
   The same function refuses every access token an account held before it was asked to be deleted: a cut per account (`refuseTokensIssuedBefore()`), kept as long as a token lives. The table `access_token_cuts` holds it too, and `restoreTokenCuts()` reads it at startup, so an account erased before a restart stays signed out
7. **Session Limits**: Max 10 concurrent refresh tokens per user. When the limit is exceeded, the oldest tokens are automatically revoked
8. **Token Cleanup**: Expired and revoked refresh tokens are cleaned up every 6 hours via the `cleanup_refresh_tokens()` database function
9. **A Failed Refresh**: `refreshSession()` (`frontend/src/api/fetchUtils.ts`) says why a refresh renewed nothing (`RefreshFailed`). **Refused** is a 401 from `/api/auth/refresh`: the cookie holds no session (none, revoked, expired), so the session is over. `useAuth`'s silent refresh then drops the token and signs the tab out through the same `auth:session-expired` path an expired session takes, `forgetIdentity()` included, and a call made under the `session` policy fires that event and answers its own 401. The tab never keeps a signed-in face with no session to write with. **Unreachable** is everything else: the network, the server failing, `refreshLimiter`'s 429. It says nothing of the session, so the tab keeps its traveller and the token in hand, which may still be good, and is not signed out over a blip. A call whose 401 could not be renewed that way is not sent again and answers `SESSION_UNREACHABLE` (503) with the sentence "Your session could not be renewed just now, so nothing was done. Try again in a moment." (#2506)

## OAuth Code Exchange

OAuth callbacks (Google, Apple) don't return tokens directly. Instead:
1. Backend generates a one-time authorization code (32 random bytes, 60s TTL)
2. Redirects to frontend with `?code=<auth-code>`
3. Frontend exchanges the code via `POST /api/auth/exchange-code`
4. Server returns access token in response body, sets refresh token as httpOnly cookie
5. The one-time code is deleted after use (replay-proof)

The code stands for the sign-in and holds no tokens: the exchange starts the session (`authCodes` in `backend/src/controllers/auth/sessionTokens.ts`, `answerSignIn` in `signIn.ts`), so a code nobody exchanges leaves none behind.

This prevents tokens from appearing in URLs, browser history, or server logs.

After a Google sign-in the web keeps the account's address as a sign-in hint (`tyr-last-google-email`, `setLastGoogleEmail` in `frontend/src/api/auth.ts`), so the next sign-in dialog offers that account first (`login_hint`) and *Use a different account* drops it. Signing out clears it (`clearLastGoogleEmail` in `useAuth`'s `logout`), so a traveller leaving a shared device leaves no address behind; a session that expires keeps it, which is what it is for. It is personal contact data, not a secret (`docs/security/SECURITY.md` § Data Classification, #2554).

## Rate Limiting

Auth endpoints are rate-limited per IP via `express-rate-limit`:
- **Login**: 10 attempts / 15 minutes
- **Registration**: 5 / hour
- **Refresh**: 30 / minute
- **Resend verification**: 3 / hour
- **Verify email**: 10 / minute
- **Exchange code** (OAuth): 10 / minute
- **Asking for the account to be deleted**: the login's own limiter and bucket, so a password guessed there counts with those guessed at sign-in
- **Cancelling a deletion and erasing now**: 10 / minute together

Uses `draft-7` standard headers (`RateLimit-Policy`, `RateLimit`).

## Password Security

- **Minimum length**: 8 characters. **Maximum**: 128 characters. No composition rules (per ASVS V6.2.5).
- **Checked whole** ([ADR-0215](../decisions/0215-a-password-is-digested-whole-before-bcrypt.md), `backend/src/services/passwordHash.ts`): bcrypt reads only the first 72 bytes of its input, so `hashPassword` gives it the base64 HMAC-SHA-256 of the whole password, keyed by a fixed label, and stores the result as `hmac-sha256-bcrypt$` + the bcrypt hash. Every byte of a 128-character password counts, in any script: 64 Cyrillic characters are 128 bytes. A stored hash without the label is bcrypt over the raw password, from before; `verifyPassword` matches it only for a password of at most 72 bytes, in the same one compare, and the local strategy (`auth/strategies/local.ts`) stores it again in the new scheme once its owner signs in, only while the account still holds the hash it checked (`replacePasswordHash`), so a password changed in between stays changed. A failed rewrite leaves the old hash and lets the sign-in through.
- **Breached password check**: Passwords are checked against the [Have I Been Pwned](https://haveibeenpwned.com/API/v3#PwnedPasswords) breached password database on registration and password change. Uses the k-Anonymity API — only the first 5 characters of the SHA-1 hash are sent, so the full password never leaves the server — with `Add-Padding`, so the answer's size says nothing of the prefix; a padded line counts 0 and is no breach. The check is bounded by a 3 s timeout (`BREACH_CHECK_TIMEOUT_MS` in `authService.ts`) and fails open on it, as on any error, so a slow or absent service never holds a registration or a password change.
- **Fails open**: If the HIBP API is unavailable, registration/change proceeds without the check (availability over security for a non-critical check).
- **Password change** (`POST /api/auth/change-password`): Requires the current password, checks the new password against HIBP, then revokes all existing refresh tokens (forcing re-login on all other devices). Returns new tokens for the current session.
- **Where a person does it**: the account area at `/account` (`AccountPage`), reached from *Account* in the user menu. The form is offered only where there is a password to change — an account that signs in with Google or Apple is told so instead of being handed a form the endpoint refuses. An account whose profile names *no* provider still gets the form: `users.auth_provider` is nullable, and withholding it from someone who does hold a password is the worse of the two mistakes.
- **The session survives the change**: the endpoint revokes every refresh token the account has and issues a new pair for the calling session, so `useAuth().changePassword` adopts the returned access token the way `login()` does, and the request carries `credentials: 'include'` so the browser stores the new refresh cookie. Skip either and a successful change reads as a silent logout at the next refresh. The success line shown to the user is the server's own sentence, which is what names the consequence (other devices signed out).
- **Why the call's token policy is `strict`** (`changePassword` in `frontend/src/api/auth.ts`, through `apiFetch`, ADR-0073 decision 2): a wrong *current password* answers 401, the same status an expired access token gets. Under the default `session` policy, every wrong attempt would be read as a dead token: each would rotate the refresh family for nothing and be sent again, and once those refreshes met `refreshLimiter` (30/min) the form would say the session could not be renewed instead of "Current password is incorrect". The `strict` policy freshens the token first and reads 401 as the endpoint means it. The session can still be genuinely over — this feature is what makes that reachable, since changing the password on one device revokes the refresh tokens of every other — so that case is settled *before* the request: `requireFreshToken()` answers `null` when the access token is spent, and the `strict` policy then dispatches `auth:session-expired` instead of spending a round trip. It is strict about what is *spent*, not about what is merely *expiring* — a refresh runs a minute early and renews nothing on a rejected refresh, a `refreshLimiter` 429 and a network blip alike, so a token with seconds left is still sent: it gets the real answer, and refusing it would sign someone out of a live session over a blip. One case is left to the endpoint: a token that expires *in flight* collects `requireAuth`'s 401 and is shown as such — a race lost occasionally, against a false sign-out that would otherwise happen every time. That strictness is its own helper rather than a change to `ensureFreshToken`, which stays best-effort even for a spent token, since its SSE callers fail the same way either way. `api/auth.changePassword.test.ts` pins both readings of 401, `api/apiFetch.test.ts` pins the policy itself, and `api/fetchUtils.token.test.ts` pins where the two helpers part company.
- **Both bounds live in the client too** (`frontend/src/constants/passwordRules.ts`): the schemas' 8 and 128 are mirrored by the register and change-password forms because a value that reaches Zod comes back as the bare string "Validation error" (`errorHandler.ts`), which names nothing a person can act on.

## Deleting an account

A person asks for their own account to be deleted; it is hidden and signed out at once, and erased
14 days later (`ACCOUNT_DELETION_DAYS`, `@tyr/shared/auth`). Until then a sign-in offers only to
cancel that or to erase it now
([ADR-0282](../decisions/0282-a-sign-in-while-an-account-waits-to-be-erased-only-cancels-that-or-erases-it-now.md),
#1176).

### Asking, cancelling, erasing

`backend/src/services/accountDeletion.ts` is the one writer of `users.deletion_requested_at` and of
`access_token_cuts`, and the handlers are in `backend/src/controllers/auth/accountDeletionController.ts`.

- **`POST /api/auth/delete-account`**, body `{ password }`, answers `{ erasedAfter }`. An account with
  a password sends it (400 without one, 401 for a wrong one). An account with none needs a sign-in at
  most ten minutes old and sends nothing (403 `RECENT_SIGN_IN_REQUIRED`). The last admin gets 409
  `LAST_ADMIN`. It revokes every refresh token, deletes the verification links, refuses the access
  tokens issued so far, clears the cookie, and sends the person a letter with the date. The letter is
  not waited for, and one that fails is logged through `loggedError`, with every address masked.
- **A right sign-in during the days** answers `{ deletionToken, erasedAfter }` and no cookie. The
  token lives ten minutes, works once, and answers only the request it was given for.
- **`POST /api/auth/cancel-deletion`**, body `{ deletionToken }`, clears the date and answers a
  session. **`POST /api/auth/erase-account`**, same body, deletes the row and answers
  `{ erased: true }`. A token used, expired or from an earlier request gets 401.

**No session starts beside a request.** `createRefreshToken` writes the token in one statement that
holds the account's row `FOR SHARE` and asks whether it waits; the request updates that row first and
revokes after. So of a refresh and a request, the second sees the first. Every caller makes the access
token before the refresh token, so an access token of a session that lost the race is older than the cut.
The cut's moment is taken with the row held, and memory learns it once the request is committed. A
request that finds the account already waiting ends nothing.

**The erasure.** `eraseDueAccounts` runs at startup and every hour (`bootWriters.ts`) and deletes each
account whose days have passed in a statement of its own that asks the date again. A cancellation a
moment earlier wins, two processes do no harm, and an account that fails is tried again by the next pass.
The same pass deletes the cuts that no living token is older than.

**While it waits, nobody else sees the person.** `actorNameSql` names their acts "a deleted account" and
`actorIdSql` leaves the id out; the Curators directory, the user search, the list of who acted and the
activity filter leave the account out; and it is given no curator scope. A new read that shows a
person to somebody else asks `deletion_requested_at IS NULL`, or takes the name from `actorNameSql`.

**The last admin.** The trigger `keep_one_admin` (`db/init/16-accounts.sql`) refuses a demotion, a
request or a delete that would leave no admin a person can sign in as, and orders two who ask at once.
An admin waiting to be erased does not count, nor does one with no password and no provider, such as
the build's own account, nor one with a password alone whose address was never verified.

### On the web

**Asking.** `DeleteAccountSection`, last on the Account page, opens `DeleteAccountDialog`. The dialog
names the account, the day and what goes, offers the two files of `YourDataSection` first, and asks for
the password. `deleteAccount` (`frontend/src/api/auth.ts`) asks whether the session stands and then
sends the request with the `strict` token policy, and asks once more after a 401, so what the dialog
says under the field is a wrong password and never a session another tab has ended. A refusal is said in the dialog: a wrong password under its field, the rest above
the buttons. Once the server has answered, `useAuth().deleteAccount` leaves the tab as a sign-out does
(`endSession`), and the page holds one statement, `DeletionAsked`. Every other tab is signed out by its
next call, since the server refuses its token and renews nothing.

**An account with no password** is offered its provider's sign-in once the server asks for a fresh one.
The tab keeps that it left for this in its `sessionStorage` (`deletionReturn.ts`): a moment, good for ten
minutes and read once, with no account named. Opening the sign-in or sign-up form forgets it
(`SignInDialogs`). `AuthCallbackHandler` then leads back to the Account page,
which says once to press the button again (`useSignedInAgain`, read by the route in the shell and handed
to the page). The callback exchanges its code only when the page load's own
refresh has settled, or the older session's token could replace the fresh one, which alone says when the
sign-in was.

**A sign-in during the days.** `login` and `exchangeAuthCode` answer the session or `DeletionPending`,
and for the latter both doors open `WaitingAccountDialog`: *Keep my account*, or *Erase it now*, which
asks once more. The one-time token is component state and nothing else: no address, storage, log or
message holds it. The server's own refusal means the token is used up or expired, so the sign-in form
opens again with that sentence. A spent limit or no answer at all leaves the choice open. The dialog is a
chunk of its own, since few ever open it.

### What the erasure takes, and what it leaves

`DELETE FROM users WHERE id = …` is the whole of it (ADR-0225 decision 47). A column that references
`users` is one of two things, and
`backend/src/db/deletedAccount.db.test.ts` holds every one of them to it:

- **The person's own row**, `ON DELETE CASCADE`: visits with their trips, notes and ratings,
  answers about their own visits, sessions, sign-in providers, verification links, a curator's
  assignments and what they set aside in the review queue. It goes with the account. So do the
  copies of a visit's note, rating and day that a merge of two places kept for its undo
  (`merges_forget_account()`, `db/init/12-visits.sql`).
- **An act**, `ON DELETE SET NULL`: a place edited, a merge, an answer on the review page, a run
  started. It stays as it was and names no one.

So whether a curator acted is asked of the log's `actor` or of the act's own date (`decided_at`,
`shape_pinned_at`), never of the column that names them, which says only who. A run leaves what a
deleted curator decided as it leaves any curator's (`statedByCurator`, `backend/src/db/statedBy.ts`),
and a screen says "a deleted account" where it would name them: `actorNameSql`
(`backend/src/db/actorName.ts`) is the one place that turns an act's account into the name shown.
A new act still names its curator.

The address is free to register again once the row is gone. For at most an hour and a quarter after
the request, `access_token_cuts` keeps the account's number and that moment, with no key to the
account on purpose, so that its last access tokens stay refused.

## Account Field Limits

Registration is bounded by what the columns hold, alongside the password rules above:

| Field | Limit | Column |
|-------|-------|--------|
| Email | 254 | `users.email` is `VARCHAR(255)`, but RFC 5321 § 4.5.3.1.3 caps a deliverable address at 254 — the tighter of the two is the real bound |
| Display name | 255 | `users.display_name` |

The display name reads its width from `COLUMN_WIDTHS` in `backend/src/db/schema.generated.ts` (ADR-0064), and the email's tighter literal carries its reason; the reasoning behind bounding a request field by its column is in `world-views.md` § "Field limits".

The display name is trimmed at registration (`registerSchema`), and one that is blank after the trim is refused: a name of spaces would otherwise be stored and later shown as a blank curator, "turned down by " with nothing after it (#998). The Google and Apple strategies trim the provider's name before their fallback to the email's local part, so a blank one takes the same fallback as none. The column stays nullable, so every screen that names a person reads the name through `displayNameOf` (`frontend/src/utils/displayName.ts`) and applies its own fallback, and a read that names a curator in SQL falls back the same way, trimming every whitespace character as the web's `trim` does (the review queue's claims and decisions).

## Frontend Integration

The frontend automatically:
- Keeps access token in memory only (never persisted to storage)
- Sends refresh token via httpOnly cookie (automatic, no JS access)
- Attempts silent refresh on page load via cookie
- Automatically refreshes tokens on 401 responses
- Attaches `Authorization` header to all API requests
- Forgets what the last traveller left in the tab on every change of who is signed in — signing in, verifying an email, OAuth, signing out, an expired session — through one function (`forgetIdentity` in `useAuth.tsx`): the query cache, and the traveller's state kept outside it (`forgetTraveller` in `components/shared/visitRemovals.ts`: the visits their last untick removed, held for its Undo). That state also records whose it is and answers no one else
- Treats a refresh that returns another account than the tab held as such a change: the refresh cookie is every tab's, so a refresh can return the session another tab signed in, and the refresh listener in `useAuth` forgets the last traveller then too
- Never sends a request as another account than the one it was made by: `apiFetch` (`fetchUtils.ts`) reads the account the token names (`sub`) as the call starts and again before each send, and when a refresh inside the call has brought another account's token, the call fails with nothing sent (`refuseAnotherAccount`), whether the refresh came before the request or after its 401. A call made with no token in hand is made as the account the tab holds (`getHeldAccount`, written by `useAuth` once a user is committed and by its refresh listener), so a refresh that answers anyone else refuses its retry too; only a tab that has held no account, before its first refresh on page load, makes a call as no one

### Using the Auth Hook

```tsx
import { useAuth } from './hooks/useAuth';

function MyComponent() {
  const { user, isAuthenticated, isAdmin, isCurator, login, logout } = useAuth();

  if (!isAuthenticated) {
    return <LoginPrompt />;
  }

  return (
    <div>
      <p>Welcome, {user.displayName}!</p>
      {isAdmin && <AdminPanel />}
      {isCurator && <CurationTools />}
      <button onClick={logout}>Sign Out</button>
    </div>
  );
}
```

## Security Considerations

1. **JWT_SECRET**: Must be a strong, unique value in production. Never commit to version control.
2. **HTTPS**: Always use HTTPS in production for secure token transmission.
3. **HSTS**: Strict-Transport-Security header with max-age=1 year, includeSubDomains, preload.
4. **Token Storage**: Refresh token in httpOnly cookie (not accessible to JavaScript). Access token in memory only.
5. **Password Requirements**: Minimum 8 characters, maximum 128. No composition rules (per ASVS).
6. **Rate Limiting**: Auth endpoints rate-limited via `express-rate-limit`.
7. **JWT Algorithm**: Restricted to HS256 only (`algorithms: ['HS256']` in verify).
8. **OAuth Security**: One-time code exchange prevents token leakage in URLs/logs.
9. **CSRF Protection**: Three layers — Origin header verification on state-changing requests, SameSite=Strict on refresh cookie, access token in Authorization header (not cookie).
10. **Logout Invalidation**: Access token JTI blacklisted in-memory on logout (immediate effect, no 15-min window).
11. **Cache headers follow the middleware**: the middleware that puts an identity on the request is the one that says how the response may be cached. `requireAuth` marks every response it fronts `Cache-Control: private, no-store` + `Vary: Authorization` — the caller's own data, kept out of the browser's disk cache after sign-out (#710); `optionalAuth` marks its responses `private, no-cache` — public data shaped by the caller, which a shared cache may not serve to the next reader while the browser keeps its revalidation round-trip (#597). A route that needs another value declares it (ADR-0071), and the registry sets it after the middleware. Two policies let a shared cache keep the answer: a route declared `public` reads no token, so its `shared-revalidate` policy answers `public, no-cache`, and the registry refuses that policy on any route that reads one; and a gated route may declare `{ maxAge, shared: reason }`, which the admin image proxy does — `public, max-age=86400`, because what it returns is a Wikimedia Commons picture unchanged. Every other response keeps `private`. The read whose body is public reference data behind the auth gate — the GADM geometry read `GET /api/divisions/:divisionId/geometry` — says `private, no-cache`, which is the override an admin read most often needs: gated for who asks, not for what it returns. Its route declares it (`cache: 'revalidate'`, ADR-0071). The SSE streams — `GET /api/admin/wv-import/matches/:worldViewId/color-match-stream`, `GET /api/admin/wv-import/matches/:worldViewId/coverage-stream` and `GET /api/world-views/regions/:regionId/geometry/compute-stream` — say `private, no-cache` too, by their routes' declared `revalidate` policy (ADR-0071); and their token rides in the query string (`EventSource` cannot send headers), so nothing else holds a shared cache off them. The admin review images (`GET /api/admin/wv-import/water-crop/:reviewId/:componentId/:subCluster`, `GET /api/admin/wv-import/cluster-preview/:reviewId` and `GET /api/admin/wv-import/cluster-highlight/:reviewId/:label`) are fetched with the header and declare `{ maxAge: 300 }`, `private, max-age=300`. The responses handing out an access token say `private, no-store` for themselves, with the `Pragma: no-cache` RFC 6749 § 5.1 asks for beside it — the `token` cache policy their routes declare (`backend/src/api/route.ts`, ADR-0071), which `routerOf` requires of any route whose response schema declares `accessToken`: `POST /api/auth/login`, `/verify-email`, `/refresh`, `/exchange-code` and `/cancel-deletion` run before any of this, and `POST /api/auth/change-password` is behind `requireAuth` and declares it too, so all of them read alike. The reasoning is in `docs/security/SECURITY.md` § Headers.

## Adding New OAuth Providers

To add a new OAuth provider (e.g., Facebook, GitHub):

1. Install the passport strategy:
   ```bash
   npm install passport-{provider}
   npm install -D @types/passport-{provider}
   ```

2. Create strategy file in `backend/src/auth/strategies/{provider}.ts`

3. Add provider to database enum:
   ```sql
   ALTER TYPE auth_provider ADD VALUE '{provider}';
   ```

4. Declare its two routes in `authRoutes.ts`, each answering `REDIRECT`, with handlers beside Google's and Apple's in `controllers/auth/oauthController.ts` — a handler hands the request to passport inside `whenAnswered`, since passport answers with a redirect and never calls `next`:
   ```typescript
   defineRoute({
     method: 'get', path: '/{provider}', access: 'public', cache: 'no-store',
     response: REDIRECT,
     handler: startProvider,
   }),
   ```

5. Add button in `LoginDialog.tsx`, and the provider in `frontend/src/components/auth/providers.ts`: its accounts have no password, so deleting one asks for its sign-in

6. Add environment variables for client ID/secret

See `backend/src/auth/strategies/index.ts` for detailed instructions.

## Troubleshooting

### "Invalid or expired token"
- Access token has expired. The frontend should automatically refresh.
- If persists, try logging out and back in.

### "Authorization header required"
- Request is missing the `Authorization: Bearer <token>` header.
- Ensure you're logged in and the token is being attached.

### Google OAuth not working
- Verify `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set correctly.
- Check that redirect URI matches exactly in Google Console.
- Ensure the backend URL is accessible from the browser.

### Curator actions return 403
- Verify the account role is `curator` or `admin`.
- For region/source-scoped curators, verify the assignment covers the target region/source.
