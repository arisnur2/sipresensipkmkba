-- Migration 0003: Add pustu_locations master GPS table and gps_verification_enabled default

CREATE TABLE IF NOT EXISTS pustu_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL COLLATE NOCASE,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  radius_meters INTEGER NOT NULL DEFAULT 150,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO settings (key, value) VALUES ('gps_verification_enabled', '0');
