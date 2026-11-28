-- smoke/03-accounts.sql: Accounts (model.sql § 4): users, their providers and tokens, and what the server log may keep.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/16-accounts.sql.
-- Cases accounts-001.
-- It needs nothing from an earlier domain file: smoke.sql's helpers and the base layer (smoke/01-base.sql) are all it reads.

-- a failing CHECK puts neither the statement nor the row (an own point's coordinates) into the server log: the
-- database's settings, read by a session that opened after the schema loaded
SELECT expect('accounts-001 the log keeps no statement, no DETAIL and no parameter', current_setting('log_error_verbosity') || '/' || current_setting('log_min_error_statement') || '/' || current_setting('log_parameter_max_length_on_error') || '/' || current_setting('log_parameter_max_length') || '/' || current_setting('log_statement'), 'terse/panic/0/0/none');
