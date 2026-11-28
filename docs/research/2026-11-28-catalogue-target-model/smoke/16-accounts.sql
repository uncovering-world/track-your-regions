-- smoke/16-accounts.sql: Accounts (model.sql § 4): users, their providers and tokens, and what the server log may keep.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/03-accounts.sql.
-- Cases accounts-002 to accounts-004.
-- It needs nothing from an earlier domain file: smoke.sql's helpers and the base layer (smoke/01-base.sql) are all it reads.

-- the kept account and admin tables' keys are identities, as every other table's
SELECT expect('accounts-002 users, their providers and tokens, curator scopes and accepted checks are keyed by an identity',
  (SELECT string_agg(DISTINCT is_identity || ':' || identity_generation, ',') FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'id'
      AND table_name IN ('users', 'user_auth_providers', 'refresh_tokens', 'email_verification_tokens', 'curator_assignments', 'data_assertion_acceptances'))
  || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'id' AND is_identity = 'YES'
              AND table_name IN ('users', 'user_auth_providers', 'refresh_tokens', 'email_verification_tokens', 'curator_assignments', 'data_assertion_acceptances')),
  'YES:BY DEFAULT/6');

-- the settings that keep a refused row's coordinates out of the log are checked where the backend starts
BEGIN;
SELECT expect('accounts-003 every log setting holds in this session', (SELECT coalesce(string_agg(name, ','), 'none') FROM log_settings() WHERE held <> expected), 'none');
SET LOCAL log_min_error_statement = error; -- a database restored without its own settings, on a server that logs statements
SELECT expect('accounts-004 a setting that differs is named, and the backend refuses to start', (SELECT string_agg(name || '=' || held, ',') FROM log_settings() WHERE held <> expected), 'log_min_error_statement=error');
ROLLBACK;
