-- An account its owner asked to delete (#1176, ADR-0225 decision 47, ADR-0282): hidden and signed out
-- from that moment, erased 14 days later by backend/src/services/accountDeletion.ts, and until then
-- its owner may cancel or erase it at once. The column and its partial index are 01-schema.sql's.
COMMENT ON COLUMN users.deletion_requested_at IS 'When the owner asked for the account to be deleted (#1176): from then on it starts no session and nobody else sees whose it is, and 14 days later its row is deleted. NULL on every other account, and again once the owner cancels. Written by services/accountDeletion.ts alone.';

-- Class (a): somebody can always administer the catalogue. It refuses the change that would leave no
-- admin a person can sign in as: a demotion, a deletion asked for, or the delete of the last one. An
-- admin waiting to be erased is not one who remains, and neither is one no sign-in accepts: with no
-- password and no sign-in provider, such as the build's own account (ADR-0257), or with a password
-- alone and an address never verified, which the sign-in by password refuses.
-- The key orders two admins who ask at once: the second waits here for the first to commit, and its
-- read below, a statement of its own, then sees that the first is going. It is taken with the
-- admin's own row held and nothing is taken after it, so it closes no cycle.
CREATE OR REPLACE FUNCTION keep_one_admin() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  administers boolean;
  another_does boolean;
BEGIN
  IF OLD.role = 'admin' AND OLD.deletion_requested_at IS NULL
     AND (TG_OP = 'DELETE' OR NEW.role <> 'admin' OR NEW.deletion_requested_at IS NOT NULL) THEN
    PERFORM pg_advisory_xact_lock(1176, 0);
    SELECT bool_or(u.id = OLD.id), bool_or(u.id <> OLD.id) INTO administers, another_does
      FROM users u
     WHERE u.role = 'admin' AND u.deletion_requested_at IS NULL
       AND ((u.password_hash IS NOT NULL AND u.email_verified) OR u.provider_id IS NOT NULL
            OR EXISTS (SELECT 1 FROM user_auth_providers p WHERE p.user_id = u.id));
    IF administers AND NOT another_does THEN
      RAISE EXCEPTION 'user % is the last admin: make another account an admin first', OLD.id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'keep_one_admin';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_keep_one_admin ON users;
CREATE TRIGGER trg_keep_one_admin
    BEFORE UPDATE OF role, deletion_requested_at OR DELETE ON users
    FOR EACH ROW EXECUTE FUNCTION keep_one_admin();

-- It references no account on purpose: it outlives the row it is about. An access token is valid for
-- its 15 minutes whatever the database says, so the refusal of an account erased at once has to
-- survive both the account and a restart. It holds an account's number and a moment, nothing else.
CREATE TABLE IF NOT EXISTS access_token_cuts (
    user_id INTEGER PRIMARY KEY,
    cut_at TIMESTAMPTZ NOT NULL
);

COMMENT ON TABLE access_token_cuts IS 'The accounts whose access tokens issued up to a moment are refused, since the account was asked to be deleted then (#1176, ADR-0282). Written by services/accountDeletion.ts in the request''s own transaction, read by it when the server starts, and deleted by its hourly pass once a token of that moment has expired.';
COMMENT ON COLUMN access_token_cuts.user_id IS 'The account, by its number alone: no key, since the row stays when the account is erased.';
COMMENT ON COLUMN access_token_cuts.cut_at IS 'The moment of the request by the server''s clock, which dates its tokens too: one issued at it or before is refused.';
