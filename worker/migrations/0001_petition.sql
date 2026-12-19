-- Dedicated petition database. Never attach this database to study exports.
CREATE TABLE signatures (
  id INTEGER PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email_hash TEXT NOT NULL UNIQUE,
  email TEXT,
  zip TEXT NOT NULL CHECK (length(zip) = 5 AND zip NOT GLOB '*[^0-9]*'),
  note TEXT CHECK (length(note) <= 500),
  updates_opt_in INTEGER NOT NULL CHECK (updates_opt_in IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('pending','verified')),
  token_hash TEXT UNIQUE,
  token_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  verified_at INTEGER,
  signature_number INTEGER UNIQUE,
  CHECK (email IS NULL OR updates_opt_in = 1),
  CHECK ((status = 'pending' AND token_hash IS NOT NULL AND token_expires_at IS NOT NULL
          AND verified_at IS NULL AND signature_number IS NULL)
      OR (status = 'verified' AND token_hash IS NULL AND token_expires_at IS NULL
          AND verified_at IS NOT NULL AND signature_number IS NOT NULL))
);
CREATE INDEX signature_status ON signatures(status);
CREATE TABLE rate_limits (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
