-- CRN volunteer applications: initial schema (Cloudflare D1 / SQLite).
-- Apply with: npx wrangler d1 execute <db> --remote --file=migrations/0001_init.sql
-- or paste into the D1 console in the Cloudflare dashboard.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS teams (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  slug        TEXT NOT NULL UNIQUE,
  description TEXT,
  active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Who manages which team (Google Workspace emails, @crninfo.org).
CREATE TABLE IF NOT EXISTS team_managers (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  email   TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY (team_id, email)
);

-- Admins see every team and manage teams and managers.
CREATE TABLE IF NOT EXISTS admins (
  email TEXT PRIMARY KEY COLLATE NOCASE
);

CREATE TABLE IF NOT EXISTS applications (
  id                       TEXT PRIMARY KEY,           -- random UUID
  created_at               TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  team_id                  INTEGER NOT NULL REFERENCES teams(id),
  status                   TEXT NOT NULL DEFAULT 'new'
                             CHECK (status IN ('new', 'contacted', 'accepted', 'waitlisted', 'declined')),
  name                     TEXT NOT NULL,
  email                    TEXT NOT NULL,
  phone                    TEXT NOT NULL,
  address                  TEXT NOT NULL,
  preferred_language       TEXT NOT NULL,
  referred_by              TEXT NOT NULL,
  drives                   INTEGER NOT NULL CHECK (drives IN (0, 1)),
  vehicle_type             TEXT,
  vehicle_make_model       TEXT,
  has_physical_limitations INTEGER NOT NULL CHECK (has_physical_limitations IN (0, 1)),
  physical_limitations     TEXT,
  availability             TEXT NOT NULL,              -- JSON array, e.g. ["Monday AM","Friday PM"]
  comments                 TEXT
);

CREATE INDEX IF NOT EXISTS applications_team_status_created
  ON applications (team_id, status, created_at DESC);

-- Other adults in the household who will participate.
CREATE TABLE IF NOT EXISTS additional_adults (
  id             INTEGER PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  position       INTEGER NOT NULL,
  name           TEXT NOT NULL,
  drives         INTEGER CHECK (drives IN (0, 1))
);

CREATE INDEX IF NOT EXISTS additional_adults_application
  ON additional_adults (application_id);

-- Audit trail: submissions, status changes, notes, reassignments, views.
CREATE TABLE IF NOT EXISTS application_events (
  id             INTEGER PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actor_email    TEXT,                                -- NULL for the public submission
  type           TEXT NOT NULL,                       -- submitted | status_change | note | reassigned | viewed
  detail         TEXT                                 -- JSON
);

CREATE INDEX IF NOT EXISTS application_events_application
  ON application_events (application_id, at);
