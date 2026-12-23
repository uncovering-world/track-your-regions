-- A domain file with nothing to find, beside the legacy schema that has.
CREATE TABLE IF NOT EXISTS readings (v int CHECK (v > 0));
