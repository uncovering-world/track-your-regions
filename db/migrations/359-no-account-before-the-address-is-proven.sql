-- 359-no-account-before-the-address-is-proven.sql
--
-- An account exists only once its address is proven (#3408, ADR-0310). Sign-up used to store the
-- account with its password first and send the link after it, so a stranger's password waited on
-- another person's address. A sign-up now holds an address and a hashed link, in sign_up_links,
-- which db/init/16-accounts.sql declares the same way, and the account is made by whoever opens
-- the link.
--
-- A letter already sent still works: each unexpired link of an unconfirmed account becomes a sign-up
-- link of the same hash, address and expiry. Then the unconfirmed accounts are deleted, with the
-- password and the name whoever signed up had typed. None ever had a session, so there is nothing of
-- a traveller's to lose, and a row that names one anyway goes or is set null by its own key
-- (docs/tech/authentication.md § What the erasure takes, and what it leaves).
--
-- Re-runnable: the table is created where it is missing, the old one is read only where it stands,
-- and a link already carried over is kept.

BEGIN;

SET LOCAL lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS sign_up_links (
    token_hash TEXT PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sign_up_links_email ON sign_up_links(email);

DO $$
BEGIN
  IF to_regclass('public.email_verification_tokens') IS NOT NULL THEN
    INSERT INTO sign_up_links (token_hash, email, expires_at, created_at)
    SELECT t.token_hash, lower(u.email), t.expires_at, coalesce(t.created_at, now())
      FROM email_verification_tokens t
      JOIN users u ON u.id = t.user_id
     WHERE u.auth_provider = 'local' AND NOT u.email_verified
       AND u.email IS NOT NULL AND t.expires_at > now()
    ON CONFLICT (token_hash) DO NOTHING;
  END IF;
END;
$$;

DELETE FROM users WHERE auth_provider = 'local' AND NOT email_verified;

DROP TABLE IF EXISTS email_verification_tokens;
DROP FUNCTION IF EXISTS cleanup_verification_tokens();

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_local_address_proven;
ALTER TABLE users ADD CONSTRAINT users_local_address_proven
    CHECK (auth_provider IS DISTINCT FROM 'local' OR email_verified);

COMMIT;
