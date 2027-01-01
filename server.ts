import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  db,
  getJakartaNow,
  getSettings,
  updateSettings,
  hashPassword,
  verifyPassword,
  constantTimeStringEquals,
  signAuthToken,
  verifyAuthToken,
  toSafeUser,
  haversineDistanceMeters,
  computeMonthlyRecap,
  seedDemoData,
  normalizeEmployeeCategory,
  resolveEmployeeGpsTarget,
  resolveShiftSchedule,
  listPustuLocations,
  createPustuLocation,
  updatePustuLocation,
  deletePustuLocation,
  type ActivityCategory,
  type DailyAttendanceRow,
  type DailyStatus,
  type EmployeeCategory,
  type ScheduleRow,
  type UserRole,
  type UserRow,
} from './server/db.ts';
import {
  generateEmployeeTemplateBuffer,
  generateMonthlyExcelBuffer,
} from './server/excel.ts';

interface AuthenticatedRequest extends Request {
  currentUser?: UserRow;
}

const VALID_CATEGORIES = new Set<ActivityCategory>([
  'apel',
  'rapat',
  'phbn',
  'kerja_bhakti',
  'senam_pagi',
  'wisata',
  'lainnya',
]);

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function getEnvAdminNip(): string {
  return (process.env.ADMIN_NIP || '').trim();
}

function hasClaimedAdmin(): boolean {
  const row = db
    .prepare(
      "SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND password_hash IS NOT NULL AND is_active = 1"
    )
    .get() as { c: number };
  return row.c > 0;
}

function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Sesi login tidak ditemukan. Silakan masuk kembali.' });
    return;
  }
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi telah berakhir atau tidak valid.' });
    return;
  }
  const user = db
    .prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
    .get(payload.uid) as UserRow | undefined;
  if (!user) {
    res.status(401).json({ error: 'Akun pegawai tidak ditemukan atau nonaktif.' });
    return;
  }
  req.currentUser = user;
  next();
}

function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.currentUser || req.currentUser.role !== 'admin') {
    res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus Admin Puskesmas.' });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Public auth status check
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const envPasscodeSet = getEnvAdminPasscode().length > 0;
    const claimed = hasClaimedAdmin();
    const needsSetup = !envPasscodeSet && !claimed;
    const settings = getSettings();
    res.json({
      needsSetup,
      envAdminConfigured: envPasscodeSet,
      puskesmasName: settings.puskesmas_name,
      puskesmasAddress: settings.puskesmas_address,
    });
  });

  // Public front-dashboard attendance options (no PII exposed)
  app.get('/api/public/attendance-options', (_req: Request, res: Response) => {
    const settings = getSettings();
    const now = getJakartaNow();
    const activeSchedules = db
      .prepare(
        `SELECT id, category, title, description, event_date, start_time, end_time, location_name, require_gps, radius_meters, reminder_minutes
         FROM schedules
         WHERE event_date >= ?
         ORDER BY event_date ASC, start_time ASC
         LIMIT 25`
      )
      .all(now.dateStr) as ScheduleRow[];

    const toMinutes = (hm: string) => {
      const [h, m] = hm.split(':').map(Number);
      return h * 60 + m;
    };
    const nowMin = toMinutes(now.hmStr);

    const publicReminders: Array<{
      id: string;
      title: string;
      time: string;
      message: string;
    }> = [];

    if (settings.workdays.includes(now.weekday)) {
      const inStart = toMinutes(settings.checkin_start);
      const inDeadline = toMinutes(settings.checkin_deadline);
      const outStart = toMinutes(settings.checkout_start);
      if (nowMin >= inStart - settings.reminder_minutes && nowMin <= inDeadline + 60) {
        publicReminders.push({
          id: 'pub-daily-in',
          title: 'Absen Masuk Harian (GPS)',
          time: `${settings.checkin_start}–${settings.checkin_deadline} WIB`,
          message:
            nowMin <= inDeadline
              ? `Jadwal absen masuk sebelum ${settings.checkin_deadline} WIB.`
              : `Batas tepat waktu (${settings.checkin_deadline} WIB) sudah lewat. Segera catat absen masuk.`,
        });
      }
      if (nowMin >= outStart - settings.reminder_minutes) {
        publicReminders.push({
          id: 'pub-daily-out',
          title: 'Absen Pulang Harian (GPS)',
          time: `Mulai ${settings.checkout_start} WIB`,
          message: `Jadwal absen pulang mulai pukul ${settings.checkout_start} WIB.`,
        });
      }
    }

    for (const sc of activeSchedules) {
      if (sc.event_date !== now.dateStr) continue;
      const startMin = toMinutes(sc.start_time);
      const endMin = toMinutes(sc.end_time);
      if (nowMin >= startMin - sc.reminder_minutes && nowMin <= endMin + 30) {
        publicReminders.push({
          id: `pub-sched-${sc.id}`,
          title: sc.title,
          time: `${sc.start_time}–${sc.end_time} WIB`,
          message: `Lokasi: ${sc.location_name}`,
        });
      }
    }

    res.json({
      settings: {
        puskesmas_name: settings.puskesmas_name,
        puskesmas_address: settings.puskesmas_address,
        lat: settings.lat,
        lng: settings.lng,
        radius_meters: settings.radius_meters,
        gps_verification_enabled: settings.gps_verification_enabled,
        checkin_start: settings.checkin_start,
        checkin_deadline: settings.checkin_deadline,
        checkout_start: settings.checkout_start,
        shift_pagi_start: settings.shift_pagi_start,
        shift_pagi_deadline: settings.shift_pagi_deadline,
        shift_pagi_end: settings.shift_pagi_end,
        shift_sore_start: settings.shift_sore_start,
        shift_sore_deadline: settings.shift_sore_deadline,
        shift_sore_end: settings.shift_sore_end,
        shift_malam_start: settings.shift_malam_start,
        shift_malam_deadline: settings.shift_malam_deadline,
        shift_malam_end: settings.shift_malam_end,
      },
      serverNow: now,
      activeSchedules,
      publicReminders,
    });
  });

  // Direct front-dashboard attendance without full portal login (verifies NIP/NIK + Password on submit)
  app.post('/api/public/quick-attendance', (req: Request, res: Response) => {
    const {
      nip_nik,
      password,
      action_type,
      schedule_id,
      status_mode,
      shift_type,
      lat,
      lng,
      accuracy,
      note,
    } = req.body || {};

    const cleanNip =
      typeof nip_nik === 'string' && nip_nik.trim()
        ? nip_nik.trim()
        : typeof req.body?.user_id === 'string'
          ? req.body.user_id.trim()
          : '';
    const cleanPass = typeof password === 'string' ? password : '';
    if (!cleanNip || !cleanPass) {
      res.status(400).json({ error: 'User ID dan Password wajib diisi.' });
      return;
    }

    const normNip = cleanNip.replace(/\s+/g, '').toLowerCase();
    const user = db
      .prepare("SELECT * FROM users WHERE REPLACE(LOWER(nip_nik), ' ', '') = ?")
      .get(normNip) as UserRow | undefined;

    if (!user) {
      res.status(401).json({ error: 'User ID atau Password salah.' });
      return;
    }
    if (user.is_active !== 1) {
      res.status(403).json({ error: 'Akun pegawai ini sedang dinonaktifkan oleh Admin.' });
      return;
    }

    const envPasscode = getEnvAdminPasscode();
    const envAdminNip = getEnvAdminNip();
    const envAuthorized =
      envPasscode.length > 0 &&
      user.role === 'admin' &&
      (!envAdminNip || cleanNip === envAdminNip) &&
      constantTimeStringEquals(cleanPass, envPasscode);

    if (!envAuthorized) {
      if (!user.password_hash) {
        res.status(401).json({
          error:
            'Password akun Anda belum diaktifkan. Hubungi Admin Tata Usaha untuk aktivasi password.',
        });
        return;
      }
      if (!verifyPassword(cleanPass, user.password_hash)) {
        res.status(401).json({ error: 'User ID atau Password salah.' });
        return;
      }
    }

    const now = getJakartaNow();
    const settings = getSettings();
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : null;
    const numLat = lat !== null && lat !== undefined ? Number(lat) : NaN;
    const numLng = lng !== null && lng !== undefined ? Number(lng) : NaN;
    const numAcc = accuracy !== null && accuracy !== undefined ? Number(accuracy) : null;

    if (action_type === 'daily_in') {
      const mode = typeof status_mode === 'string' ? status_mode : 'Hadir';
      const existing = db
        .prepare(
          'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
        )
        .get(user.id, now.dateStr) as DailyAttendanceRow | undefined;

      if (existing) {
        res.status(409).json({
          error: `${user.name} sudah mencatat Absen Masuk hari ini pada pukul ${existing.check_in_time} WIB (${existing.check_in_status}).`,
        });
        return;
      }

      const shiftRes = resolveShiftSchedule(user, shift_type, settings, now.hmStr);
      if (!shiftRes.ok) {
        res.status(400).json({ error: shiftRes.error });
        return;
      }

      const gpsTarget = resolveEmployeeGpsTarget(user, settings);

      if (mode === 'Izin' || mode === 'Sakit') {
        if (!cleanNote || cleanNote.length < 5) {
          res.status(400).json({
            error: 'Mohon isi alasan/keterangan minimal 5 karakter untuk Izin atau Sakit.',
          });
          return;
        }
        db.prepare(
          `INSERT INTO daily_attendance
           (user_id, attendance_date, shift_type, check_in_time, check_in_lat, check_in_lng, check_in_distance_m, check_in_accuracy_m, check_in_status, check_in_note, created_at)
           VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?)`
        ).run(
          user.id,
          now.dateStr,
          shiftRes.shiftType,
          now.timeStr,
          mode,
          cleanNote,
          `${now.dateStr} ${now.timeStr}`
        );

        res.status(201).json({
          ok: true,
          employee_name: user.name,
          unit_poli: user.unit_poli,
          jabatan: user.jabatan,
          jenis_karyawan: normalizeEmployeeCategory(user.jenis_karyawan),
          location_name: gpsTarget.ok ? gpsTarget.locationName : user.lokasi_tugas,
          shift_label: shiftRes.label,
          action_label: `Absen Harian (${mode})`,
          status: mode,
          timestamp_wib: `${now.dateStr} ${now.timeStr} WIB`,
          distance_m: null,
        });
        return;
      }

      const hasCoords =
        lat !== null &&
        lat !== undefined &&
        lat !== '' &&
        lng !== null &&
        lng !== undefined &&
        lng !== '' &&
        Number.isFinite(numLat) &&
        Number.isFinite(numLng);

      if (settings.gps_verification_enabled && !hasCoords) {
        res.status(400).json({ error: 'Koordinat GPS wajib aktif untuk Absen Masuk.' });
        return;
      }

      let finalStatus: DailyStatus = shiftRes.isLate ? 'Terlambat' : 'Tepat Waktu';
      let distanceM: number | null = null;
      let targetLocationName: string = gpsTarget.ok
        ? gpsTarget.locationName
        : user.lokasi_tugas || settings.puskesmas_name;

      if (mode === 'Tugas Luar') {
        if (!cleanNote || cleanNote.length < 5) {
          res.status(400).json({
            error: 'Isi lokasi/uraian Tugas Luar minimal 5 karakter.',
          });
          return;
        }
        finalStatus = 'Tugas Luar';
        const refLat = gpsTarget.ok ? gpsTarget.lat : settings.lat;
        const refLng = gpsTarget.ok ? gpsTarget.lng : settings.lng;
        if (hasCoords) {
          distanceM = haversineDistanceMeters(numLat, numLng, refLat, refLng);
        }
        targetLocationName = gpsTarget.ok ? gpsTarget.locationName : settings.puskesmas_name;
      } else if (settings.gps_verification_enabled) {
        if (!gpsTarget.ok) {
          res.status(400).json({ error: gpsTarget.error });
          return;
        }
        distanceM = haversineDistanceMeters(numLat, numLng, gpsTarget.lat, gpsTarget.lng);
        targetLocationName = gpsTarget.locationName;
        if (distanceM > gpsTarget.radius) {
          res.status(400).json({
            error: `Lokasi Anda berjarak ${distanceM} m dari ${gpsTarget.locationName} (maksimal radius ${gpsTarget.radius} m). Pilih "Tugas Luar" jika bertugas di lapangan.`,
          });
          return;
        }
      } else if (hasCoords && gpsTarget.ok) {
        distanceM = haversineDistanceMeters(numLat, numLng, gpsTarget.lat, gpsTarget.lng);
      }

      db.prepare(
        `INSERT INTO daily_attendance
         (user_id, attendance_date, shift_type, check_in_time, check_in_lat, check_in_lng, check_in_distance_m, check_in_accuracy_m, check_in_status, check_in_note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        user.id,
        now.dateStr,
        shiftRes.shiftType,
        now.timeStr,
        hasCoords ? numLat : null,
        hasCoords ? numLng : null,
        distanceM,
        hasCoords ? numAcc : null,
        finalStatus,
        cleanNote,
        `${now.dateStr} ${now.timeStr}`
      );

      res.status(201).json({
        ok: true,
        employee_name: user.name,
        unit_poli: user.unit_poli,
        jabatan: user.jabatan,
        jenis_karyawan: normalizeEmployeeCategory(user.jenis_karyawan),
        location_name: targetLocationName,
        shift_label: shiftRes.label,
        action_label: `Absen Masuk (${shiftRes.label})`,
        status: finalStatus,
        timestamp_wib: `${now.dateStr} ${now.timeStr} WIB`,
        distance_m: distanceM,
      });
      return;
    }

    if (action_type === 'daily_out') {
      let existing = db
        .prepare(
          'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
        )
        .get(user.id, now.dateStr) as DailyAttendanceRow | undefined;

      if (!existing) {
        existing = db
          .prepare(
            `SELECT * FROM daily_attendance
             WHERE user_id = ? AND shift_type = 'malam' AND check_out_time IS NULL
               AND check_in_status NOT IN ('Izin', 'Sakit')
             ORDER BY attendance_date DESC LIMIT 1`
          )
          .get(user.id) as DailyAttendanceRow | undefined;
      }

      if (!existing) {
        res.status(400).json({ error: `${user.name} belum melakukan Absen Masuk hari ini.` });
        return;
      }
      if (existing.check_in_status === 'Izin' || existing.check_in_status === 'Sakit') {
        res.status(400).json({ error: 'Status hari ini Izin/Sakit, tidak perlu Absen Pulang.' });
        return;
      }
      if (existing.check_out_time) {
        res.status(409).json({
          error: `${user.name} sudah mencatat Absen Pulang hari ini pukul ${existing.check_out_time} WIB.`,
        });
        return;
      }
      const hasCoords =
        lat !== null &&
        lat !== undefined &&
        lat !== '' &&
        lng !== null &&
        lng !== undefined &&
        lng !== '' &&
        Number.isFinite(numLat) &&
        Number.isFinite(numLng);

      if (settings.gps_verification_enabled && !hasCoords) {
        res.status(400).json({ error: 'Koordinat GPS wajib aktif untuk Absen Pulang.' });
        return;
      }

      const gpsTarget = resolveEmployeeGpsTarget(user, settings);
      if (
        settings.gps_verification_enabled &&
        !gpsTarget.ok &&
        existing.check_in_status !== 'Tugas Luar'
      ) {
        res.status(400).json({ error: gpsTarget.error });
        return;
      }
      const refLat = gpsTarget.ok ? gpsTarget.lat : settings.lat;
      const refLng = gpsTarget.ok ? gpsTarget.lng : settings.lng;
      const refRadius = gpsTarget.ok ? gpsTarget.radius : settings.radius_meters;
      const targetLocationName = gpsTarget.ok ? gpsTarget.locationName : user.lokasi_tugas || settings.puskesmas_name;
      const distanceM = hasCoords
        ? haversineDistanceMeters(numLat, numLng, refLat, refLng)
        : null;

      if (
        settings.gps_verification_enabled &&
        existing.check_in_status !== 'Tugas Luar' &&
        distanceM !== null &&
        distanceM > refRadius &&
        !cleanNote
      ) {
        res.status(400).json({
          error: `Jarak GPS ${distanceM} m di luar radius ${targetLocationName} (${refRadius} m). Isi keterangan jika pulang dari tugas lapangan.`,
        });
        return;
      }

      db.prepare(
        `UPDATE daily_attendance
         SET check_out_time = ?, check_out_lat = ?, check_out_lng = ?, check_out_distance_m = ?, check_out_note = ?
         WHERE id = ?`
      ).run(
        now.timeStr,
        hasCoords ? numLat : null,
        hasCoords ? numLng : null,
        distanceM,
        cleanNote,
        existing.id
      );

      res.json({
        ok: true,
        employee_name: user.name,
        unit_poli: user.unit_poli,
        jabatan: user.jabatan,
        jenis_karyawan: normalizeEmployeeCategory(user.jenis_karyawan),
        location_name: targetLocationName,
        shift_label:
          existing.shift_type === 'pagi'
            ? 'Shift Pagi'
            : existing.shift_type === 'sore'
              ? 'Shift Sore'
              : existing.shift_type === 'malam'
                ? 'Shift Malam'
                : 'Reguler',
        action_label: settings.gps_verification_enabled
          ? 'Absen Pulang Harian (GPS)'
          : 'Absen Pulang Harian',
        status: 'Pulang Tercatat',
        timestamp_wib: `${now.dateStr} ${now.timeStr} WIB`,
        distance_m: distanceM,
      });
      return;
    }

    if (action_type === 'activity') {
      const schedId = Number(schedule_id);
      if (!Number.isInteger(schedId)) {
        res.status(400).json({ error: 'Pilih agenda kegiatan terlebih dahulu.' });
        return;
      }
      const schedule = db
        .prepare('SELECT * FROM schedules WHERE id = ?')
        .get(schedId) as ScheduleRow | undefined;
      if (!schedule) {
        res.status(404).json({ error: 'Jadwal kegiatan tidak ditemukan.' });
        return;
      }

      const existing = db
        .prepare(
          'SELECT * FROM activity_attendance WHERE schedule_id = ? AND user_id = ?'
        )
        .get(schedId, user.id);
      if (existing) {
        res.status(409).json({
          error: `${user.name} sudah mengisi absensi untuk "${schedule.title}".`,
        });
        return;
      }

      const cleanStatus =
        status_mode === 'Izin' || status_mode === 'Tugas Luar' ? status_mode : 'Hadir';
      const targetLat = schedule.custom_lat ?? settings.lat;
      const targetLng = schedule.custom_lng ?? settings.lng;
      const distanceM =
        Number.isFinite(numLat) && Number.isFinite(numLng)
          ? haversineDistanceMeters(numLat, numLng, targetLat, targetLng)
          : null;

      if (
        settings.gps_verification_enabled &&
        schedule.require_gps === 1 &&
        cleanStatus === 'Hadir'
      ) {
        if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
          res.status(400).json({ error: 'Kegiatan ini memerlukan lokasi GPS aktif.' });
          return;
        }
        if (distanceM !== null && distanceM > schedule.radius_meters) {
          res.status(400).json({
            error: `Jarak GPS ${distanceM} m di luar radius kegiatan (maks ${schedule.radius_meters} m).`,
          });
          return;
        }
      }

      if ((cleanStatus === 'Izin' || cleanStatus === 'Tugas Luar') && (!cleanNote || cleanNote.length < 4)) {
        res.status(400).json({
          error: 'Mohon isi keterangan singkat untuk status Izin atau Tugas Luar.',
        });
        return;
      }

      const checkedAt = `${now.dateStr} ${now.timeStr}`;
      db.prepare(
        `INSERT INTO activity_attendance
         (schedule_id, user_id, category, status, checked_in_at, lat, lng, distance_m, accuracy_m, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        schedId,
        user.id,
        schedule.category,
        cleanStatus,
        checkedAt,
        Number.isFinite(numLat) ? numLat : null,
        Number.isFinite(numLng) ? numLng : null,
        distanceM,
        numAcc,
        cleanNote
      );

      res.status(201).json({
        ok: true,
        employee_name: user.name,
        unit_poli: user.unit_poli,
        jabatan: user.jabatan,
        action_label: schedule.title,
        status: cleanStatus,
        timestamp_wib: `${checkedAt} WIB`,
        distance_m: distanceM,
      });
      return;
    }

    res.status(400).json({ error: 'Pilihan jenis absen tidak valid.' });
  });

  // First-run admin claim bootstrap (atomically locks once an admin exists or env passcode is set)
  app.post('/api/auth/setup-admin', (req: Request, res: Response) => {
    if (getEnvAdminPasscode().length > 0) {
      res.status(403).json({
        error: 'Konfigurasi admin dikelola oleh environment server.',
      });
      return;
    }

    const { nip_nik, user_id, name, jabatan, password, seed_demo } = req.body || {};
    const cleanNip =
      typeof nip_nik === 'string' && nip_nik.trim()
        ? nip_nik.trim()
        : typeof user_id === 'string'
          ? user_id.trim()
          : '';
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanJabatan =
      typeof jabatan === 'string' && jabatan.trim()
        ? jabatan.trim()
        : 'Kepala Sub Bagian Tata Usaha';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (cleanNip.length < 3 || cleanNip.length > 32) {
      res.status(400).json({ error: 'User ID harus terdiri dari 3 hingga 32 karakter.' });
      return;
    }
    if (cleanName.length < 3 || cleanName.length > 100) {
      res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
      return;
    }
    if (cleanPassword.length < 6) {
      res.status(400).json({ error: 'Password minimal 6 karakter.' });
      return;
    }

    const now = getJakartaNow();
    const createdAt = `${now.dateStr} ${now.timeStr}`;
    const pwHash = hashPassword(cleanPassword);

    try {
      const claimTx = db.transaction(() => {
        if (hasClaimedAdmin()) {
          throw new Error('ALREADY_CLAIMED');
        }
        const info = db
          .prepare(
            `INSERT INTO users (nip_nik, name, jabatan, unit_poli, status_pegawai, role, password_hash, is_active, created_at)
             VALUES (?, ?, ?, 'Tata Usaha', 'PNS', 'admin', ?, 1, ?)`
          )
          .run(cleanNip, cleanName, cleanJabatan, pwHash, createdAt);
        return Number(info.lastInsertRowid);
      });

      const newAdminId = claimTx();
      if (seed_demo !== false) {
        seedDemoData(newAdminId);
      }

      const adminUser = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(newAdminId) as UserRow;
      const token = signAuthToken({
        uid: adminUser.id,
        nip: adminUser.nip_nik,
        role: adminUser.role,
      });

      res.status(201).json({
        token,
        user: toSafeUser(adminUser),
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
        res.status(403).json({
          error: 'Akun admin sudah diklaim sebelumnya. Silakan login menggunakan User ID.',
        });
        return;
      }
      res.status(400).json({ error: 'User ID sudah terdaftar atau data tidak valid.' });
    }
  });

  // Login with User ID + Password
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { nip_nik, user_id, password } = req.body || {};
    const cleanNip =
      typeof nip_nik === 'string' && nip_nik.trim()
        ? nip_nik.trim()
        : typeof user_id === 'string'
          ? user_id.trim()
          : '';
    const cleanPass = typeof password === 'string' ? password : '';

    if (!cleanNip || !cleanPass) {
      res.status(400).json({ error: 'User ID dan Password wajib diisi.' });
      return;
    }

    const envPasscode = getEnvAdminPasscode();
    const envAdminNip = getEnvAdminNip();

    const normNip = cleanNip.replace(/\s+/g, '').toLowerCase();
    let user = db
      .prepare("SELECT * FROM users WHERE REPLACE(LOWER(nip_nik), ' ', '') = ?")
      .get(normNip) as UserRow | undefined;

    // If ADMIN_PASSCODE is configured in env, it overrides / authorizes admin login
    if (envPasscode.length > 0) {
      const nipMatchesEnv = !envAdminNip || cleanNip === envAdminNip;
      if (nipMatchesEnv && constantTimeStringEquals(cleanPass, envPasscode)) {
        if (!user) {
          const now = getJakartaNow();
          const info = db
            .prepare(
              `INSERT INTO users (nip_nik, name, jabatan, unit_poli, status_pegawai, role, password_hash, is_active, created_at)
               VALUES (?, 'Administrator Puskesmas', 'Admin Kepegawaian', 'Tata Usaha', 'PNS', 'admin', NULL, 1, ?)`
            )
            .run(cleanNip, `${now.dateStr} ${now.timeStr}`);
          const newId = Number(info.lastInsertRowid);
          seedDemoData(newId);
          user = db.prepare('SELECT * FROM users WHERE id = ?').get(newId) as UserRow;
        } else if (user.role !== 'admin') {
          res.status(401).json({ error: 'User ID atau Password salah.' });
          return;
        }
        if (user.is_active !== 1) {
          res.status(403).json({ error: 'Akun pegawai ini sedang dinonaktifkan.' });
          return;
        }
        const token = signAuthToken({
          uid: user.id,
          nip: user.nip_nik,
          role: user.role,
        });
        res.json({ token, user: toSafeUser(user) });
        return;
      }
    }

    if (!user) {
      res.status(401).json({ error: 'User ID atau Password salah.' });
      return;
    }
    if (user.is_active !== 1) {
      res.status(403).json({ error: 'Akun pegawai ini sedang dinonaktifkan oleh Admin.' });
      return;
    }
    if (!user.password_hash) {
      res.status(401).json({
        error:
          'Akun ini belum memiliki password aktif. Hubungi Admin Tata Usaha untuk aktivasi password.',
      });
      return;
    }
    if (!verifyPassword(cleanPass, user.password_hash)) {
      res.status(401).json({ error: 'User ID atau Password salah.' });
      return;
    }

    const token = signAuthToken({
      uid: user.id,
      nip: user.nip_nik,
      role: user.role,
    });

    res.json({ token, user: toSafeUser(user) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: toSafeUser(req.currentUser!) });
  });

  app.post(
    '/api/auth/change-password',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const { current_password, new_password } = req.body || {};
      if (typeof new_password !== 'string' || new_password.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }
      const user = req.currentUser!;
      if (user.password_hash && !verifyPassword(String(current_password || ''), user.password_hash)) {
        res.status(400).json({ error: 'Password lama tidak sesuai.' });
        return;
      }
      const nextHash = hashPassword(new_password);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextHash, user.id);
      res.json({ ok: true, message: 'Password berhasil diperbarui.' });
    }
  );

  // Settings & Reminders (all authenticated users can view Puskesmas location & schedules)
  app.get('/api/settings', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({
      settings: getSettings(),
      serverNow: getJakartaNow(),
    });
  });

  app.put(
    '/api/settings',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const updated = updateSettings(req.body || {});
      res.json({ settings: updated });
    }
  );

  // Pustu / Polindes GPS Locations Registry
  app.get('/api/pustu-locations', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ locations: listPustuLocations() });
  });

  app.post(
    '/api/pustu-locations',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const { name, lat, lng, radius_meters, sync_employees } = req.body || {};
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
      const numLat = Number(lat);
      const numLng = Number(lng);
      const numRadius = Math.max(25, Math.min(10000, Math.round(Number(radius_meters) || 150)));

      if (cleanName.length < 2) {
        res.status(400).json({ error: 'Nama Pustu / Polindes wajib diisi (minimal 2 karakter).' });
        return;
      }
      if (lat === '' || lat === null || lat === undefined || !Number.isFinite(numLat) || numLat < -90 || numLat > 90) {
        res.status(400).json({ error: 'Latitude tidak valid (rentang -90 hingga 90).' });
        return;
      }
      if (lng === '' || lng === null || lng === undefined || !Number.isFinite(numLng) || numLng < -180 || numLng > 180) {
        res.status(400).json({ error: 'Longitude tidak valid (rentang -180 hingga 180).' });
        return;
      }

      try {
        const result = createPustuLocation({
          name: cleanName,
          lat: numLat,
          lng: numLng,
          radius_meters: numRadius,
          sync_employees: sync_employees !== false,
        });
        res.status(201).json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('UNIQUE')) {
          res.status(409).json({ error: 'Nama Pustu / Polindes sudah terdaftar.' });
          return;
        }
        res.status(500).json({ error: 'Gagal menyimpan lokasi Pustu / Polindes.' });
      }
    }
  );

  app.put(
    '/api/pustu-locations/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'ID lokasi tidak valid.' });
        return;
      }
      const { name, lat, lng, radius_meters, sync_employees } = req.body || {};
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
      const numLat = Number(lat);
      const numLng = Number(lng);
      const numRadius = Math.max(25, Math.min(10000, Math.round(Number(radius_meters) || 150)));

      if (cleanName.length < 2) {
        res.status(400).json({ error: 'Nama Pustu / Polindes wajib diisi (minimal 2 karakter).' });
        return;
      }
      if (lat === '' || lat === null || lat === undefined || !Number.isFinite(numLat) || numLat < -90 || numLat > 90) {
        res.status(400).json({ error: 'Latitude tidak valid (rentang -90 hingga 90).' });
        return;
      }
      if (lng === '' || lng === null || lng === undefined || !Number.isFinite(numLng) || numLng < -180 || numLng > 180) {
        res.status(400).json({ error: 'Longitude tidak valid (rentang -180 hingga 180).' });
        return;
      }

      try {
        const result = updatePustuLocation(id, {
          name: cleanName,
          lat: numLat,
          lng: numLng,
          radius_meters: numRadius,
          sync_employees: sync_employees !== false,
        });
        if (!result) {
          res.status(404).json({ error: 'Data lokasi Pustu / Polindes tidak ditemukan.' });
          return;
        }
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('UNIQUE')) {
          res.status(409).json({ error: 'Nama Pustu / Polindes sudah digunakan oleh lokasi lain.' });
          return;
        }
        res.status(500).json({ error: 'Gagal memperbarui lokasi Pustu / Polindes.' });
      }
    }
  );

  app.delete(
    '/api/pustu-locations/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'ID lokasi tidak valid.' });
        return;
      }
      const deleted = deletePustuLocation(id);
      if (!deleted) {
        res.status(404).json({ error: 'Data lokasi Pustu / Polindes tidak ditemukan.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  // Active automatic reminders for current user & WIB clock
  app.get('/api/reminders', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const uid = user.id;
    const now = getJakartaNow();
    const settings = getSettings();
    const gpsTarget = resolveEmployeeGpsTarget(user, settings);
    const targetLocationName = gpsTarget.ok
      ? gpsTarget.locationName
      : user.lokasi_tugas || settings.puskesmas_name;

    let todayDaily = db
      .prepare(
        'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
      )
      .get(uid, now.dateStr) as DailyAttendanceRow | undefined;

    if (!todayDaily) {
      todayDaily = db
        .prepare(
          `SELECT * FROM daily_attendance
           WHERE user_id = ? AND shift_type = 'malam' AND check_out_time IS NULL
             AND check_in_status NOT IN ('Izin', 'Sakit')
           ORDER BY attendance_date DESC LIMIT 1`
        )
        .get(uid) as DailyAttendanceRow | undefined;
    }

    const todaySchedules = db
      .prepare('SELECT * FROM schedules WHERE event_date = ? ORDER BY start_time ASC')
      .all(now.dateStr) as ScheduleRow[];

    const upcomingSchedules = db
      .prepare(
        'SELECT * FROM schedules WHERE event_date > ? ORDER BY event_date ASC, start_time ASC LIMIT 10'
      )
      .all(now.dateStr) as ScheduleRow[];

    const attendedScheduleIds = new Set(
      (
        db
          .prepare('SELECT schedule_id FROM activity_attendance WHERE user_id = ?')
          .all(uid) as Array<{ schedule_id: number }>
      ).map((r) => r.schedule_id)
    );

    const toMinutes = (hm: string) => {
      const [h, m] = hm.split(':').map(Number);
      return h * 60 + m;
    };
    const nowMin = toMinutes(now.hmStr);

    interface ReminderItem {
      id: string;
      type: 'daily_in' | 'daily_out' | ActivityCategory;
      title: string;
      schedule_time: string;
      location: string;
      urgency: 'active' | 'upcoming' | 'missed_warning';
      minutes_delta: number;
      completed: boolean;
      schedule_id?: number;
      message: string;
    }

    const reminders: ReminderItem[] = [];
    const isRawatInap = user.jenis_karyawan === 'rawat_inap';
    const isWorkday = isRawatInap || settings.workdays.includes(now.weekday);

    if (isWorkday) {
      if (isRawatInap) {
        if (!todayDaily) {
          reminders.push({
            id: `daily-in-ri-${now.dateStr}`,
            type: 'daily_in',
            title: 'Absen Masuk Shift Rawat Inap (GPS)',
            schedule_time: `Pagi ${settings.shift_pagi_start} · Sore ${settings.shift_sore_start} · Malam ${settings.shift_malam_start}`,
            location: settings.puskesmas_name,
            urgency: 'active',
            minutes_delta: 0,
            completed: false,
            message: 'Pilih Shift Pagi, Sore, atau Malam sesuai jadwal jaga Anda di Gedung Puskesmas Kebonagung.',
          });
        } else if (
          !todayDaily.check_out_time &&
          todayDaily.check_in_status !== 'Izin' &&
          todayDaily.check_in_status !== 'Sakit'
        ) {
          const shiftEnd =
            todayDaily.shift_type === 'pagi'
              ? settings.shift_pagi_end
              : todayDaily.shift_type === 'sore'
                ? settings.shift_sore_end
                : settings.shift_malam_end;
          reminders.push({
            id: `daily-out-ri-${todayDaily.attendance_date}`,
            type: 'daily_out',
            title: `Absen Pulang Shift ${todayDaily.shift_type.toUpperCase()}`,
            schedule_time: `Selesai ${shiftEnd} WIB`,
            location: settings.puskesmas_name,
            urgency: 'upcoming',
            minutes_delta: 0,
            completed: false,
            message: `Jangan lupa catat Absen Pulang GPS setelah selesai jaga shift (pukul ${shiftEnd} WIB).`,
          });
        }
      } else {
        const deadlineMin = toMinutes(settings.checkin_deadline);
        const startMin = toMinutes(settings.checkin_start);
        const checkoutMin = toMinutes(settings.checkout_start);

        if (!todayDaily) {
          const delta = deadlineMin - nowMin;
          if (nowMin >= startMin - settings.reminder_minutes) {
            reminders.push({
              id: `daily-in-${now.dateStr}`,
              type: 'daily_in',
              title: 'Absen Masuk Harian (GPS)',
              schedule_time: `${settings.checkin_start} – ${settings.checkin_deadline} WIB`,
              location: targetLocationName,
              urgency:
                delta < 0
                  ? 'missed_warning'
                  : delta <= settings.reminder_minutes
                    ? 'active'
                    : 'upcoming',
              minutes_delta: delta,
              completed: false,
              message:
                delta < 0
                  ? `Batas absen masuk (${settings.checkin_deadline} WIB) telah lewat ${Math.abs(delta)} menit. Segera lakukan absensi GPS di ${targetLocationName}.`
                  : `Jadwal absen masuk sebelum ${settings.checkin_deadline} WIB di ${targetLocationName} (${delta} menit tersisa).`,
            });
          }
        } else if (
          !todayDaily.check_out_time &&
          todayDaily.check_in_status !== 'Izin' &&
          todayDaily.check_in_status !== 'Sakit'
        ) {
          const deltaOut = checkoutMin - nowMin;
          if (nowMin >= checkoutMin - settings.reminder_minutes) {
            reminders.push({
              id: `daily-out-${now.dateStr}`,
              type: 'daily_out',
              title: 'Absen Pulang Harian (GPS)',
              schedule_time: `Mulai ${settings.checkout_start} WIB`,
              location: targetLocationName,
              urgency: deltaOut <= 0 ? 'active' : 'upcoming',
              minutes_delta: deltaOut,
              completed: false,
              message:
                deltaOut <= 0
                  ? `Waktu pulang kerja telah tiba. Jangan lupa melakukan Absen Pulang GPS di ${targetLocationName}.`
                  : `Persiapan Absen Pulang dalam ${deltaOut} menit (${settings.checkout_start} WIB).`,
            });
          }
        }
      }
    }

    for (const sc of todaySchedules) {
      const done = attendedScheduleIds.has(sc.id);
      if (done) continue;
      const startMin = toMinutes(sc.start_time);
      const endMin = toMinutes(sc.end_time);
      const delta = startMin - nowMin;
      if (nowMin >= startMin - sc.reminder_minutes && nowMin <= endMin + 30) {
        reminders.push({
          id: `sched-${sc.id}`,
          type: sc.category,
          title: sc.title,
          schedule_time: `${sc.start_time} – ${sc.end_time} WIB`,
          location: sc.location_name,
          urgency: nowMin >= startMin && nowMin <= endMin ? 'active' : delta < 0 ? 'missed_warning' : 'upcoming',
          minutes_delta: delta,
          completed: false,
          schedule_id: sc.id,
          message:
            delta > 0
              ? `Pengingat otomatis: ${sc.title} dimulai dalam ${delta} menit di ${sc.location_name}.`
              : `Agenda sedang berlangsung (${sc.start_time}–${sc.end_time} WIB). Silakan isi daftar hadir.`,
        });
      }
    }

    res.json({
      serverNow: now,
      reminders,
      upcomingSchedules,
    });
  });

  // Daily GPS Attendance Routes
  app.get('/api/attendance/today', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const now = getJakartaNow();
    let record = db
      .prepare(
        'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
      )
      .get(req.currentUser!.id, now.dateStr) as DailyAttendanceRow | undefined;

    if (!record) {
      record = db
        .prepare(
          `SELECT * FROM daily_attendance
           WHERE user_id = ? AND shift_type = 'malam' AND check_out_time IS NULL
             AND check_in_status NOT IN ('Izin', 'Sakit')
           ORDER BY attendance_date DESC LIMIT 1`
        )
        .get(req.currentUser!.id) as DailyAttendanceRow | undefined;
    }

    const recent = db
      .prepare(
        'SELECT * FROM daily_attendance WHERE user_id = ? ORDER BY attendance_date DESC LIMIT 14'
      )
      .all(req.currentUser!.id) as DailyAttendanceRow[];

    res.json({
      todayDate: now.dateStr,
      serverNow: now,
      today: record || null,
      recent,
    });
  });

  app.post(
    '/api/attendance/daily/check-in',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const user = req.currentUser!;
      const uid = user.id;
      const now = getJakartaNow();
      const settings = getSettings();

      const { lat, lng, accuracy, status_mode, shift_type, note } = req.body || {};
      const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : null;
      const mode = typeof status_mode === 'string' ? status_mode : 'Hadir';

      const existing = db
        .prepare(
          'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
        )
        .get(uid, now.dateStr) as DailyAttendanceRow | undefined;

      if (existing) {
        res.status(409).json({ error: 'Anda sudah mencatat absen masuk hari ini.' });
        return;
      }

      const shiftRes = resolveShiftSchedule(user, shift_type, settings, now.hmStr);
      if (!shiftRes.ok) {
        res.status(400).json({ error: shiftRes.error });
        return;
      }

      if (mode === 'Izin' || mode === 'Sakit') {
        if (!cleanNote || cleanNote.length < 5) {
          res.status(400).json({
            error: 'Mohon cantumkan alasan/keterangan minimal 5 karakter untuk Izin atau Sakit.',
          });
          return;
        }
        const info = db
          .prepare(
            `INSERT INTO daily_attendance
             (user_id, attendance_date, shift_type, check_in_time, check_in_lat, check_in_lng, check_in_distance_m, check_in_accuracy_m, check_in_status, check_in_note, created_at)
             VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?)`
          )
          .run(
            uid,
            now.dateStr,
            shiftRes.shiftType,
            now.timeStr,
            mode,
            cleanNote,
            `${now.dateStr} ${now.timeStr}`
          );
        const created = db
          .prepare('SELECT * FROM daily_attendance WHERE id = ?')
          .get(Number(info.lastInsertRowid)) as DailyAttendanceRow;
        res.status(201).json({ record: created });
        return;
      }

      const hasCoords =
        lat !== null &&
        lat !== undefined &&
        lat !== '' &&
        lng !== null &&
        lng !== undefined &&
        lng !== '' &&
        Number.isFinite(Number(lat)) &&
        Number.isFinite(Number(lng));
      const numLat = hasCoords ? Number(lat) : NaN;
      const numLng = hasCoords ? Number(lng) : NaN;
      const numAcc =
        hasCoords && accuracy !== undefined && accuracy !== null ? Number(accuracy) : null;

      if (settings.gps_verification_enabled && !hasCoords) {
        res.status(400).json({
          error: 'Koordinat GPS wajib aktif untuk absensi masuk harian.',
        });
        return;
      }

      const gpsTarget = resolveEmployeeGpsTarget(user, settings);
      let finalStatus: DailyStatus = shiftRes.isLate ? 'Terlambat' : 'Tepat Waktu';
      let distanceM: number | null = null;

      if (mode === 'Tugas Luar') {
        if (!cleanNote || cleanNote.length < 5) {
          res.status(400).json({
            error: 'Isi lokasi/uraian Tugas Luar (Posyandu/Pusling/Dinas) minimal 5 karakter.',
          });
          return;
        }
        finalStatus = 'Tugas Luar';
        const refLat = gpsTarget.ok ? gpsTarget.lat : settings.lat;
        const refLng = gpsTarget.ok ? gpsTarget.lng : settings.lng;
        if (hasCoords) {
          distanceM = haversineDistanceMeters(numLat, numLng, refLat, refLng);
        }
      } else if (settings.gps_verification_enabled) {
        if (!gpsTarget.ok) {
          res.status(400).json({ error: gpsTarget.error });
          return;
        }
        distanceM = haversineDistanceMeters(numLat, numLng, gpsTarget.lat, gpsTarget.lng);
        if (distanceM > gpsTarget.radius) {
          res.status(400).json({
            error: `Lokasi Anda berjarak ${distanceM} m dari ${gpsTarget.locationName} (maksimal radius ${gpsTarget.radius} m). Gunakan mode "Tugas Luar" jika sedang bertugas di lapangan.`,
            distance_m: distanceM,
            max_radius_m: gpsTarget.radius,
          });
          return;
        }
      } else if (hasCoords && gpsTarget.ok) {
        distanceM = haversineDistanceMeters(numLat, numLng, gpsTarget.lat, gpsTarget.lng);
      }

      const info = db
        .prepare(
          `INSERT INTO daily_attendance
           (user_id, attendance_date, shift_type, check_in_time, check_in_lat, check_in_lng, check_in_distance_m, check_in_accuracy_m, check_in_status, check_in_note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          uid,
          now.dateStr,
          shiftRes.shiftType,
          now.timeStr,
          hasCoords ? numLat : null,
          hasCoords ? numLng : null,
          distanceM,
          numAcc,
          finalStatus,
          cleanNote,
          `${now.dateStr} ${now.timeStr}`
        );

      const created = db
        .prepare('SELECT * FROM daily_attendance WHERE id = ?')
        .get(Number(info.lastInsertRowid)) as DailyAttendanceRow;
      res.status(201).json({ record: created });
    }
  );

  app.post(
    '/api/attendance/daily/check-out',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const user = req.currentUser!;
      const uid = user.id;
      const now = getJakartaNow();
      const settings = getSettings();
      const { lat, lng, note } = req.body || {};
      const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : null;

      let existing = db
        .prepare(
          'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
        )
        .get(uid, now.dateStr) as DailyAttendanceRow | undefined;

      if (!existing) {
        existing = db
          .prepare(
            `SELECT * FROM daily_attendance
             WHERE user_id = ? AND shift_type = 'malam' AND check_out_time IS NULL
               AND check_in_status NOT IN ('Izin', 'Sakit')
             ORDER BY attendance_date DESC LIMIT 1`
          )
          .get(uid) as DailyAttendanceRow | undefined;
      }

      if (!existing) {
        res.status(400).json({ error: 'Anda belum melakukan Absen Masuk hari ini.' });
        return;
      }
      if (existing.check_in_status === 'Izin' || existing.check_in_status === 'Sakit') {
        res.status(400).json({ error: 'Status hari ini adalah Izin/Sakit, tidak perlu Absen Pulang.' });
        return;
      }
      if (existing.check_out_time) {
        res.status(409).json({ error: 'Anda sudah melakukan Absen Pulang hari ini.' });
        return;
      }

      const hasCoords =
        lat !== null &&
        lat !== undefined &&
        lat !== '' &&
        lng !== null &&
        lng !== undefined &&
        lng !== '' &&
        Number.isFinite(Number(lat)) &&
        Number.isFinite(Number(lng));
      const numLat = hasCoords ? Number(lat) : NaN;
      const numLng = hasCoords ? Number(lng) : NaN;
      if (settings.gps_verification_enabled && !hasCoords) {
        res.status(400).json({ error: 'Koordinat GPS wajib aktif untuk Absen Pulang.' });
        return;
      }

      const gpsTarget = resolveEmployeeGpsTarget(user, settings);
      if (
        settings.gps_verification_enabled &&
        !gpsTarget.ok &&
        existing.check_in_status !== 'Tugas Luar'
      ) {
        res.status(400).json({ error: gpsTarget.error });
        return;
      }

      const refLat = gpsTarget.ok ? gpsTarget.lat : settings.lat;
      const refLng = gpsTarget.ok ? gpsTarget.lng : settings.lng;
      const refRadius = gpsTarget.ok ? gpsTarget.radius : settings.radius_meters;
      const targetLocationName = gpsTarget.ok ? gpsTarget.locationName : user.lokasi_tugas || settings.puskesmas_name;
      const distanceM = hasCoords
        ? haversineDistanceMeters(numLat, numLng, refLat, refLng)
        : null;

      if (
        settings.gps_verification_enabled &&
        existing.check_in_status !== 'Tugas Luar' &&
        distanceM !== null &&
        distanceM > refRadius &&
        !cleanNote
      ) {
        res.status(400).json({
          error: `Jarak GPS ${distanceM} m di luar radius ${targetLocationName} (${refRadius} m). Jika pulang dari tugas lapangan, isi catatan keterangan.`,
          distance_m: distanceM,
        });
        return;
      }

      db.prepare(
        `UPDATE daily_attendance
         SET check_out_time = ?, check_out_lat = ?, check_out_lng = ?, check_out_distance_m = ?, check_out_note = ?
         WHERE id = ?`
      ).run(
        now.timeStr,
        hasCoords ? numLat : null,
        hasCoords ? numLng : null,
        distanceM,
        cleanNote,
        existing.id
      );

      const updated = db
        .prepare('SELECT * FROM daily_attendance WHERE id = ?')
        .get(existing.id) as DailyAttendanceRow;
      res.json({ record: updated });
    }
  );

  // Admin: Today's Live Attendance Monitor
  app.get(
    '/api/attendance/today-all',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const now = getJakartaNow();
      const rows = db
        .prepare(
          `SELECT u.id as user_id, u.nip_nik, u.name, u.jabatan, u.unit_poli, u.status_pegawai,
                  u.jenis_karyawan, u.lokasi_tugas,
                  d.shift_type, d.check_in_time, d.check_out_time, d.check_in_status, d.check_in_distance_m, d.check_in_note
           FROM users u
           LEFT JOIN daily_attendance d ON d.user_id = u.id AND d.attendance_date = ?
           WHERE u.is_active = 1
           ORDER BY u.name ASC`
        )
        .all(now.dateStr);
      res.json({ date: now.dateStr, rows });
    }
  );

  // Live Attendance Data by Date (defaults to today WIB; Admin sees all employees, Pegawai sees own records)
  app.get(
    '/api/attendance/by-date',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const now = getJakartaNow();
      const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : now.dateStr;
      const isAdminView = req.currentUser!.role === 'admin';

      const dailyRows = isAdminView
        ? db
            .prepare(
              `SELECT u.id as user_id, u.nip_nik, u.name, u.jabatan, u.unit_poli, u.status_pegawai,
                      u.jenis_karyawan, u.lokasi_tugas,
                      d.shift_type, d.check_in_time, d.check_out_time, d.check_in_status,
                      d.check_in_distance_m, d.check_in_note, d.check_out_note
               FROM users u
               LEFT JOIN daily_attendance d ON d.user_id = u.id AND d.attendance_date = ?
               WHERE u.is_active = 1
               ORDER BY CASE WHEN d.check_in_time IS NOT NULL THEN 0 ELSE 1 END ASC,
                        d.check_in_time DESC,
                        u.name COLLATE NOCASE ASC`
            )
            .all(targetDate)
        : db
            .prepare(
              `SELECT u.id as user_id, u.nip_nik, u.name, u.jabatan, u.unit_poli, u.status_pegawai,
                      u.jenis_karyawan, u.lokasi_tugas,
                      d.shift_type, d.check_in_time, d.check_out_time, d.check_in_status,
                      d.check_in_distance_m, d.check_in_note, d.check_out_note
               FROM users u
               LEFT JOIN daily_attendance d ON d.user_id = u.id AND d.attendance_date = ?
               WHERE u.id = ?`
            )
            .all(targetDate, req.currentUser!.id);

      const activityRows = isAdminView
        ? db
            .prepare(
              `SELECT a.id, a.schedule_id, s.title as schedule_title, s.category, s.location_name,
                      a.user_id, u.nip_nik, u.name, u.unit_poli,
                      a.status, a.checked_in_at, a.distance_m, a.note
               FROM activity_attendance a
               JOIN schedules s ON s.id = a.schedule_id
               JOIN users u ON u.id = a.user_id
               WHERE s.event_date = ? OR a.checked_in_at LIKE ?
               ORDER BY a.checked_in_at DESC, u.name COLLATE NOCASE ASC`
            )
            .all(targetDate, `${targetDate}%`)
        : db
            .prepare(
              `SELECT a.id, a.schedule_id, s.title as schedule_title, s.category, s.location_name,
                      a.user_id, u.nip_nik, u.name, u.unit_poli,
                      a.status, a.checked_in_at, a.distance_m, a.note
               FROM activity_attendance a
               JOIN schedules s ON s.id = a.schedule_id
               JOIN users u ON u.id = a.user_id
               WHERE a.user_id = ? AND (s.event_date = ? OR a.checked_in_at LIKE ?)
               ORDER BY a.checked_in_at DESC`
            )
            .all(req.currentUser!.id, targetDate, `${targetDate}%`);

      res.json({
        date: targetDate,
        today: now.dateStr,
        serverTime: now.timeStr,
        isAdminView,
        dailyRows,
        activityRows,
      });
    }
  );

  // Schedules & Activities (Apel, Rapat, PHBN, Kerja Bhakti, Senam Pagi, Wisata)
  app.get('/api/schedules', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.id;
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const monthParam = typeof req.query.month === 'string' ? req.query.month : '';

    let sql = `
      SELECT s.*,
             aa.id as my_attendance_id,
             aa.status as my_status,
             aa.checked_in_at as my_checked_in_at,
             aa.distance_m as my_distance_m,
             (SELECT COUNT(*) FROM activity_attendance a2 WHERE a2.schedule_id = s.id) as attendee_count
      FROM schedules s
      LEFT JOIN activity_attendance aa ON aa.schedule_id = s.id AND aa.user_id = ?
      WHERE 1=1
    `;
    const params: unknown[] = [uid];

    if (category && VALID_CATEGORIES.has(category as ActivityCategory)) {
      sql += ' AND s.category = ?';
      params.push(category);
    }
    if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
      sql += ' AND s.event_date LIKE ?';
      params.push(`${monthParam}%`);
    }
    sql += ' ORDER BY s.event_date DESC, s.start_time DESC LIMIT 120';

    const schedules = db.prepare(sql).all(...params);
    res.json({ schedules });
  });

  app.post(
    '/api/schedules',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const {
        category,
        title,
        description,
        event_date,
        start_time,
        end_time,
        location_name,
        require_gps,
        radius_meters,
        reminder_minutes,
      } = req.body || {};

      if (!VALID_CATEGORIES.has(category)) {
        res.status(400).json({ error: 'Kategori kegiatan tidak valid.' });
        return;
      }
      const cleanTitle = typeof title === 'string' ? title.trim() : '';
      const cleanLocation = typeof location_name === 'string' ? location_name.trim() : '';
      if (cleanTitle.length < 3 || cleanLocation.length < 2) {
        res.status(400).json({ error: 'Judul agenda dan lokasi wajib diisi.' });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(event_date || ''))) {
        res.status(400).json({ error: 'Format tanggal harus YYYY-MM-DD.' });
        return;
      }

      const now = getJakartaNow();
      const settings = getSettings();
      const info = db
        .prepare(
          `INSERT INTO schedules
           (category, title, description, event_date, start_time, end_time, location_name, require_gps, custom_lat, custom_lng, radius_meters, reminder_minutes, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)`
        )
        .run(
          category,
          cleanTitle.slice(0, 140),
          typeof description === 'string' ? description.trim().slice(0, 400) : '',
          event_date,
          String(start_time || '07:30'),
          String(end_time || '09:00'),
          cleanLocation.slice(0, 140),
          require_gps === false || require_gps === 0 ? 0 : 1,
          Math.max(25, Math.min(10000, Number(radius_meters || settings.radius_meters))),
          Math.max(5, Math.min(180, Number(reminder_minutes || settings.reminder_minutes))),
          req.currentUser!.id,
          `${now.dateStr} ${now.timeStr}`
        );

      const created = db
        .prepare('SELECT * FROM schedules WHERE id = ?')
        .get(Number(info.lastInsertRowid));
      res.status(201).json({ schedule: created });
    }
  );

  app.put(
    '/api/schedules/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'ID jadwal tidak valid.' });
        return;
      }
      const existing = db
        .prepare('SELECT * FROM schedules WHERE id = ?')
        .get(id) as ScheduleRow | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Agenda tidak ditemukan.' });
        return;
      }

      const {
        category,
        title,
        description,
        event_date,
        start_time,
        end_time,
        location_name,
        require_gps,
        radius_meters,
        reminder_minutes,
      } = req.body || {};

      const nextCat = VALID_CATEGORIES.has(category) ? category : existing.category;
      const cleanTitle =
        typeof title === 'string' && title.trim().length >= 3
          ? title.trim().slice(0, 140)
          : existing.title;
      const cleanLoc =
        typeof location_name === 'string' && location_name.trim().length >= 2
          ? location_name.trim().slice(0, 140)
          : existing.location_name;
      const nextDate = /^\d{4}-\d{2}-\d{2}$/.test(String(event_date || ''))
        ? String(event_date)
        : existing.event_date;

      db.prepare(
        `UPDATE schedules
         SET category = ?, title = ?, description = ?, event_date = ?, start_time = ?, end_time = ?,
             location_name = ?, require_gps = ?, radius_meters = ?, reminder_minutes = ?
         WHERE id = ?`
      ).run(
        nextCat,
        cleanTitle,
        typeof description === 'string' ? description.trim().slice(0, 400) : existing.description,
        nextDate,
        String(start_time || existing.start_time),
        String(end_time || existing.end_time),
        cleanLoc,
        require_gps === false || require_gps === 0 ? 0 : 1,
        Math.max(25, Math.min(10000, Number(radius_meters || existing.radius_meters))),
        Math.max(5, Math.min(180, Number(reminder_minutes || existing.reminder_minutes))),
        id
      );

      const updated = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id);
      res.json({ schedule: updated });
    }
  );

  app.delete(
    '/api/schedules/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'ID jadwal tidak valid.' });
        return;
      }
      db.prepare('DELETE FROM schedules WHERE id = ?').run(id);
      res.json({ ok: true });
    }
  );

  app.get(
    '/api/schedules/:id/attendees',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      const rows = db
        .prepare(
          `SELECT a.*, u.nip_nik, u.name, u.jabatan, u.unit_poli
           FROM activity_attendance a
           JOIN users u ON u.id = a.user_id
           WHERE a.schedule_id = ?
           ORDER BY a.checked_in_at DESC`
        )
        .all(id);
      res.json({ attendees: rows });
    }
  );

  // Check-in to an activity (Apel, Rapat, PHBN, Kerja Bhakti, Senam Pagi, Wisata)
  app.post(
    '/api/attendance/activity',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.currentUser!.id;
      const { schedule_id, status, lat, lng, accuracy, note } = req.body || {};
      const schedId = Number(schedule_id);
      if (!Number.isInteger(schedId)) {
        res.status(400).json({ error: 'Jadwal kegiatan tidak valid.' });
        return;
      }

      const schedule = db
        .prepare('SELECT * FROM schedules WHERE id = ?')
        .get(schedId) as ScheduleRow | undefined;
      if (!schedule) {
        res.status(404).json({ error: 'Jadwal kegiatan tidak ditemukan.' });
        return;
      }

      const existing = db
        .prepare(
          'SELECT * FROM activity_attendance WHERE schedule_id = ? AND user_id = ?'
        )
        .get(schedId, uid);
      if (existing) {
        res.status(409).json({ error: 'Anda sudah mengisi absensi untuk kegiatan ini.' });
        return;
      }

      const cleanStatus =
        status === 'Izin' || status === 'Tugas Luar' ? status : 'Hadir';
      const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : null;
      const settings = getSettings();
      const targetLat = schedule.custom_lat ?? settings.lat;
      const targetLng = schedule.custom_lng ?? settings.lng;

      let distanceM: number | null = null;
      const numLat = lat !== null && lat !== undefined ? Number(lat) : NaN;
      const numLng = lng !== null && lng !== undefined ? Number(lng) : NaN;
      const numAcc = accuracy !== null && accuracy !== undefined ? Number(accuracy) : null;

      if (Number.isFinite(numLat) && Number.isFinite(numLng)) {
        distanceM = haversineDistanceMeters(numLat, numLng, targetLat, targetLng);
      }

      if (
        settings.gps_verification_enabled &&
        schedule.require_gps === 1 &&
        cleanStatus === 'Hadir'
      ) {
        if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
          res.status(400).json({
            error: 'Kegiatan ini memerlukan verifikasi lokasi GPS aktif.',
          });
          return;
        }
        if (distanceM !== null && distanceM > schedule.radius_meters) {
          res.status(400).json({
            error: `Lokasi Anda berjarak ${distanceM} m dari titik kegiatan (maks ${schedule.radius_meters} m). Pilih status "Tugas Luar" jika sedang bertugas di luar gedung.`,
            distance_m: distanceM,
          });
          return;
        }
      }

      if ((cleanStatus === 'Izin' || cleanStatus === 'Tugas Luar') && (!cleanNote || cleanNote.length < 4)) {
        res.status(400).json({
          error: 'Mohon isi keterangan/catatan singkat untuk status Izin atau Tugas Luar.',
        });
        return;
      }

      const now = getJakartaNow();
      const checkedAt = `${now.dateStr} ${now.timeStr}`;
      const info = db
        .prepare(
          `INSERT INTO activity_attendance
           (schedule_id, user_id, category, status, checked_in_at, lat, lng, distance_m, accuracy_m, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          schedId,
          uid,
          schedule.category,
          cleanStatus,
          checkedAt,
          Number.isFinite(numLat) ? numLat : null,
          Number.isFinite(numLng) ? numLng : null,
          distanceM,
          numAcc,
          cleanNote
        );

      const created = db
        .prepare('SELECT * FROM activity_attendance WHERE id = ?')
        .get(Number(info.lastInsertRowid));
      res.status(201).json({ record: created });
    }
  );

  // Automatic Monthly Recap & Statistics (admin gets all staff or filter; pegawai gets own recap)
  app.get('/api/reports/monthly', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const now = getJakartaNow();
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const dateFilter = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
    const year = dateFilter ? Number(dateFilter.slice(0, 4)) : Number(req.query.year) || now.year;
    const month = dateFilter ? Number(dateFilter.slice(5, 7)) : Number(req.query.month) || now.month;
    const scope = typeof req.query.scope === 'string' ? req.query.scope : 'auto';

    if (month < 1 || month > 12 || year < 2020 || year > 2100) {
      res.status(400).json({ error: 'Periode bulan atau tahun tidak valid.' });
      return;
    }

    const onlyUserId =
      req.currentUser!.role !== 'admin' || scope === 'me'
        ? req.currentUser!.id
        : undefined;

    const recap = computeMonthlyRecap(year, month, onlyUserId, dateFilter);
    res.json(recap);
  });

  // Excel (.xlsx) Export
  app.get('/api/reports/export', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const now = getJakartaNow();
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const dateFilter = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
    const year = dateFilter ? Number(dateFilter.slice(0, 4)) : Number(req.query.year) || now.year;
    const month = dateFilter ? Number(dateFilter.slice(5, 7)) : Number(req.query.month) || now.month;
    const scope = typeof req.query.scope === 'string' ? req.query.scope : 'auto';

    const onlyUserId =
      req.currentUser!.role !== 'admin' || scope === 'me'
        ? req.currentUser!.id
        : undefined;

    const buf = await generateMonthlyExcelBuffer(year, month, onlyUserId, dateFilter);
    const filename = dateFilter
      ? `Rekap_Absensi_Puskesmas_Kebonagung_${dateFilter}.xlsx`
      : `Rekap_Absensi_Puskesmas_Kebonagung_${year}_${String(month).padStart(2, '0')}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buf);
  });

  // Admin: Employee Management
  app.get(
    '/api/users',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const rows = db
        .prepare('SELECT * FROM users ORDER BY role ASC, name COLLATE NOCASE ASC')
        .all() as UserRow[];
      res.json({ users: rows.map(toSafeUser) });
    }
  );

  app.post(
    '/api/users',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const {
        nip_nik,
        name,
        jabatan,
        unit_poli,
        status_pegawai,
        role,
        password,
        jenis_karyawan,
        lokasi_tugas,
        lokasi_lat,
        lokasi_lng,
        lokasi_radius_m,
      } = req.body || {};

      const cleanNip =
        typeof nip_nik === 'string' && nip_nik.trim()
          ? nip_nik.trim()
          : typeof req.body?.user_id === 'string'
            ? req.body.user_id.trim()
            : '';
      const cleanName = typeof name === 'string' ? name.trim() : '';
      const cleanJabatan = typeof jabatan === 'string' ? jabatan.trim() : '';
      const cleanUnit = typeof unit_poli === 'string' ? unit_poli.trim() : '';
      const cleanStatus = typeof status_pegawai === 'string' ? status_pegawai.trim() : 'PNS';
      const cleanRole: UserRole = role === 'admin' ? 'admin' : 'pegawai';
      const cleanJenis: EmployeeCategory = normalizeEmployeeCategory(jenis_karyawan);
      const rawPassword = typeof password === 'string' ? password : '';
      const cleanPassword = rawPassword === '' ? 'pkmkba1234' : rawPassword;

      if (cleanNip.length < 3 || cleanNip.length > 32 || cleanName.length < 3 || !cleanJabatan || !cleanUnit) {
        res.status(400).json({ error: 'User ID (3–32 karakter), Nama, Jabatan, dan Unit/Poli wajib diisi.' });
        return;
      }
      if (cleanPassword.length < 6) {
        res.status(400).json({ error: 'Password awal pegawai minimal 6 karakter.' });
        return;
      }

      let cleanLokasiTugas =
        typeof lokasi_tugas === 'string' && lokasi_tugas.trim()
          ? lokasi_tugas.trim().slice(0, 120)
          : cleanJenis === 'pustu_polindes'
            ? cleanUnit
            : 'UPT Puskesmas Kebonagung';
      let cleanLokasiLat: number | null = null;
      let cleanLokasiLng: number | null = null;
      let cleanLokasiRadius: number | null = null;

      if (cleanJenis === 'pustu_polindes') {
        const hasLat = lokasi_lat !== undefined && lokasi_lat !== null && lokasi_lat !== '';
        const hasLng = lokasi_lng !== undefined && lokasi_lng !== null && lokasi_lng !== '';
        if (!hasLat || !hasLng) {
          res.status(400).json({
            error: 'Pegawai Pustu / Polindes wajib memiliki koordinat Latitude dan Longitude gedung desa.',
          });
          return;
        }
        const parsedLat = Number(lokasi_lat);
        const parsedLng = Number(lokasi_lng);
        if (
          !Number.isFinite(parsedLat) ||
          !Number.isFinite(parsedLng) ||
          parsedLat < -90 ||
          parsedLat > 90 ||
          parsedLng < -180 ||
          parsedLng > 180
        ) {
          res.status(400).json({ error: 'Koordinat GPS Pustu / Polindes tidak valid.' });
          return;
        }
        cleanLokasiLat = parsedLat;
        cleanLokasiLng = parsedLng;
        cleanLokasiRadius =
          lokasi_radius_m !== undefined && lokasi_radius_m !== null && lokasi_radius_m !== ''
            ? Math.max(25, Math.min(10000, Math.round(Number(lokasi_radius_m) || 150)))
            : 150;
      } else {
        cleanLokasiTugas = 'UPT Puskesmas Kebonagung';
      }

      const now = getJakartaNow();
      try {
        const info = db
          .prepare(
            `INSERT INTO users (nip_nik, name, jabatan, unit_poli, status_pegawai, role, jenis_karyawan, lokasi_tugas, lokasi_lat, lokasi_lng, lokasi_radius_m, password_hash, is_active, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
          )
          .run(
            cleanNip,
            cleanName,
            cleanJabatan,
            cleanUnit,
            cleanStatus,
            cleanRole,
            cleanJenis,
            cleanLokasiTugas,
            cleanLokasiLat,
            cleanLokasiLng,
            cleanLokasiRadius,
            hashPassword(cleanPassword),
            `${now.dateStr} ${now.timeStr}`
          );
        const created = db
          .prepare('SELECT * FROM users WHERE id = ?')
          .get(Number(info.lastInsertRowid)) as UserRow;
        res.status(201).json({ user: toSafeUser(created) });
      } catch {
        res.status(409).json({ error: 'User ID tersebut sudah terdaftar.' });
      }
    }
  );

  app.get(
    '/api/users/template',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const withData = req.query.with_data === '1' || req.query.with_data === 'true';
      const buf = await generateEmployeeTemplateBuffer(withData);
      const filename = withData
        ? 'Data_Pegawai_Puskesmas_Kebonagung.xlsx'
        : 'Format_Data_Pegawai_Puskesmas_Kebonagung.xlsx';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buf);
    }
  );

  app.post(
    '/api/users/bulk',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const { rows, mode } = req.body || {};
      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'Tidak ada baris data pegawai untuk diunggah.' });
        return;
      }
      if (rows.length > 500) {
        res.status(400).json({ error: 'Maksimal 500 data pegawai per unggahan.' });
        return;
      }

      const importMode = mode === 'skip_existing' ? 'skip_existing' : 'upsert';
      const now = getJakartaNow();
      const createdAt = `${now.dateStr} ${now.timeStr}`;

      let inserted = 0;
      let updated = 0;
      let skipped = 0;
      let defaultPasswordHash: string | null = null;
      const failed: Array<{ rowNumber: number; nip_nik: string; error: string }> = [];

      const findByNip = db.prepare(
        "SELECT * FROM users WHERE REPLACE(LOWER(nip_nik), ' ', '') = ?"
      );
      const insertStmt = db.prepare(
        `INSERT INTO users (nip_nik, name, jabatan, unit_poli, status_pegawai, role, jenis_karyawan, lokasi_tugas, lokasi_lat, lokasi_lng, lokasi_radius_m, password_hash, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      );
      const updateStmt = db.prepare(
        `UPDATE users
         SET name = ?, jabatan = ?, unit_poli = ?, status_pegawai = ?, role = ?,
             jenis_karyawan = ?, lokasi_tugas = ?, lokasi_lat = ?, lokasi_lng = ?, lokasi_radius_m = ?
         WHERE id = ?`
      );
      const updatePassStmt = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');

      const bulkTx = db.transaction(() => {
        rows.forEach((raw: Record<string, unknown>, idx: number) => {
          const rowNum = Number(raw?.rowNumber) || idx + 2;
          const cleanNip =
            typeof raw?.nip_nik === 'string' && raw.nip_nik.trim()
              ? raw.nip_nik.trim()
              : typeof raw?.user_id === 'string'
                ? raw.user_id.trim()
                : '';
          const cleanName = typeof raw?.name === 'string' ? raw.name.trim() : '';
          const rawJabatan = typeof raw?.jabatan === 'string' ? raw.jabatan.trim() : '';
          const rawUnit = typeof raw?.unit_poli === 'string' ? raw.unit_poli.trim() : '';
          const cleanStatus =
            typeof raw?.status_pegawai === 'string' && raw.status_pegawai.trim()
              ? raw.status_pegawai.trim()
              : 'PNS';
          const cleanRole: UserRole = raw?.role === 'admin' ? 'admin' : 'pegawai';
          const cleanJenis: EmployeeCategory = normalizeEmployeeCategory(raw?.jenis_karyawan);
          const rawPass = typeof raw?.password === 'string' ? raw.password : '';
          const cleanJabatan = rawJabatan || 'Pegawai Puskesmas';
          const rawLokasiTugas =
            typeof raw?.lokasi_tugas === 'string' && raw.lokasi_tugas.trim()
              ? raw.lokasi_tugas.trim().slice(0, 120)
              : '';
          const cleanUnit =
            rawUnit ||
            (cleanJenis === 'pustu_polindes' && rawLokasiTugas
              ? rawLokasiTugas
              : 'UPT Puskesmas Kebonagung');

          if (cleanNip.length < 3 || cleanNip.length > 32) {
            failed.push({ rowNumber: rowNum, nip_nik: cleanNip, error: 'User ID harus 3–32 karakter.' });
            return;
          }
          if (cleanName.length < 3) {
            failed.push({ rowNumber: rowNum, nip_nik: cleanNip, error: 'Nama pegawai minimal 3 karakter.' });
            return;
          }
          if (rawPass !== '' && rawPass.length < 6) {
            failed.push({ rowNumber: rowNum, nip_nik: cleanNip, error: 'Password minimal 6 karakter.' });
            return;
          }

          let cleanLokasiTugas =
            rawLokasiTugas ||
            (cleanJenis === 'pustu_polindes' ? cleanUnit : 'UPT Puskesmas Kebonagung');
          let cleanLokasiLat: number | null = null;
          let cleanLokasiLng: number | null = null;
          let cleanLokasiRadius: number | null = null;

          if (cleanJenis === 'pustu_polindes') {
            const latRaw = raw?.lokasi_lat;
            const lngRaw = raw?.lokasi_lng;
            const parsedLat = latRaw !== null && latRaw !== undefined && latRaw !== '' ? Number(latRaw) : NaN;
            const parsedLng = lngRaw !== null && lngRaw !== undefined && lngRaw !== '' ? Number(lngRaw) : NaN;
            if (
              !Number.isFinite(parsedLat) ||
              !Number.isFinite(parsedLng) ||
              parsedLat < -90 ||
              parsedLat > 90 ||
              parsedLng < -180 ||
              parsedLng > 180
            ) {
              failed.push({
                rowNumber: rowNum,
                nip_nik: cleanNip,
                error: 'Pustu/Polindes wajib memiliki koordinat Latitude & Longitude valid.',
              });
              return;
            }
            cleanLokasiLat = parsedLat;
            cleanLokasiLng = parsedLng;
            const radRaw = raw?.lokasi_radius_m;
            cleanLokasiRadius =
              radRaw !== null && radRaw !== undefined && radRaw !== '' && Number.isFinite(Number(radRaw))
                ? Math.max(25, Math.min(10000, Math.round(Number(radRaw))))
                : 150;
          } else {
            cleanLokasiTugas = 'UPT Puskesmas Kebonagung';
          }

          const existing = findByNip.get(
            cleanNip.replace(/\s+/g, '').toLowerCase()
          ) as UserRow | undefined;
          if (existing) {
            if (importMode === 'skip_existing') {
              skipped++;
              return;
            }
            const nextRole =
              existing.id === req.currentUser!.id ? existing.role : cleanRole;
            updateStmt.run(
              cleanName,
              cleanJabatan,
              cleanUnit,
              cleanStatus,
              nextRole,
              cleanJenis,
              cleanLokasiTugas,
              cleanLokasiLat,
              cleanLokasiLng,
              cleanLokasiRadius,
              existing.id
            );
            if (rawPass !== '') {
              updatePassStmt.run(hashPassword(rawPass), existing.id);
            }
            updated++;
          } else {
            let pwHash: string;
            if (rawPass === '') {
              if (defaultPasswordHash === null) {
                defaultPasswordHash = hashPassword('pkmkba1234');
              }
              pwHash = defaultPasswordHash;
            } else {
              pwHash = hashPassword(rawPass);
            }
            insertStmt.run(
              cleanNip,
              cleanName,
              cleanJabatan,
              cleanUnit,
              cleanStatus,
              cleanRole,
              cleanJenis,
              cleanLokasiTugas,
              cleanLokasiLat,
              cleanLokasiLng,
              cleanLokasiRadius,
              pwHash,
              createdAt
            );
            inserted++;
          }
        });
      });

      bulkTx();

      res.json({
        ok: true,
        inserted,
        updated,
        skipped,
        failed,
        message: `Impor selesai: ${inserted} pegawai baru ditambahkan, ${updated} diperbarui, ${skipped} dilewati, ${failed.length} gagal.`,
      });
    }
  );

  app.post(
    '/api/users/set-default-password',
    requireAuth,
    requireAdmin,
    (_req: AuthenticatedRequest, res: Response) => {
      const staff = db
        .prepare("SELECT id FROM users WHERE role = 'pegawai'")
        .all() as Array<{ id: number }>;
      const stmt = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');
      const tx = db.transaction(() => {
        for (const row of staff) {
          stmt.run(hashPassword('pkmkba1234'), row.id);
        }
      });
      tx();
      res.json({
        ok: true,
        updated: staff.length,
        message: `Password default pkmkba1234 berhasil diterapkan ke ${staff.length} karyawan.`,
      });
    }
  );

  app.patch(
    '/api/users/:id',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      const target = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(id) as UserRow | undefined;
      if (!target) {
        res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
        return;
      }

      const {
        nip_nik,
        name,
        jabatan,
        unit_poli,
        status_pegawai,
        role,
        is_active,
        new_password,
        jenis_karyawan,
        lokasi_tugas,
        lokasi_lat,
        lokasi_lng,
        lokasi_radius_m,
      } = req.body || {};

      let nextNip = target.nip_nik;
      const incomingId = nip_nik !== undefined ? nip_nik : req.body?.user_id;
      if (incomingId !== undefined) {
        const cleanNip = typeof incomingId === 'string' ? incomingId.trim() : '';
        if (cleanNip.length < 3 || cleanNip.length > 32) {
          res.status(400).json({ error: 'User ID harus 3–32 karakter.' });
          return;
        }
        if (cleanNip !== target.nip_nik) {
          const dup = db
            .prepare('SELECT id FROM users WHERE nip_nik = ? AND id != ?')
            .get(cleanNip, id) as { id: number } | undefined;
          if (dup) {
            res.status(409).json({ error: 'User ID tersebut sudah digunakan pegawai lain.' });
            return;
          }
          nextNip = cleanNip;
        }
      }

      let nextName = target.name;
      if (name !== undefined) {
        const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
        if (cleanName.length < 3) {
          res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
          return;
        }
        nextName = cleanName;
      }

      let nextJabatan = target.jabatan;
      if (jabatan !== undefined) {
        const cleanJabatan = typeof jabatan === 'string' ? jabatan.trim().slice(0, 120) : '';
        if (!cleanJabatan) {
          res.status(400).json({ error: 'Jabatan wajib diisi.' });
          return;
        }
        nextJabatan = cleanJabatan;
      }

      let nextUnit = target.unit_poli;
      if (unit_poli !== undefined) {
        const cleanUnit = typeof unit_poli === 'string' ? unit_poli.trim().slice(0, 120) : '';
        if (!cleanUnit) {
          res.status(400).json({ error: 'Unit / Poli wajib diisi.' });
          return;
        }
        nextUnit = cleanUnit;
      }

      const nextStatusPeg =
        typeof status_pegawai === 'string' && status_pegawai.trim()
          ? status_pegawai.trim().slice(0, 40)
          : target.status_pegawai;

      if (new_password !== undefined && new_password !== '') {
        if (typeof new_password !== 'string' || new_password.length < 6) {
          res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
          return;
        }
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
          hashPassword(new_password),
          id
        );
      }

      const nextRole: UserRole =
        role === 'admin' || role === 'pegawai' ? role : target.role;
      const nextActive =
        typeof is_active === 'boolean' ? (is_active ? 1 : 0) : target.is_active;

      if (id === req.currentUser!.id && (nextRole !== 'admin' || nextActive === 0)) {
        res.status(400).json({
          error: 'Anda tidak dapat menurunkan peran atau menonaktifkan akun sendiri.',
        });
        return;
      }

      const nextJenis: EmployeeCategory =
        jenis_karyawan !== undefined
          ? normalizeEmployeeCategory(jenis_karyawan)
          : normalizeEmployeeCategory(target.jenis_karyawan);

      let nextLokasiTugas =
        typeof lokasi_tugas === 'string' && lokasi_tugas.trim()
          ? lokasi_tugas.trim().slice(0, 120)
          : target.lokasi_tugas || 'UPT Puskesmas Kebonagung';
      let nextLokasiLat: number | null = target.lokasi_lat ?? null;
      let nextLokasiLng: number | null = target.lokasi_lng ?? null;
      let nextLokasiRadius: number | null = target.lokasi_radius_m ?? null;

      if (nextJenis === 'pustu_polindes') {
        const rawLat = lokasi_lat !== undefined ? lokasi_lat : nextLokasiLat;
        const rawLng = lokasi_lng !== undefined ? lokasi_lng : nextLokasiLng;
        const parsedLat = rawLat !== null && rawLat !== '' ? Number(rawLat) : NaN;
        const parsedLng = rawLng !== null && rawLng !== '' ? Number(rawLng) : NaN;
        if (
          !Number.isFinite(parsedLat) ||
          !Number.isFinite(parsedLng) ||
          parsedLat < -90 ||
          parsedLat > 90 ||
          parsedLng < -180 ||
          parsedLng > 180
        ) {
          res.status(400).json({
            error: 'Pegawai Pustu / Polindes wajib memiliki koordinat Latitude dan Longitude gedung desa yang valid.',
          });
          return;
        }
        nextLokasiLat = parsedLat;
        nextLokasiLng = parsedLng;
        const rawRad = lokasi_radius_m !== undefined ? lokasi_radius_m : nextLokasiRadius;
        nextLokasiRadius =
          rawRad !== null && rawRad !== '' && Number.isFinite(Number(rawRad))
            ? Math.max(25, Math.min(10000, Math.round(Number(rawRad))))
            : 150;
      } else if (jenis_karyawan !== undefined) {
        nextLokasiTugas = 'UPT Puskesmas Kebonagung';
        nextLokasiLat = null;
        nextLokasiLng = null;
        nextLokasiRadius = null;
      }

      db.prepare(
        `UPDATE users
         SET nip_nik = ?, name = ?, jabatan = ?, unit_poli = ?, status_pegawai = ?, role = ?, is_active = ?,
             jenis_karyawan = ?, lokasi_tugas = ?, lokasi_lat = ?, lokasi_lng = ?, lokasi_radius_m = ?
         WHERE id = ?`
      ).run(
        nextNip,
        nextName,
        nextJabatan,
        nextUnit,
        nextStatusPeg,
        nextRole,
        nextActive,
        nextJenis,
        nextLokasiTugas,
        nextLokasiLat,
        nextLokasiLng,
        nextLokasiRadius,
        id
      );

      const updated = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(id) as UserRow;
      res.json({ user: toSafeUser(updated) });
    }
  );

  // Vite dev middleware or production static build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Puskesmas Kebonagung server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
