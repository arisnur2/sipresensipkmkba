import { generateRandomHex, hashPassword } from './crypto.ts';
import type {
  ActivityAttendanceRow,
  ActivityCategory,
  D1Database,
  D1PreparedStatement,
  DailyAttendanceRow,
  DailyStatus,
  EmployeeCategory,
  EmployeeMonthlyRecap,
  MonthlyRecapResponse,
  PuskesmasSettings,
  SafeUser,
  ScheduleRow,
  ShiftType,
  UserRow,
  WorkerEnv,
} from './types.ts';

const DEFAULT_SETTINGS: Record<string, string> = {
  puskesmas_name: 'UPT Puskesmas Kebonagung',
  puskesmas_address:
    'Jl. Raya Kebonagung No. 12, Kec. Kebonagung, Kab. Pacitan, Jawa Timur 63561',
  lat: '-8.2108',
  lng: '111.1247',
  radius_meters: '150',
  gps_verification_enabled: '0',
  checkin_start: '06:30',
  checkin_deadline: '07:30',
  checkout_start: '14:00',
  shift_pagi_start: '07:00',
  shift_pagi_deadline: '07:30',
  shift_pagi_end: '14:00',
  shift_sore_start: '14:00',
  shift_sore_deadline: '14:15',
  shift_sore_end: '21:00',
  shift_malam_start: '21:00',
  shift_malam_deadline: '21:15',
  shift_malam_end: '07:00',
  reminder_minutes: '15',
  workdays: '1,2,3,4,5,6',
};

const INTERNAL_SECRET_KEY = '__jwt_secret';

const CATEGORY_LABELS: Record<ActivityCategory, string> = {
  apel: 'Apel',
  rapat: 'Rapat',
  phbn: 'Peringatan Hari Besar Nasional',
  kerja_bhakti: 'Kerja Bhakti',
  senam_pagi: 'Senam Pagi',
  wisata: 'Wisata Puskesmas',
  lainnya: 'Kegiatan Lainnya',
};

let schemaReadyPromise: Promise<void> | null = null;

export async function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const statements: D1PreparedStatement[] = [
        db.prepare(`CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS users (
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
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS daily_attendance (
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
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS schedules (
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
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS activity_attendance (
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
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS pustu_locations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT UNIQUE NOT NULL COLLATE NOCASE,
          lat REAL NOT NULL,
          lng REAL NOT NULL,
          radius_meters INTEGER NOT NULL DEFAULT 150,
          created_at TEXT NOT NULL
        )`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_users_role_active ON users(role, is_active)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_daily_date ON daily_attendance(attendance_date)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_daily_user_date ON daily_attendance(user_id, attendance_date)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_schedules_date ON schedules(event_date, start_time)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_schedules_category ON schedules(category)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_activity_schedule ON activity_attendance(schedule_id)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_attendance(user_id)`),
        ...Object.entries(DEFAULT_SETTINGS).map(([k, v]) =>
          db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind(k, v)
        ),
      ];
      await db.batch(statements);

      // Idempotent column upgrades for pre-existing D1 databases
      const [userCols, dailyCols] = await Promise.all([
        db.prepare('PRAGMA table_info(users)').all<{ name: string }>(),
        db.prepare('PRAGMA table_info(daily_attendance)').all<{ name: string }>(),
      ]);
      const uSet = new Set(userCols.results.map((c) => c.name));
      const dSet = new Set(dailyCols.results.map((c) => c.name));
      const alterStmts: D1PreparedStatement[] = [];
      if (!uSet.has('jenis_karyawan')) {
        alterStmts.push(
          db.prepare("ALTER TABLE users ADD COLUMN jenis_karyawan TEXT NOT NULL DEFAULT 'induk'")
        );
      }
      if (!uSet.has('lokasi_tugas')) {
        alterStmts.push(
          db.prepare(
            "ALTER TABLE users ADD COLUMN lokasi_tugas TEXT NOT NULL DEFAULT 'UPT Puskesmas Kebonagung'"
          )
        );
      }
      if (!uSet.has('lokasi_lat')) {
        alterStmts.push(db.prepare('ALTER TABLE users ADD COLUMN lokasi_lat REAL'));
      }
      if (!uSet.has('lokasi_lng')) {
        alterStmts.push(db.prepare('ALTER TABLE users ADD COLUMN lokasi_lng REAL'));
      }
      if (!uSet.has('lokasi_radius_m')) {
        alterStmts.push(db.prepare('ALTER TABLE users ADD COLUMN lokasi_radius_m INTEGER'));
      }
      if (!dSet.has('shift_type')) {
        alterStmts.push(
          db.prepare(
            "ALTER TABLE daily_attendance ADD COLUMN shift_type TEXT NOT NULL DEFAULT 'reguler'"
          )
        );
      }
      if (alterStmts.length > 0) {
        await db.batch(alterStmts);
      }

      // Auto-seed pustu_locations from existing pustu_polindes users with coordinates
      const pustuUsersRes = await db
        .prepare(
          `SELECT TRIM(lokasi_tugas) AS name, lokasi_lat, lokasi_lng, lokasi_radius_m, created_at
           FROM users
           WHERE jenis_karyawan = 'pustu_polindes'
             AND lokasi_lat IS NOT NULL
             AND lokasi_lng IS NOT NULL
             AND TRIM(lokasi_tugas) != ''`
        )
        .all<{
          name: string;
          lokasi_lat: number;
          lokasi_lng: number;
          lokasi_radius_m: number | null;
          created_at: string;
        }>();
      const seedLocStmts: D1PreparedStatement[] = [];
      for (const row of pustuUsersRes.results) {
        if (Number.isFinite(row.lokasi_lat) && Number.isFinite(row.lokasi_lng)) {
          seedLocStmts.push(
            db
              .prepare(
                `INSERT OR IGNORE INTO pustu_locations (name, lat, lng, radius_meters, created_at)
                 VALUES (?, ?, ?, ?, ?)`
              )
              .bind(
                row.name,
                row.lokasi_lat,
                row.lokasi_lng,
                Math.max(25, Math.min(10000, Math.round(row.lokasi_radius_m || 150))),
                row.created_at || new Date().toISOString()
              )
          );
        }
      }
      if (seedLocStmts.length > 0) {
        await db.batch(seedLocStmts);
      }
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}

export function getJakartaNow(): {
  dateStr: string;
  timeStr: string;
  hmStr: string;
  year: number;
  month: number;
  day: number;
  weekday: number;
} {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const timeStr = `${hour}:${map.minute}:${map.second}`;
  const hmStr = `${hour}:${map.minute}`;
  const jakartaDate = new Date(`${dateStr}T12:00:00+07:00`);
  return {
    dateStr,
    timeStr,
    hmStr,
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    weekday: jakartaDate.getUTCDay(),
  };
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function getMonthDates(year: number, month: number): string[] {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const res: string[] = [];
  const mm = String(month).padStart(2, '0');
  for (let d = 1; d <= daysInMonth; d++) {
    res.push(`${year}-${mm}-${String(d).padStart(2, '0')}`);
  }
  return res;
}

export function normalizeEmployeeCategory(val: unknown): EmployeeCategory {
  if (val === 'pustu_polindes' || val === 'rawat_inap') return val;
  return 'induk';
}

export function resolveEmployeeGpsTarget(
  user: UserRow,
  settings: PuskesmasSettings
):
  | { ok: true; lat: number; lng: number; radius: number; locationName: string }
  | { ok: false; error: string } {
  if (user.jenis_karyawan === 'pustu_polindes') {
    if (
      user.lokasi_lat === null ||
      user.lokasi_lng === null ||
      !Number.isFinite(user.lokasi_lat) ||
      !Number.isFinite(user.lokasi_lng)
    ) {
      return {
        ok: false,
        error: `Titik GPS gedung ${user.lokasi_tugas || 'Pustu / Polindes Desa'} Anda belum diatur oleh Admin Tata Usaha.`,
      };
    }
    return {
      ok: true,
      lat: user.lokasi_lat,
      lng: user.lokasi_lng,
      radius: user.lokasi_radius_m || settings.radius_meters,
      locationName: user.lokasi_tugas || 'Pustu / Polindes Desa',
    };
  }

  return {
    ok: true,
    lat: settings.lat,
    lng: settings.lng,
    radius: settings.radius_meters,
    locationName: settings.puskesmas_name,
  };
}

export function resolveShiftSchedule(
  user: UserRow,
  requestedShift: unknown,
  settings: PuskesmasSettings,
  hmStr: string
):
  | { ok: true; shiftType: ShiftType; label: string; deadline: string; isLate: boolean }
  | { ok: false; error: string } {
  if (user.jenis_karyawan === 'rawat_inap') {
    const cleanShift =
      requestedShift === 'pagi' || requestedShift === 'sore' || requestedShift === 'malam'
        ? requestedShift
        : null;
    if (!cleanShift) {
      return {
        ok: false,
        error:
          'Pegawai Rawat Inap wajib memilih shift tugas (Shift Pagi, Shift Sore, atau Shift Malam).',
      };
    }
    if (cleanShift === 'pagi') {
      return {
        ok: true,
        shiftType: 'pagi',
        label: 'Shift Pagi',
        deadline: settings.shift_pagi_deadline,
        isLate: hmStr > settings.shift_pagi_deadline,
      };
    }
    if (cleanShift === 'sore') {
      return {
        ok: true,
        shiftType: 'sore',
        label: 'Shift Sore',
        deadline: settings.shift_sore_deadline,
        isLate: hmStr > settings.shift_sore_deadline,
      };
    }
    return {
      ok: true,
      shiftType: 'malam',
      label: 'Shift Malam',
      deadline: settings.shift_malam_deadline,
      isLate: hmStr < '12:00' ? true : hmStr > settings.shift_malam_deadline,
    };
  }

  return {
    ok: true,
    shiftType: 'reguler',
    label: user.jenis_karyawan === 'pustu_polindes' ? 'Pustu / Polindes' : 'Reguler Induk',
    deadline: settings.checkin_deadline,
    isLate: hmStr > settings.checkin_deadline,
  };
}

export function toSafeUser(row: UserRow): SafeUser {
  const jenis = normalizeEmployeeCategory(row.jenis_karyawan);
  return {
    id: row.id,
    nip_nik: row.nip_nik,
    name: row.name,
    jabatan: row.jabatan,
    unit_poli: row.unit_poli,
    status_pegawai: row.status_pegawai,
    role: row.role,
    jenis_karyawan: jenis,
    lokasi_tugas: row.lokasi_tugas || 'UPT Puskesmas Kebonagung',
    lokasi_lat: row.lokasi_lat ?? null,
    lokasi_lng: row.lokasi_lng ?? null,
    lokasi_radius_m: row.lokasi_radius_m ?? null,
    has_password: Boolean(row.password_hash),
    is_active: row.is_active === 1,
    created_at: row.created_at,
  };
}

export async function getSettings(db: D1Database): Promise<PuskesmasSettings> {
  const res = await db
    .prepare('SELECT key, value FROM settings WHERE key != ?')
    .bind(INTERNAL_SECRET_KEY)
    .all<{ key: string; value: string }>();

  const map: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const r of res.results) {
    map[r.key] = r.value;
  }

  return {
    puskesmas_name: map.puskesmas_name,
    puskesmas_address: map.puskesmas_address,
    lat: Number(map.lat),
    lng: Number(map.lng),
    radius_meters: Number(map.radius_meters),
    gps_verification_enabled:
      map.gps_verification_enabled === '1' || map.gps_verification_enabled === 'true',
    checkin_start: map.checkin_start,
    checkin_deadline: map.checkin_deadline,
    checkout_start: map.checkout_start,
    shift_pagi_start: map.shift_pagi_start,
    shift_pagi_deadline: map.shift_pagi_deadline,
    shift_pagi_end: map.shift_pagi_end,
    shift_sore_start: map.shift_sore_start,
    shift_sore_deadline: map.shift_sore_deadline,
    shift_sore_end: map.shift_sore_end,
    shift_malam_start: map.shift_malam_start,
    shift_malam_deadline: map.shift_malam_deadline,
    shift_malam_end: map.shift_malam_end,
    reminder_minutes: Number(map.reminder_minutes),
    workdays: map.workdays
      .split(',')
      .map((n) => Number(n.trim()))
      .filter((n) => !Number.isNaN(n)),
  };
}

export async function updateSettings(
  db: D1Database,
  patch: Partial<PuskesmasSettings>
): Promise<PuskesmasSettings> {
  const stmts: D1PreparedStatement[] = [];
  const upsertSql =
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value';

  if (patch.puskesmas_name !== undefined) {
    stmts.push(
      db.prepare(upsertSql).bind('puskesmas_name', String(patch.puskesmas_name).trim().slice(0, 120))
    );
  }
  if (patch.puskesmas_address !== undefined) {
    stmts.push(
      db
        .prepare(upsertSql)
        .bind('puskesmas_address', String(patch.puskesmas_address).trim().slice(0, 240))
    );
  }
  if (patch.lat !== undefined && Number.isFinite(patch.lat)) {
    stmts.push(db.prepare(upsertSql).bind('lat', String(patch.lat)));
  }
  if (patch.lng !== undefined && Number.isFinite(patch.lng)) {
    stmts.push(db.prepare(upsertSql).bind('lng', String(patch.lng)));
  }
  if (patch.radius_meters !== undefined && Number.isFinite(patch.radius_meters)) {
    stmts.push(
      db
        .prepare(upsertSql)
        .bind('radius_meters', String(Math.max(25, Math.min(10000, Math.round(patch.radius_meters)))))
    );
  }
  if (patch.gps_verification_enabled !== undefined) {
    stmts.push(
      db
        .prepare(upsertSql)
        .bind('gps_verification_enabled', patch.gps_verification_enabled ? '1' : '0')
    );
  }
  if (patch.checkin_start !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('checkin_start', String(patch.checkin_start)));
  }
  if (patch.checkin_deadline !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('checkin_deadline', String(patch.checkin_deadline)));
  }
  if (patch.checkout_start !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('checkout_start', String(patch.checkout_start)));
  }
  if (patch.shift_pagi_start !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('shift_pagi_start', String(patch.shift_pagi_start)));
  }
  if (patch.shift_pagi_deadline !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('shift_pagi_deadline', String(patch.shift_pagi_deadline)));
  }
  if (patch.shift_pagi_end !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('shift_pagi_end', String(patch.shift_pagi_end)));
  }
  if (patch.shift_sore_start !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('shift_sore_start', String(patch.shift_sore_start)));
  }
  if (patch.shift_sore_deadline !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('shift_sore_deadline', String(patch.shift_sore_deadline)));
  }
  if (patch.shift_sore_end !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('shift_sore_end', String(patch.shift_sore_end)));
  }
  if (patch.shift_malam_start !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('shift_malam_start', String(patch.shift_malam_start)));
  }
  if (patch.shift_malam_deadline !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('shift_malam_deadline', String(patch.shift_malam_deadline)));
  }
  if (patch.shift_malam_end !== undefined) {
    stmts.push(db.prepare(upsertSql).bind('shift_malam_end', String(patch.shift_malam_end)));
  }
  if (patch.reminder_minutes !== undefined && Number.isFinite(patch.reminder_minutes)) {
    stmts.push(
      db
        .prepare(upsertSql)
        .bind(
          'reminder_minutes',
          String(Math.max(5, Math.min(180, Math.round(patch.reminder_minutes))))
        )
    );
  }
  if (patch.workdays !== undefined && Array.isArray(patch.workdays)) {
    stmts.push(db.prepare(upsertSql).bind('workdays', patch.workdays.join(',')));
  }

  if (stmts.length > 0) {
    await db.batch(stmts);
  }
  return getSettings(db);
}

export async function getOrCreateSessionSecret(
  db: D1Database,
  env: WorkerEnv
): Promise<string> {
  const fromEnv = (env.SESSION_SECRET || '').trim();
  if (fromEnv.length >= 16) {
    return fromEnv;
  }

  const existing = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind(INTERNAL_SECRET_KEY)
    .first<{ value: string }>();

  if (existing && existing.value.length >= 32) {
    return existing.value;
  }

  const generated = generateRandomHex(32);
  await db
    .prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
    .bind(INTERNAL_SECRET_KEY, generated)
    .run();

  const finalRow = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind(INTERNAL_SECRET_KEY)
    .first<{ value: string }>();

  return finalRow?.value || generated;
}

export async function hasClaimedAdmin(db: D1Database): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND password_hash IS NOT NULL AND is_active = 1"
    )
    .first<{ c: number }>();
  return Number(row?.c || 0) > 0;
}

async function runBatched(db: D1Database, stmts: D1PreparedStatement[]): Promise<void> {
  const chunkSize = 50;
  for (let i = 0; i < stmts.length; i += chunkSize) {
    await db.batch(stmts.slice(i, i + chunkSize));
  }
}

export async function computeMonthlyRecap(
  db: D1Database,
  year: number,
  month: number,
  onlyUserId?: number,
  dateFilter?: string
): Promise<MonthlyRecapResponse> {
  const settings = await getSettings(db);
  const now = getJakartaNow();
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const validDateFilter =
    dateFilter && /^\d{4}-\d{2}-\d{2}$/.test(dateFilter) && dateFilter.startsWith(monthPrefix)
      ? dateFilter
      : null;
  const datePattern = validDateFilter || `${monthPrefix}%`;
  const allDates = getMonthDates(year, month);

  const workdayDates = allDates.filter((d) => {
    const dt = new Date(`${d}T12:00:00+07:00`);
    return settings.workdays.includes(dt.getUTCDay());
  });

  const elapsedWorkdayDates = workdayDates.filter((d) => {
    if (year < now.year || (year === now.year && month < now.month)) return true;
    if (year > now.year || (year === now.year && month > now.month)) return false;
    return d <= now.dateStr;
  });

  const workingDaysElapsed = validDateFilter ? 1 : elapsedWorkdayDates.length;

  const [usersRes, dailyRes, activityRes, schedulesRes] = await Promise.all([
    onlyUserId
      ? db
          .prepare('SELECT * FROM users WHERE id = ? AND is_active = 1 ORDER BY name ASC')
          .bind(onlyUserId)
          .all<UserRow>()
      : db
          .prepare('SELECT * FROM users WHERE is_active = 1 ORDER BY name ASC')
          .all<UserRow>(),
    onlyUserId
      ? db
          .prepare(
            'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date LIKE ?'
          )
          .bind(onlyUserId, datePattern)
          .all<DailyAttendanceRow>()
      : db
          .prepare('SELECT * FROM daily_attendance WHERE attendance_date LIKE ?')
          .bind(datePattern)
          .all<DailyAttendanceRow>(),
    onlyUserId
      ? db
          .prepare(
            `SELECT aa.*, s.event_date
             FROM activity_attendance aa
             JOIN schedules s ON s.id = aa.schedule_id
             WHERE aa.user_id = ? AND s.event_date LIKE ?`
          )
          .bind(onlyUserId, datePattern)
          .all<ActivityAttendanceRow & { event_date: string }>()
      : db
          .prepare(
            `SELECT aa.*, s.event_date
             FROM activity_attendance aa
             JOIN schedules s ON s.id = aa.schedule_id
             WHERE s.event_date LIKE ?`
          )
          .bind(datePattern)
          .all<ActivityAttendanceRow & { event_date: string }>(),
    db
      .prepare('SELECT * FROM schedules WHERE event_date LIKE ?')
      .bind(datePattern)
      .all<ScheduleRow>(),
  ]);

  const users = usersRes.results;
  const dailyLogs = dailyRes.results;
  const activityLogs = activityRes.results;
  const monthSchedules = schedulesRes.results;

  const dailyByUser = new Map<number, DailyAttendanceRow[]>();
  for (const log of dailyLogs) {
    const arr = dailyByUser.get(log.user_id) || [];
    arr.push(log);
    dailyByUser.set(log.user_id, arr);
  }

  const activityByUser = new Map<number, ActivityAttendanceRow[]>();
  for (const log of activityLogs) {
    const arr = activityByUser.get(log.user_id) || [];
    arr.push(log);
    activityByUser.set(log.user_id, arr);
  }

  const employees: EmployeeMonthlyRecap[] = users.map((u) => {
    const uDaily = dailyByUser.get(u.id) || [];
    const uAct = activityByUser.get(u.id) || [];

    let tepat_waktu = 0;
    let terlambat = 0;
    let tugas_luar = 0;
    let izin_sakit = 0;
    let totalMinutes = 0;

    for (const d of uDaily) {
      if (d.check_in_status === 'Tepat Waktu') tepat_waktu++;
      else if (d.check_in_status === 'Terlambat') terlambat++;
      else if (d.check_in_status === 'Tugas Luar') tugas_luar++;
      else if (d.check_in_status === 'Izin' || d.check_in_status === 'Sakit') izin_sakit++;

      if (d.check_in_time && d.check_out_time) {
        const [ih, im] = d.check_in_time.split(':').map(Number);
        const [oh, om] = d.check_out_time.split(':').map(Number);
        let diff = oh * 60 + om - (ih * 60 + im);
        if (diff < 0 && d.shift_type === 'malam') diff += 1440;
        if (diff > 0) totalMinutes += diff;
      } else if (
        d.check_in_time &&
        (d.check_in_status === 'Tepat Waktu' ||
          d.check_in_status === 'Terlambat' ||
          d.check_in_status === 'Tugas Luar')
      ) {
        totalMinutes += 420;
      }
    }

    const hadir_harian = tepat_waktu + terlambat + tugas_luar;
    const countCat = (cat: ActivityCategory) =>
      uAct.filter((a) => a.category === cat && (a.status === 'Hadir' || a.status === 'Tugas Luar'))
        .length;

    const apel_hadir = countCat('apel');
    const rapat_hadir = countCat('rapat');
    const phbn_hadir = countCat('phbn');
    const kerja_bhakti_hadir = countCat('kerja_bhakti');
    const senam_pagi_hadir = countCat('senam_pagi');
    const wisata_hadir = countCat('wisata');
    const lainnya_hadir = countCat('lainnya');
    const total_kegiatan_hadir =
      apel_hadir +
      rapat_hadir +
      phbn_hadir +
      kerja_bhakti_hadir +
      senam_pagi_hadir +
      wisata_hadir +
      lainnya_hadir;

    const denom = Math.max(1, workingDaysElapsed);
    const persentase_kehadiran = Math.min(
      100,
      Math.round((hadir_harian / denom) * 1000) / 10
    );

    return {
      user_id: u.id,
      nip_nik: u.nip_nik,
      name: u.name,
      jabatan: u.jabatan,
      unit_poli: u.unit_poli,
      status_pegawai: u.status_pegawai,
      role: u.role,
      jenis_karyawan: normalizeEmployeeCategory(u.jenis_karyawan),
      lokasi_tugas: u.lokasi_tugas || 'UPT Puskesmas Kebonagung',
      hari_kerja: workingDaysElapsed,
      hadir_harian,
      tepat_waktu,
      terlambat,
      tugas_luar,
      izin_sakit,
      total_jam_kerja: Math.round((totalMinutes / 60) * 10) / 10,
      apel_hadir,
      rapat_hadir,
      phbn_hadir,
      kerja_bhakti_hadir,
      senam_pagi_hadir,
      wisata_hadir,
      lainnya_hadir,
      total_kegiatan_hadir,
      persentase_kehadiran,
    };
  });

  const dailyByDate = new Map<string, DailyAttendanceRow[]>();
  for (const log of dailyLogs) {
    const arr = dailyByDate.get(log.attendance_date) || [];
    arr.push(log);
    dailyByDate.set(log.attendance_date, arr);
  }

  const daily_trend = allDates.map((date) => {
    const list = dailyByDate.get(date) || [];
    return {
      date,
      day: Number(date.slice(-2)),
      tepat_waktu: list.filter((x) => x.check_in_status === 'Tepat Waktu').length,
      terlambat: list.filter((x) => x.check_in_status === 'Terlambat').length,
      tugas_luar: list.filter((x) => x.check_in_status === 'Tugas Luar').length,
      izin_sakit: list.filter(
        (x) => x.check_in_status === 'Izin' || x.check_in_status === 'Sakit'
      ).length,
    };
  });

  const categories: ActivityCategory[] = [
    'apel',
    'rapat',
    'phbn',
    'kerja_bhakti',
    'senam_pagi',
    'wisata',
    'lainnya',
  ];
  const category_breakdown = categories.map((cat) => ({
    category: cat,
    label: CATEGORY_LABELS[cat],
    scheduled_count: monthSchedules.filter((s) => s.category === cat).length,
    attended_count: activityLogs.filter(
      (a) => a.category === cat && (a.status === 'Hadir' || a.status === 'Tugas Luar')
    ).length,
  }));

  const total_employees = employees.length;
  const avg_attendance_pct =
    total_employees > 0
      ? Math.round(
          (employees.reduce((acc, e) => acc + e.persentase_kehadiran, 0) /
            total_employees) *
            10
        ) / 10
      : 0;

  return {
    year,
    month,
    selected_date: validDateFilter,
    working_days_elapsed: workingDaysElapsed,
    total_working_days_in_month: workdayDates.length,
    employees,
    daily_trend,
    category_breakdown,
    totals: {
      total_employees,
      avg_attendance_pct,
      total_tepat_waktu: employees.reduce((a, b) => a + b.tepat_waktu, 0),
      total_terlambat: employees.reduce((a, b) => a + b.terlambat, 0),
      total_izin_sakit: employees.reduce((a, b) => a + b.izin_sakit, 0),
      total_tugas_luar: employees.reduce((a, b) => a + b.tugas_luar, 0),
      total_activity_checkins: employees.reduce((a, b) => a + b.total_kegiatan_hadir, 0),
    },
  };
}

export async function seedDemoData(
  db: D1Database,
  adminUserId: number
): Promise<{ seededUsers: number; seededSchedules: number }> {
  const existingStaffRow = await db
    .prepare('SELECT COUNT(*) as c FROM users')
    .first<{ c: number }>();
  const existingStaffCount = Number(existingStaffRow?.c || 0);

  const now = getJakartaNow();
  const createdAt = `${now.dateStr} ${now.timeStr}`;
  const settings = await getSettings(db);

  const staffSamples: Array<{
    nip_nik: string;
    name: string;
    jabatan: string;
    unit_poli: string;
    status_pegawai: string;
    jenis_karyawan: EmployeeCategory;
    lokasi_tugas: string;
    lokasi_lat: number | null;
    lokasi_lng: number | null;
    lokasi_radius_m: number | null;
  }> = [
    {
      nip_nik: '198704122014032001',
      name: 'dr. Ratna Kusuma Wardani',
      jabatan: 'Dokter Umum Madya',
      unit_poli: 'Poli Umum',
      status_pegawai: 'PNS',
      jenis_karyawan: 'induk',
      lokasi_tugas: 'UPT Puskesmas Kebonagung',
      lokasi_lat: null,
      lokasi_lng: null,
      lokasi_radius_m: null,
    },
    {
      nip_nik: '199008192015022003',
      name: 'Siti Aminah, S.Tr.Keb',
      jabatan: 'Bidan Desa',
      unit_poli: 'Polindes Kebonagung',
      status_pegawai: 'PNS',
      jenis_karyawan: 'pustu_polindes',
      lokasi_tugas: 'Polindes Desa Kebonagung',
      lokasi_lat: -8.2155,
      lokasi_lng: 111.1292,
      lokasi_radius_m: 150,
    },
    {
      nip_nik: '199203112019031002',
      name: 'Budi Santoso, S.Kep., Ns',
      jabatan: 'Perawat Rawat Inap',
      unit_poli: 'IGD & Rawat Inap 24 Jam',
      status_pegawai: 'PNS',
      jenis_karyawan: 'rawat_inap',
      lokasi_tugas: 'UPT Puskesmas Kebonagung',
      lokasi_lat: null,
      lokasi_lng: null,
      lokasi_radius_m: null,
    },
    {
      nip_nik: '199506252022212004',
      name: 'apt. Dewi Anggraini, S.Farm',
      jabatan: 'Apoteker Ahli Pertama',
      unit_poli: 'Farmasi',
      status_pegawai: 'PPPK',
      jenis_karyawan: 'induk',
      lokasi_tugas: 'UPT Puskesmas Kebonagung',
      lokasi_lat: null,
      lokasi_lng: null,
      lokasi_radius_m: null,
    },
    {
      nip_nik: '199111042019031005',
      name: 'Hendro Wijaya, A.Md.AK',
      jabatan: 'Pranata Lab Kesehatan',
      unit_poli: 'Laboratorium',
      status_pegawai: 'PNS',
      jenis_karyawan: 'induk',
      lokasi_tugas: 'UPT Puskesmas Kebonagung',
      lokasi_lat: null,
      lokasi_lng: null,
      lokasi_radius_m: null,
    },
    {
      nip_nik: '199602142023212007',
      name: 'Nurul Hidayah, S.KM',
      jabatan: 'Perawat Pustu',
      unit_poli: 'Pustu Ploso',
      status_pegawai: 'PPPK',
      jenis_karyawan: 'pustu_polindes',
      lokasi_tugas: 'Pustu Desa Ploso',
      lokasi_lat: -8.2218,
      lokasi_lng: 111.1185,
      lokasi_radius_m: 150,
    },
    {
      nip_nik: '3501051407940002',
      name: 'Agus Prasetyo, A.Md',
      jabatan: 'Pengelola Data Kepegawaian',
      unit_poli: 'Tata Usaha',
      status_pegawai: 'BLUD',
      jenis_karyawan: 'induk',
      lokasi_tugas: 'UPT Puskesmas Kebonagung',
      lokasi_lat: null,
      lokasi_lng: null,
      lokasi_radius_m: null,
    },
    {
      nip_nik: '3501055209970001',
      name: 'Rina Wahyuningsih, A.Md.Gz',
      jabatan: 'Perawat Rawat Inap',
      unit_poli: 'Rawat Inap 24 Jam',
      status_pegawai: 'BLUD',
      jenis_karyawan: 'rawat_inap',
      lokasi_tugas: 'UPT Puskesmas Kebonagung',
      lokasi_lat: null,
      lokasi_lng: null,
      lokasi_radius_m: null,
    },
    {
      nip_nik: '198905302015021001',
      name: 'drg. Wahyu Pratama',
      jabatan: 'Dokter Gigi Muda',
      unit_poli: 'Poli Gigi & Mulut',
      status_pegawai: 'PNS',
      jenis_karyawan: 'induk',
      lokasi_tugas: 'UPT Puskesmas Kebonagung',
      lokasi_lat: null,
      lokasi_lng: null,
      lokasi_radius_m: null,
    },
  ];

  const userStmts = await Promise.all(
    staffSamples.map(async (s) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO users
           (nip_nik, name, jabatan, unit_poli, status_pegawai, role, jenis_karyawan, lokasi_tugas, lokasi_lat, lokasi_lng, lokasi_radius_m, password_hash, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, 'pegawai', ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .bind(
          s.nip_nik,
          s.name,
          s.jabatan,
          s.unit_poli,
          s.status_pegawai,
          s.jenis_karyawan,
          s.lokasi_tugas,
          s.lokasi_lat,
          s.lokasi_lng,
          s.lokasi_radius_m,
          await hashPassword('pkmkba1234'),
          createdAt
        )
    )
  );
  await runBatched(db, userStmts);

  const nullPegawaiRes = await db
    .prepare("SELECT id FROM users WHERE role = 'pegawai' AND password_hash IS NULL")
    .all<{ id: number }>();
  if (nullPegawaiRes.results.length > 0) {
    const backfillStmts = await Promise.all(
      nullPegawaiRes.results.map(async (row) =>
        db
          .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
          .bind(await hashPassword('pkmkba1234'), row.id)
      )
    );
    await runBatched(db, backfillStmts);
  }

  const existingSchedRow = await db
    .prepare('SELECT COUNT(*) as c FROM schedules')
    .first<{ c: number }>();
  const existingSchedules = Number(existingSchedRow?.c || 0);
  let seededSchedules = 0;

  if (existingSchedules === 0) {
    const mm = String(now.month).padStart(2, '0');
    const padDay = (d: number) =>
      `${now.year}-${mm}-${String(Math.min(28, Math.max(1, d))).padStart(2, '0')}`;

    const scheduleSamples: Array<{
      category: ActivityCategory;
      title: string;
      description: string;
      event_date: string;
      start_time: string;
      end_time: string;
      location_name: string;
      require_gps: number;
      reminder_minutes: number;
    }> = [
      {
        category: 'apel',
        title: 'Apel Pagi Pegawai Puskesmas Kebonagung',
        description: 'Apel rutin kedisiplinan, pembagian shift pelayanan, dan koordinasi pagi.',
        event_date: now.dateStr,
        start_time: '07:15',
        end_time: '07:45',
        location_name: 'Halaman Depan UPT Puskesmas Kebonagung',
        require_gps: 1,
        reminder_minutes: 15,
      },
      {
        category: 'rapat',
        title: 'Rapat Lokakarya Mini Bulanan Lintas Program',
        description: 'Evaluasi capaian SPM kesehatan ibu, balita, PTM, dan rencana kerja bulan berjalan.',
        event_date: now.dateStr,
        start_time: '13:00',
        end_time: '15:00',
        location_name: 'Aula Pertemuan Lt. 2 Puskesmas Kebonagung',
        require_gps: 1,
        reminder_minutes: 30,
      },
      {
        category: 'senam_pagi',
        title: 'Senam Pagi Bersama & Prolanis Sehat',
        description: 'Senam kebugaran jasmani karyawan dan peserta Prolanis Desa Kebonagung.',
        event_date: padDay(Math.max(1, now.day - 2)),
        start_time: '06:45',
        end_time: '07:30',
        location_name: 'Lapangan Parkir Puskesmas Kebonagung',
        require_gps: 1,
        reminder_minutes: 15,
      },
      {
        category: 'kerja_bhakti',
        title: 'Kerja Bhakti Jumat Bersih & PSN 3M Plus',
        description: 'Pembersihan ruang pelayanan, taman TOGA, dan pemberantasan sarang nyamuk.',
        event_date: padDay(Math.max(1, now.day - 4)),
        start_time: '07:30',
        end_time: '09:00',
        location_name: 'Lingkungan UPT Puskesmas Kebonagung',
        require_gps: 1,
        reminder_minutes: 20,
      },
      {
        category: 'phbn',
        title: 'Upacara Peringatan Hari Kesehatan Nasional / PHBN',
        description: 'Upacara bendera dan ikrar pelayanan kesehatan prima Kabupaten Pacitan.',
        event_date: padDay(Math.max(1, Math.min(now.day, 10))),
        start_time: '07:00',
        end_time: '08:30',
        location_name: 'Halaman Kecamatan Kebonagung / Puskesmas',
        require_gps: 1,
        reminder_minutes: 30,
      },
      {
        category: 'wisata',
        title: 'Wisata Keluarga & Capacity Building Puskesmas Kebonagung',
        description: 'Kegiatan kebersamaan penguatan tim pelayanan di Pantai Soge / Teleng Ria Pacitan.',
        event_date: padDay(Math.min(28, now.day + 5)),
        start_time: '07:00',
        end_time: '16:00',
        location_name: 'Kawasan Wisata Pesisir Pacitan',
        require_gps: 0,
        reminder_minutes: 60,
      },
    ];

    const schedStmts = scheduleSamples.map((sc) =>
      db
        .prepare(
          `INSERT INTO schedules
           (category, title, description, event_date, start_time, end_time, location_name, require_gps, custom_lat, custom_lng, radius_meters, reminder_minutes, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)`
        )
        .bind(
          sc.category,
          sc.title,
          sc.description,
          sc.event_date,
          sc.start_time,
          sc.end_time,
          sc.location_name,
          sc.require_gps,
          settings.radius_meters,
          sc.reminder_minutes,
          adminUserId,
          createdAt
        )
    );
    await runBatched(db, schedStmts);
    seededSchedules = scheduleSamples.length;
  }

  const allUsersRes = await db
    .prepare('SELECT id FROM users WHERE is_active = 1')
    .all<{ id: number }>();
  const allUsers = allUsersRes.results;

  const monthDates = getMonthDates(now.year, now.month).filter((d) => {
    if (d >= now.dateStr) return false;
    const dt = new Date(`${d}T12:00:00+07:00`);
    return settings.workdays.includes(dt.getUTCDay());
  });

  if (existingStaffCount <= 1 || monthDates.length > 0) {
    const pastSchedRes = await db
      .prepare('SELECT * FROM schedules WHERE event_date <= ?')
      .bind(now.dateStr)
      .all<ScheduleRow>();
    const pastSchedules = pastSchedRes.results;

    const logStmts: D1PreparedStatement[] = [];

    for (let di = 0; di < monthDates.length; di++) {
      const date = monthDates[di];
      for (let ui = 0; ui < allUsers.length; ui++) {
        const uid = allUsers[ui].id;
        const hashNum = (di * 31 + ui * 17) % 20;
        let status: DailyStatus = 'Tepat Waktu';
        let inTime = `07:${String(10 + (hashNum % 18)).padStart(2, '0')}:12`;
        let outTime: string | null = `14:${String(5 + (hashNum % 25)).padStart(2, '0')}:40`;
        let note: string | null = null;
        let dist = 18 + (hashNum % 45);

        if (hashNum === 17 || hashNum === 18) {
          status = 'Terlambat';
          inTime = `07:${String(35 + (hashNum % 15)).padStart(2, '0')}:05`;
        } else if (hashNum === 19) {
          status = 'Tugas Luar';
          note = 'Posyandu Balita & Lansia Desa Kebonagung';
          dist = 820;
        } else if (hashNum === 0 && di % 3 === 1) {
          status = 'Izin';
          inTime = '07:05:00';
          outTime = null;
          note = 'Keperluan keluarga / surat izin diketahui Kepala Puskesmas';
          dist = 0;
        }

        logStmts.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO daily_attendance
               (user_id, attendance_date, check_in_time, check_in_lat, check_in_lng, check_in_distance_m, check_in_accuracy_m, check_in_status, check_in_note, check_out_time, check_out_lat, check_out_lng, check_out_distance_m, check_out_note, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              uid,
              date,
              inTime,
              settings.lat + 0.0001,
              settings.lng - 0.0001,
              dist,
              12,
              status,
              note,
              outTime,
              outTime ? settings.lat : null,
              outTime ? settings.lng : null,
              outTime ? dist : null,
              null,
              `${date} ${inTime}`
            )
        );
      }
    }

    for (const sc of pastSchedules) {
      if (sc.event_date === now.dateStr) continue;
      for (let ui = 0; ui < allUsers.length; ui++) {
        const uid = allUsers[ui].id;
        if ((sc.id + ui) % 9 === 0) continue;
        const st = (sc.id + ui) % 11 === 0 ? 'Tugas Luar' : 'Hadir';
        logStmts.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO activity_attendance
               (schedule_id, user_id, category, status, checked_in_at, lat, lng, distance_m, accuracy_m, note)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              sc.id,
              uid,
              sc.category,
              st,
              `${sc.event_date} ${sc.start_time}:10`,
              settings.lat,
              settings.lng,
              24,
              14,
              st === 'Tugas Luar' ? 'Pelayanan piket IGD / Posyandu' : null
            )
        );
      }
    }

    await runBatched(db, logStmts);
  }

  return { seededUsers: staffSamples.length, seededSchedules };
}

export interface PustuLocationRow {
  id: number;
  name: string;
  lat: number;
  lng: number;
  radius_meters: number;
  employee_count?: number;
  created_at: string;
}

export async function listPustuLocations(db: D1Database): Promise<PustuLocationRow[]> {
  const res = await db
    .prepare(
      `SELECT p.id, p.name, p.lat, p.lng, p.radius_meters, p.created_at,
              (SELECT COUNT(*) FROM users u
               WHERE u.is_active = 1
                 AND u.jenis_karyawan = 'pustu_polindes'
                 AND LOWER(TRIM(u.lokasi_tugas)) = LOWER(TRIM(p.name))) AS employee_count
       FROM pustu_locations p
       ORDER BY p.name ASC`
    )
    .all<PustuLocationRow>();
  return res.results;
}

export async function createPustuLocation(
  db: D1Database,
  input: {
    name: string;
    lat: number;
    lng: number;
    radius_meters: number;
    sync_employees?: boolean;
  }
): Promise<{ location: PustuLocationRow; synced_count: number }> {
  const now = getJakartaNow();
  const createdAt = `${now.dateStr} ${now.timeStr}`;
  const info = await db
    .prepare(
      `INSERT INTO pustu_locations (name, lat, lng, radius_meters, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .bind(input.name, input.lat, input.lng, input.radius_meters, createdAt)
    .run();

  let syncedCount = 0;
  if (input.sync_employees !== false) {
    const upd = await db
      .prepare(
        `UPDATE users
         SET lokasi_tugas = ?, lokasi_lat = ?, lokasi_lng = ?, lokasi_radius_m = ?
         WHERE jenis_karyawan = 'pustu_polindes'
           AND LOWER(TRIM(lokasi_tugas)) = LOWER(TRIM(?))`
      )
      .bind(input.name, input.lat, input.lng, input.radius_meters, input.name)
      .run();
    syncedCount = Number(upd.meta?.changes ?? 0);
  }

  const location = await db
    .prepare(
      `SELECT p.id, p.name, p.lat, p.lng, p.radius_meters, p.created_at,
              (SELECT COUNT(*) FROM users u
               WHERE u.is_active = 1
                 AND u.jenis_karyawan = 'pustu_polindes'
                 AND LOWER(TRIM(u.lokasi_tugas)) = LOWER(TRIM(p.name))) AS employee_count
       FROM pustu_locations p
       WHERE p.id = ?`
    )
    .bind(Number(info.meta?.last_row_id))
    .first<PustuLocationRow>();

  return { location: location!, synced_count: syncedCount };
}

export async function updatePustuLocation(
  db: D1Database,
  id: number,
  input: {
    name: string;
    lat: number;
    lng: number;
    radius_meters: number;
    sync_employees?: boolean;
  }
): Promise<{ location: PustuLocationRow; synced_count: number } | null> {
  const existing = await db
    .prepare('SELECT id, name, lat, lng, radius_meters, created_at FROM pustu_locations WHERE id = ?')
    .bind(id)
    .first<PustuLocationRow>();
  if (!existing) return null;

  await db
    .prepare(
      `UPDATE pustu_locations
       SET name = ?, lat = ?, lng = ?, radius_meters = ?
       WHERE id = ?`
    )
    .bind(input.name, input.lat, input.lng, input.radius_meters, id)
    .run();

  let syncedCount = 0;
  if (input.sync_employees !== false) {
    const upd = await db
      .prepare(
        `UPDATE users
         SET lokasi_tugas = ?, lokasi_lat = ?, lokasi_lng = ?, lokasi_radius_m = ?
         WHERE jenis_karyawan = 'pustu_polindes'
           AND (LOWER(TRIM(lokasi_tugas)) = LOWER(TRIM(?))
                OR LOWER(TRIM(lokasi_tugas)) = LOWER(TRIM(?)))`
      )
      .bind(
        input.name,
        input.lat,
        input.lng,
        input.radius_meters,
        existing.name,
        input.name
      )
      .run();
    syncedCount = Number(upd.meta?.changes ?? 0);
  }

  const location = await db
    .prepare(
      `SELECT p.id, p.name, p.lat, p.lng, p.radius_meters, p.created_at,
              (SELECT COUNT(*) FROM users u
               WHERE u.is_active = 1
                 AND u.jenis_karyawan = 'pustu_polindes'
                 AND LOWER(TRIM(u.lokasi_tugas)) = LOWER(TRIM(p.name))) AS employee_count
       FROM pustu_locations p
       WHERE p.id = ?`
    )
    .bind(id)
    .first<PustuLocationRow>();

  return { location: location!, synced_count: syncedCount };
}

export async function deletePustuLocation(db: D1Database, id: number): Promise<boolean> {
  const info = await db.prepare('DELETE FROM pustu_locations WHERE id = ?').bind(id).run();
  return Number(info.meta?.changes ?? 0) > 0;
}

