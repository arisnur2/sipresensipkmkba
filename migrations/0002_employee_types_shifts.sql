-- Migration 0002: Ensure Rawat Inap shift defaults exist in settings (column upgrades run idempotently in worker/db.ts ensureSchema)

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('shift_pagi_start', '07:00'),
  ('shift_pagi_deadline', '07:30'),
  ('shift_pagi_end', '14:00'),
  ('shift_sore_start', '14:00'),
  ('shift_sore_deadline', '14:15'),
  ('shift_sore_end', '21:00'),
  ('shift_malam_start', '21:00'),
  ('shift_malam_deadline', '21:15'),
  ('shift_malam_end', '07:00');
