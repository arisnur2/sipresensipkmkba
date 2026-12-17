-- Migration 0001: Initial schema & default settings for SIPRESENSI UPT Puskesmas Kebonagung (Cloudflare D1)

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nip_nik TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  jabatan TEXT NOT NULL,
  unit_poli TEXT NOT NULL,
  status_pegawai TEXT NOT NULL DEFAULT 'PNS',
  role TEXT NOT NULL DEFAULT 'pegawai',
  jenis_karyawan TEXT NOT NULL DEFAULT 'induk',
  lokasi_tugas TEXT NOT NULL DEFAULT 'UPT Puskesmas Kebonagung',
  lokasi_lat REAL,
  lokasi_lng REAL,
  lokasi_radius_m INTEGER,
  password_hash TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attendance_date TEXT NOT NULL,
  shift_type TEXT NOT NULL DEFAULT 'reguler',
  check_in_time TEXT,
  check_in_lat REAL,
  check_in_lng REAL,
  check_in_distance_m REAL,
  check_in_accuracy_m REAL,
  check_in_status TEXT NOT NULL,
  check_in_note TEXT,
  check_out_time TEXT,
  check_out_lat REAL,
  check_out_lng REAL,
  check_out_distance_m REAL,
  check_out_note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, attendance_date)
);

CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  event_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  location_name TEXT NOT NULL,
  require_gps INTEGER NOT NULL DEFAULT 1,
  custom_lat REAL,
  custom_lng REAL,
  radius_meters INTEGER NOT NULL DEFAULT 150,
  reminder_minutes INTEGER NOT NULL DEFAULT 15,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Hadir',
  checked_in_at TEXT NOT NULL,
  lat REAL,
  lng REAL,
  distance_m REAL,
  accuracy_m REAL,
  note TEXT,
  UNIQUE(schedule_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_users_role_active ON users(role, is_active);
CREATE INDEX IF NOT EXISTS idx_daily_date ON daily_attendance(attendance_date);
CREATE INDEX IF NOT EXISTS idx_daily_user_date ON daily_attendance(user_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_schedules_date ON schedules(event_date, start_time);
CREATE INDEX IF NOT EXISTS idx_schedules_category ON schedules(category);
CREATE INDEX IF NOT EXISTS idx_activity_schedule ON activity_attendance(schedule_id);
CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_attendance(user_id);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('puskesmas_name', 'UPT Puskesmas Kebonagung'),
  ('puskesmas_address', 'Jl. Raya Kebonagung No. 12, Kec. Kebonagung, Kab. Pacitan, Jawa Timur 63561'),
  ('lat', '-8.2108'),
  ('lng', '111.1247'),
  ('radius_meters', '150'),
  ('checkin_start', '06:30'),
  ('checkin_deadline', '07:30'),
  ('checkout_start', '14:00'),
  ('shift_pagi_start', '07:00'),
  ('shift_pagi_deadline', '07:30'),
  ('shift_pagi_end', '14:00'),
  ('shift_sore_start', '14:00'),
  ('shift_sore_deadline', '14:15'),
  ('shift_sore_end', '21:00'),
  ('shift_malam_start', '21:00'),
  ('shift_malam_deadline', '21:15'),
  ('shift_malam_end', '07:00'),
  ('reminder_minutes', '15'),
  ('workdays', '1,2,3,4,5,6');
