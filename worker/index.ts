import {
  constantTimeStringEquals,
  hashPassword,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
} from './crypto.ts';
import {
  computeMonthlyRecap,
  ensureSchema,
  getJakartaNow,
  getOrCreateSessionSecret,
  getSettings,
  hasClaimedAdmin,
  haversineDistanceMeters,
  normalizeEmployeeCategory,
  resolveEmployeeGpsTarget,
  resolveShiftSchedule,
  seedDemoData,
  toSafeUser,
  updateSettings,
  listPustuLocations,
  createPustuLocation,
  updatePustuLocation,
  deletePustuLocation,
} from './db.ts';
import {
  generateEmployeeTemplateBytes,
  generateMonthlyExcelBytes,
} from './excel.ts';
import type {
  ActivityCategory,
  D1PreparedStatement,
  DailyAttendanceRow,
  DailyStatus,
  EmployeeCategory,
  ScheduleRow,
  UserRole,
  UserRow,
  WorkerEnv,
} from './types.ts';

const VALID_CATEGORIES = new Set<ActivityCategory>([
  'apel',
  'rapat',
  'phbn',
  'kerja_bhakti',
  'senam_pagi',
  'wisata',
  'lainnya',
]);

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = (await request.json()) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function getEnvAdminPasscode(env: WorkerEnv): string {
  return (env.ADMIN_PASSCODE || '').trim();
}

function getEnvAdminNip(env: WorkerEnv): string {
  return (env.ADMIN_NIP || '').trim();
}

async function requireAuth(
  request: Request,
  env: WorkerEnv
): Promise<{ user: UserRow } | { error: Response }> {
  const authHeader = request.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return {
      error: json({ error: 'Sesi login tidak ditemukan. Silakan masuk kembali.' }, 401),
    };
  }

  const secret = await getOrCreateSessionSecret(env.DB, env);
  const payload = await verifyAuthToken(token, secret);
  if (!payload) {
    return {
      error: json({ error: 'Sesi telah berakhir atau tidak valid.' }, 401),
    };
  }

  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
    .bind(payload.uid)
    .first<UserRow>();

  if (!user) {
    return {
      error: json({ error: 'Akun pegawai tidak ditemukan atau nonaktif.' }, 401),
    };
  }

  return { user };
}

function requireAdmin(user: UserRow): Response | null {
  if (user.role !== 'admin') {
    return json({ error: 'Akses ditolak. Fitur ini khusus Admin Puskesmas.' }, 403);
  }
  return null;
}

function toMinutes(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
}

async function handleApi(request: Request, env: WorkerEnv, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (!env.DB) {
    return json(
      {
        error:
          'Database Cloudflare D1 (binding DB) belum terpasang pada Worker. Periksa wrangler.toml atau pengaturan Binding D1 di Cloudflare.',
      },
      503
    );
  }

  await ensureSchema(env.DB);

  // Health endpoint
  if (method === 'GET' && path === '/api/health') {
    return json({ ok: true, runtime: 'cloudflare-workers-d1' });
  }

  // Public auth status check
  if (method === 'GET' && path === '/api/auth/status') {
    const envPasscodeSet = getEnvAdminPasscode(env).length > 0;
    const claimed = await hasClaimedAdmin(env.DB);
    const needsSetup = !envPasscodeSet && !claimed;
    const settings = await getSettings(env.DB);
    return json({
      needsSetup,
      envAdminConfigured: envPasscodeSet,
      puskesmasName: settings.puskesmas_name,
      puskesmasAddress: settings.puskesmas_address,
    });
  }

  // Public front-dashboard attendance options
  if (method === 'GET' && path === '/api/public/attendance-options') {
    const settings = await getSettings(env.DB);
    const now = getJakartaNow();
    const schedRes = await env.DB.prepare(
      `SELECT id, category, title, description, event_date, start_time, end_time, location_name, require_gps, radius_meters, reminder_minutes
       FROM schedules
       WHERE event_date >= ?
       ORDER BY event_date ASC, start_time ASC
       LIMIT 25`
    )
      .bind(now.dateStr)
      .all<ScheduleRow>();

    const activeSchedules = schedRes.results;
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

    return json({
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
  }

  // Direct front-dashboard attendance without full portal login
  if (method === 'POST' && path === '/api/public/quick-attendance') {
    const body = await readJson(request);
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
    } = body;

    const cleanNip =
      typeof nip_nik === 'string' && nip_nik.trim()
        ? nip_nik.trim()
        : typeof body.user_id === 'string'
          ? body.user_id.trim()
          : '';
    const cleanPass = typeof password === 'string' ? password : '';
    if (!cleanNip || !cleanPass) {
      return json({ error: 'User ID dan Password wajib diisi.' }, 400);
    }

    const normNip = cleanNip.replace(/\s+/g, '').toLowerCase();
    const user = await env.DB.prepare(
      "SELECT * FROM users WHERE REPLACE(LOWER(nip_nik), ' ', '') = ?"
    )
      .bind(normNip)
      .first<UserRow>();

    if (!user) {
      return json({ error: 'User ID atau Password salah.' }, 401);
    }
    if (user.is_active !== 1) {
      return json({ error: 'Akun pegawai ini sedang dinonaktifkan oleh Admin.' }, 403);
    }

    const envPasscode = getEnvAdminPasscode(env);
    const envAdminNip = getEnvAdminNip(env);
    const envAuthorized =
      envPasscode.length > 0 &&
      user.role === 'admin' &&
      (!envAdminNip || cleanNip === envAdminNip) &&
      (await constantTimeStringEquals(cleanPass, envPasscode));

    if (!envAuthorized) {
      if (!user.password_hash) {
        return json(
          {
            error:
              'Password akun Anda belum diaktifkan. Hubungi Admin Tata Usaha untuk aktivasi password.',
          },
          401
        );
      }
      if (!(await verifyPassword(cleanPass, user.password_hash))) {
        return json({ error: 'User ID atau Password salah.' }, 401);
      }
    }

    const now = getJakartaNow();
    const settings = await getSettings(env.DB);
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : null;
    const numLat = lat !== null && lat !== undefined ? Number(lat) : NaN;
    const numLng = lng !== null && lng !== undefined ? Number(lng) : NaN;
    const numAcc = accuracy !== null && accuracy !== undefined ? Number(accuracy) : null;

    if (action_type === 'daily_in') {
      const mode = typeof status_mode === 'string' ? status_mode : 'Hadir';
      const existing = await env.DB.prepare(
        'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
      )
        .bind(user.id, now.dateStr)
        .first<DailyAttendanceRow>();

      if (existing) {
        return json(
          {
            error: `${user.name} sudah mencatat Absen Masuk hari ini pada pukul ${existing.check_in_time} WIB (${existing.check_in_status}).`,
          },
          409
        );
      }

      const shiftRes = resolveShiftSchedule(user, shift_type, settings, now.hmStr);
      if (!shiftRes.ok) {
        return json({ error: shiftRes.error }, 400);
      }

      const gpsTarget = resolveEmployeeGpsTarget(user, settings);

      if (mode === 'Izin' || mode === 'Sakit') {
        if (!cleanNote || cleanNote.length < 5) {
          return json(
            {
              error: 'Mohon isi alasan/keterangan minimal 5 karakter untuk Izin atau Sakit.',
            },
            400
          );
        }
        await env.DB.prepare(
          `INSERT INTO daily_attendance
           (user_id, attendance_date, shift_type, check_in_time, check_in_lat, check_in_lng, check_in_distance_m, check_in_accuracy_m, check_in_status, check_in_note, created_at)
           VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?)`
        )
          .bind(
            user.id,
            now.dateStr,
            shiftRes.shiftType,
            now.timeStr,
            mode,
            cleanNote,
            `${now.dateStr} ${now.timeStr}`
          )
          .run();

        return json(
          {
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
          },
          201
        );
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
        return json({ error: 'Koordinat GPS wajib aktif untuk Absen Masuk.' }, 400);
      }

      let finalStatus: DailyStatus = shiftRes.isLate ? 'Terlambat' : 'Tepat Waktu';
      let distanceM: number | null = null;
      let targetLocationName: string = gpsTarget.ok
        ? gpsTarget.locationName
        : user.lokasi_tugas || settings.puskesmas_name;

      if (mode === 'Tugas Luar') {
        if (!cleanNote || cleanNote.length < 5) {
          return json({ error: 'Isi lokasi/uraian Tugas Luar minimal 5 karakter.' }, 400);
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
          return json({ error: gpsTarget.error }, 400);
        }
        distanceM = haversineDistanceMeters(numLat, numLng, gpsTarget.lat, gpsTarget.lng);
        targetLocationName = gpsTarget.locationName;
        if (distanceM > gpsTarget.radius) {
          return json(
            {
              error: `Lokasi Anda berjarak ${distanceM} m dari ${gpsTarget.locationName} (maksimal radius ${gpsTarget.radius} m). Pilih "Tugas Luar" jika bertugas di lapangan.`,
            },
            400
          );
        }
      } else if (hasCoords && gpsTarget.ok) {
        distanceM = haversineDistanceMeters(numLat, numLng, gpsTarget.lat, gpsTarget.lng);
      }

      await env.DB.prepare(
        `INSERT INTO daily_attendance
         (user_id, attendance_date, shift_type, check_in_time, check_in_lat, check_in_lng, check_in_distance_m, check_in_accuracy_m, check_in_status, check_in_note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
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
        )
        .run();

      return json(
        {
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
        },
        201
      );
    }

    if (action_type === 'daily_out') {
      let existing = await env.DB.prepare(
        'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
      )
        .bind(user.id, now.dateStr)
        .first<DailyAttendanceRow>();

      if (!existing) {
        existing = await env.DB.prepare(
          `SELECT * FROM daily_attendance
           WHERE user_id = ? AND shift_type = 'malam' AND check_out_time IS NULL
             AND check_in_status NOT IN ('Izin', 'Sakit')
           ORDER BY attendance_date DESC LIMIT 1`
        )
          .bind(user.id)
          .first<DailyAttendanceRow>();
      }

      if (!existing) {
        return json({ error: `${user.name} belum melakukan Absen Masuk hari ini.` }, 400);
      }
      if (existing.check_in_status === 'Izin' || existing.check_in_status === 'Sakit') {
        return json(
          { error: 'Status hari ini Izin/Sakit, tidak perlu Absen Pulang.' },
          400
        );
      }
      if (existing.check_out_time) {
        return json(
          {
            error: `${user.name} sudah mencatat Absen Pulang hari ini pukul ${existing.check_out_time} WIB.`,
          },
          409
        );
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
        return json({ error: 'Koordinat GPS wajib aktif untuk Absen Pulang.' }, 400);
      }

      const gpsTarget = resolveEmployeeGpsTarget(user, settings);
      if (
        settings.gps_verification_enabled &&
        !gpsTarget.ok &&
        existing.check_in_status !== 'Tugas Luar'
      ) {
        return json({ error: gpsTarget.error }, 400);
      }
      const refLat = gpsTarget.ok ? gpsTarget.lat : settings.lat;
      const refLng = gpsTarget.ok ? gpsTarget.lng : settings.lng;
      const refRadius = gpsTarget.ok ? gpsTarget.radius : settings.radius_meters;
      const targetLocationName = gpsTarget.ok
        ? gpsTarget.locationName
        : user.lokasi_tugas || settings.puskesmas_name;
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
        return json(
          {
            error: `Jarak GPS ${distanceM} m di luar radius ${targetLocationName} (${refRadius} m). Isi keterangan jika pulang dari tugas lapangan.`,
          },
          400
        );
      }

      await env.DB.prepare(
        `UPDATE daily_attendance
         SET check_out_time = ?, check_out_lat = ?, check_out_lng = ?, check_out_distance_m = ?, check_out_note = ?
         WHERE id = ?`
      )
        .bind(
          now.timeStr,
          hasCoords ? numLat : null,
          hasCoords ? numLng : null,
          distanceM,
          cleanNote,
          existing.id
        )
        .run();

      return json({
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
    }

    if (action_type === 'activity') {
      const schedId = Number(schedule_id);
      if (!Number.isInteger(schedId)) {
        return json({ error: 'Pilih agenda kegiatan terlebih dahulu.' }, 400);
      }
      const schedule = await env.DB.prepare('SELECT * FROM schedules WHERE id = ?')
        .bind(schedId)
        .first<ScheduleRow>();
      if (!schedule) {
        return json({ error: 'Jadwal kegiatan tidak ditemukan.' }, 404);
      }

      const existing = await env.DB.prepare(
        'SELECT * FROM activity_attendance WHERE schedule_id = ? AND user_id = ?'
      )
        .bind(schedId, user.id)
        .first();
      if (existing) {
        return json(
          { error: `${user.name} sudah mengisi absensi untuk "${schedule.title}".` },
          409
        );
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
          return json({ error: 'Kegiatan ini memerlukan lokasi GPS aktif.' }, 400);
        }
        if (distanceM !== null && distanceM > schedule.radius_meters) {
          return json(
            {
              error: `Jarak GPS ${distanceM} m di luar radius kegiatan (maks ${schedule.radius_meters} m).`,
            },
            400
          );
        }
      }

      if (
        (cleanStatus === 'Izin' || cleanStatus === 'Tugas Luar') &&
        (!cleanNote || cleanNote.length < 4)
      ) {
        return json(
          { error: 'Mohon isi keterangan singkat untuk status Izin atau Tugas Luar.' },
          400
        );
      }

      const checkedAt = `${now.dateStr} ${now.timeStr}`;
      await env.DB.prepare(
        `INSERT INTO activity_attendance
         (schedule_id, user_id, category, status, checked_in_at, lat, lng, distance_m, accuracy_m, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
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
        )
        .run();

      return json(
        {
          ok: true,
          employee_name: user.name,
          unit_poli: user.unit_poli,
          jabatan: user.jabatan,
          action_label: schedule.title,
          status: cleanStatus,
          timestamp_wib: `${checkedAt} WIB`,
          distance_m: distanceM,
        },
        201
      );
    }

    return json({ error: 'Pilihan jenis absen tidak valid.' }, 400);
  }

  // First-run admin claim bootstrap (atomic single-statement claim guard)
  if (method === 'POST' && path === '/api/auth/setup-admin') {
    if (getEnvAdminPasscode(env).length > 0) {
      return json({ error: 'Konfigurasi admin dikelola oleh environment server.' }, 403);
    }

    const body = await readJson(request);
    const { nip_nik, user_id, name, jabatan, password, seed_demo } = body;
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
      return json({ error: 'User ID harus terdiri dari 3 hingga 32 karakter.' }, 400);
    }
    if (cleanName.length < 3 || cleanName.length > 100) {
      return json({ error: 'Nama lengkap minimal 3 karakter.' }, 400);
    }
    if (cleanPassword.length < 6) {
      return json({ error: 'Password minimal 6 karakter.' }, 400);
    }

    const now = getJakartaNow();
    const createdAt = `${now.dateStr} ${now.timeStr}`;
    const pwHash = await hashPassword(cleanPassword);

    try {
      const insertRes = await env.DB.prepare(
        `INSERT INTO users (nip_nik, name, jabatan, unit_poli, status_pegawai, role, password_hash, is_active, created_at)
         SELECT ?, ?, ?, 'Tata Usaha', 'PNS', 'admin', ?, 1, ?
         WHERE NOT EXISTS (
           SELECT 1 FROM users WHERE role = 'admin' AND password_hash IS NOT NULL AND is_active = 1
         )`
      )
        .bind(cleanNip, cleanName, cleanJabatan, pwHash, createdAt)
        .run();

      if (!insertRes.meta.changes) {
        return json(
          {
            error:
              'Akun admin sudah diklaim sebelumnya. Silakan login menggunakan User ID.',
          },
          403
        );
      }

      const newAdminId = Number(insertRes.meta.last_row_id);
      if (seed_demo !== false) {
        await seedDemoData(env.DB, newAdminId);
      }

      const adminUser = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
        .bind(newAdminId)
        .first<UserRow>();
      if (!adminUser) {
        return json({ error: 'Gagal memuat akun admin baru.' }, 500);
      }

      const secret = await getOrCreateSessionSecret(env.DB, env);
      const token = await signAuthToken(
        {
          uid: adminUser.id,
          nip: adminUser.nip_nik,
          role: adminUser.role,
        },
        secret
      );

      return json({ token, user: toSafeUser(adminUser) }, 201);
    } catch {
      return json({ error: 'User ID sudah terdaftar atau data tidak valid.' }, 400);
    }
  }

  // Login with User ID + Password
  if (method === 'POST' && path === '/api/auth/login') {
    const body = await readJson(request);
    const { nip_nik, user_id, password } = body;
    const cleanNip =
      typeof nip_nik === 'string' && nip_nik.trim()
        ? nip_nik.trim()
        : typeof user_id === 'string'
          ? user_id.trim()
          : '';
    const cleanPass = typeof password === 'string' ? password : '';

    if (!cleanNip || !cleanPass) {
      return json({ error: 'User ID dan Password wajib diisi.' }, 400);
    }

    const envPasscode = getEnvAdminPasscode(env);
    const envAdminNip = getEnvAdminNip(env);

    const normNip = cleanNip.replace(/\s+/g, '').toLowerCase();
    let user = await env.DB.prepare(
      "SELECT * FROM users WHERE REPLACE(LOWER(nip_nik), ' ', '') = ?"
    )
      .bind(normNip)
      .first<UserRow>();

    if (envPasscode.length > 0) {
      const nipMatchesEnv = !envAdminNip || cleanNip === envAdminNip;
      if (nipMatchesEnv && (await constantTimeStringEquals(cleanPass, envPasscode))) {
        if (!user) {
          const now = getJakartaNow();
          const info = await env.DB.prepare(
            `INSERT INTO users (nip_nik, name, jabatan, unit_poli, status_pegawai, role, password_hash, is_active, created_at)
             VALUES (?, 'Administrator Puskesmas', 'Admin Kepegawaian', 'Tata Usaha', 'PNS', 'admin', NULL, 1, ?)`
          )
            .bind(cleanNip, `${now.dateStr} ${now.timeStr}`)
            .run();
          const newId = Number(info.meta.last_row_id);
          await seedDemoData(env.DB, newId);
          user = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
            .bind(newId)
            .first<UserRow>();
        } else if (user.role !== 'admin') {
          return json({ error: 'User ID atau Password salah.' }, 401);
        }

        if (!user || user.is_active !== 1) {
          return json({ error: 'Akun pegawai ini sedang dinonaktifkan.' }, 403);
        }

        const secret = await getOrCreateSessionSecret(env.DB, env);
        const token = await signAuthToken(
          {
            uid: user.id,
            nip: user.nip_nik,
            role: user.role,
          },
          secret
        );
        return json({ token, user: toSafeUser(user) });
      }
    }

    if (!user) {
      return json({ error: 'User ID atau Password salah.' }, 401);
    }
    if (user.is_active !== 1) {
      return json({ error: 'Akun pegawai ini sedang dinonaktifkan oleh Admin.' }, 403);
    }
    if (!user.password_hash) {
      return json(
        {
          error:
            'Akun ini belum memiliki password aktif. Hubungi Admin Tata Usaha untuk aktivasi password.',
        },
        401
      );
    }
    if (!(await verifyPassword(cleanPass, user.password_hash))) {
      return json({ error: 'User ID atau Password salah.' }, 401);
    }

    const secret = await getOrCreateSessionSecret(env.DB, env);
    const token = await signAuthToken(
      {
        uid: user.id,
        nip: user.nip_nik,
        role: user.role,
      },
      secret
    );

    return json({ token, user: toSafeUser(user) });
  }

  // All routes below require authentication
  const authResult = await requireAuth(request, env);
  if ('error' in authResult) {
    return authResult.error;
  }
  const currentUser = authResult.user;

  if (method === 'GET' && path === '/api/auth/me') {
    return json({ user: toSafeUser(currentUser) });
  }

  if (method === 'POST' && path === '/api/auth/change-password') {
    const body = await readJson(request);
    const { current_password, new_password } = body;
    if (typeof new_password !== 'string' || new_password.length < 6) {
      return json({ error: 'Password baru minimal 6 karakter.' }, 400);
    }
    if (
      currentUser.password_hash &&
      !(await verifyPassword(String(current_password || ''), currentUser.password_hash))
    ) {
      return json({ error: 'Password lama tidak sesuai.' }, 400);
    }
    const nextHash = await hashPassword(new_password);
    await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .bind(nextHash, currentUser.id)
      .run();
    return json({ ok: true, message: 'Password berhasil diperbarui.' });
  }

  if (method === 'GET' && path === '/api/settings') {
    const settings = await getSettings(env.DB);
    return json({
      settings,
      serverNow: getJakartaNow(),
    });
  }

  if (method === 'PUT' && path === '/api/settings') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const body = await readJson(request);
    const updated = await updateSettings(env.DB, body);
    return json({ settings: updated });
  }

  if (method === 'GET' && path === '/api/pustu-locations') {
    const locations = await listPustuLocations(env.DB);
    return json({ locations });
  }

  if (method === 'POST' && path === '/api/pustu-locations') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const body = await readJson(request);
    const { name, lat, lng, radius_meters, sync_employees } = body || {};
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
    const numLat = Number(lat);
    const numLng = Number(lng);
    const numRadius = Math.max(25, Math.min(10000, Math.round(Number(radius_meters) || 150)));

    if (cleanName.length < 2) {
      return json({ error: 'Nama Pustu / Polindes wajib diisi (minimal 2 karakter).' }, 400);
    }
    if (lat === '' || lat === null || lat === undefined || !Number.isFinite(numLat) || numLat < -90 || numLat > 90) {
      return json({ error: 'Latitude tidak valid (rentang -90 hingga 90).' }, 400);
    }
    if (lng === '' || lng === null || lng === undefined || !Number.isFinite(numLng) || numLng < -180 || numLng > 180) {
      return json({ error: 'Longitude tidak valid (rentang -180 hingga 180).' }, 400);
    }

    try {
      const result = await createPustuLocation(env.DB, {
        name: cleanName,
        lat: numLat,
        lng: numLng,
        radius_meters: numRadius,
        sync_employees: sync_employees !== false,
      });
      return json(result, 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        return json({ error: 'Nama Pustu / Polindes sudah terdaftar.' }, 409);
      }
      return json({ error: 'Gagal menyimpan lokasi Pustu / Polindes.' }, 500);
    }
  }

  const pustuLocMatch = path.match(/^\/api\/pustu-locations\/(\d+)$/);
  if (pustuLocMatch) {
    const id = Number(pustuLocMatch[1]);
    if (method === 'PUT') {
      const adminErr = requireAdmin(currentUser);
      if (adminErr) return adminErr;
      const body = await readJson(request);
      const { name, lat, lng, radius_meters, sync_employees } = body || {};
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
      const numLat = Number(lat);
      const numLng = Number(lng);
      const numRadius = Math.max(25, Math.min(10000, Math.round(Number(radius_meters) || 150)));

      if (cleanName.length < 2) {
        return json({ error: 'Nama Pustu / Polindes wajib diisi (minimal 2 karakter).' }, 400);
      }
      if (lat === '' || lat === null || lat === undefined || !Number.isFinite(numLat) || numLat < -90 || numLat > 90) {
        return json({ error: 'Latitude tidak valid (rentang -90 hingga 90).' }, 400);
      }
      if (lng === '' || lng === null || lng === undefined || !Number.isFinite(numLng) || numLng < -180 || numLng > 180) {
        return json({ error: 'Longitude tidak valid (rentang -180 hingga 180).' }, 400);
      }

      try {
        const result = await updatePustuLocation(env.DB, id, {
          name: cleanName,
          lat: numLat,
          lng: numLng,
          radius_meters: numRadius,
          sync_employees: sync_employees !== false,
        });
        if (!result) {
          return json({ error: 'Data lokasi Pustu / Polindes tidak ditemukan.' }, 404);
        }
        return json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('UNIQUE')) {
          return json({ error: 'Nama Pustu / Polindes sudah digunakan oleh lokasi lain.' }, 409);
        }
        return json({ error: 'Gagal memperbarui lokasi Pustu / Polindes.' }, 500);
      }
    }

    if (method === 'DELETE') {
      const adminErr = requireAdmin(currentUser);
      if (adminErr) return adminErr;
      const deleted = await deletePustuLocation(env.DB, id);
      if (!deleted) {
        return json({ error: 'Data lokasi Pustu / Polindes tidak ditemukan.' }, 404);
      }
      return json({ ok: true });
    }
  }

  if (method === 'GET' && path === '/api/reminders') {
    const uid = currentUser.id;
    const now = getJakartaNow();
    const settings = await getSettings(env.DB);
    const gpsTarget = resolveEmployeeGpsTarget(currentUser, settings);
    const targetLocationName = gpsTarget.ok
      ? gpsTarget.locationName
      : currentUser.lokasi_tugas || settings.puskesmas_name;

    const [todayDailyRaw, openNightShift, todaySchedRes, upcomingSchedRes, attendedRes] =
      await Promise.all([
        env.DB.prepare(
          'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
        )
          .bind(uid, now.dateStr)
          .first<DailyAttendanceRow>(),
        env.DB.prepare(
          `SELECT * FROM daily_attendance
           WHERE user_id = ? AND shift_type = 'malam' AND check_out_time IS NULL
             AND check_in_status NOT IN ('Izin', 'Sakit')
           ORDER BY attendance_date DESC LIMIT 1`
        )
          .bind(uid)
          .first<DailyAttendanceRow>(),
        env.DB.prepare('SELECT * FROM schedules WHERE event_date = ? ORDER BY start_time ASC')
          .bind(now.dateStr)
          .all<ScheduleRow>(),
        env.DB.prepare(
          'SELECT * FROM schedules WHERE event_date > ? ORDER BY event_date ASC, start_time ASC LIMIT 10'
        )
          .bind(now.dateStr)
          .all<ScheduleRow>(),
        env.DB.prepare('SELECT schedule_id FROM activity_attendance WHERE user_id = ?')
          .bind(uid)
          .all<{ schedule_id: number }>(),
      ]);

    const todayDaily = todayDailyRaw || openNightShift;
    const attendedScheduleIds = new Set(attendedRes.results.map((r) => r.schedule_id));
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
    const isRawatInap = currentUser.jenis_karyawan === 'rawat_inap';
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
            message:
              'Pilih Shift Pagi, Sore, atau Malam sesuai jadwal jaga Anda di Gedung Puskesmas Kebonagung.',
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

    for (const sc of todaySchedRes.results) {
      if (attendedScheduleIds.has(sc.id)) continue;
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
          urgency:
            nowMin >= startMin && nowMin <= endMin
              ? 'active'
              : delta < 0
                ? 'missed_warning'
                : 'upcoming',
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

    return json({
      serverNow: now,
      reminders,
      upcomingSchedules: upcomingSchedRes.results,
    });
  }

  // Daily GPS Attendance
  if (method === 'GET' && path === '/api/attendance/today') {
    const now = getJakartaNow();
    const [todayRow, openNightRow, recentRes] = await Promise.all([
      env.DB.prepare(
        'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
      )
        .bind(currentUser.id, now.dateStr)
        .first<DailyAttendanceRow>(),
      env.DB.prepare(
        `SELECT * FROM daily_attendance
         WHERE user_id = ? AND shift_type = 'malam' AND check_out_time IS NULL
           AND check_in_status NOT IN ('Izin', 'Sakit')
         ORDER BY attendance_date DESC LIMIT 1`
      )
        .bind(currentUser.id)
        .first<DailyAttendanceRow>(),
      env.DB.prepare(
        'SELECT * FROM daily_attendance WHERE user_id = ? ORDER BY attendance_date DESC LIMIT 14'
      )
        .bind(currentUser.id)
        .all<DailyAttendanceRow>(),
    ]);

    return json({
      todayDate: now.dateStr,
      serverNow: now,
      today: todayRow || openNightRow || null,
      recent: recentRes.results,
    });
  }

  if (method === 'POST' && path === '/api/attendance/daily/check-in') {
    const uid = currentUser.id;
    const now = getJakartaNow();
    const settings = await getSettings(env.DB);
    const body = await readJson(request);
    const { lat, lng, accuracy, status_mode, shift_type, note } = body;
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : null;
    const mode = typeof status_mode === 'string' ? status_mode : 'Hadir';

    const existing = await env.DB.prepare(
      'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
    )
      .bind(uid, now.dateStr)
      .first<DailyAttendanceRow>();

    if (existing) {
      return json({ error: 'Anda sudah mencatat absen masuk hari ini.' }, 409);
    }

    const shiftRes = resolveShiftSchedule(currentUser, shift_type, settings, now.hmStr);
    if (!shiftRes.ok) {
      return json({ error: shiftRes.error }, 400);
    }

    if (mode === 'Izin' || mode === 'Sakit') {
      if (!cleanNote || cleanNote.length < 5) {
        return json(
          {
            error:
              'Mohon cantumkan alasan/keterangan minimal 5 karakter untuk Izin atau Sakit.',
          },
          400
        );
      }
      const info = await env.DB.prepare(
        `INSERT INTO daily_attendance
         (user_id, attendance_date, shift_type, check_in_time, check_in_lat, check_in_lng, check_in_distance_m, check_in_accuracy_m, check_in_status, check_in_note, created_at)
         VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?)`
      )
        .bind(
          uid,
          now.dateStr,
          shiftRes.shiftType,
          now.timeStr,
          mode,
          cleanNote,
          `${now.dateStr} ${now.timeStr}`
        )
        .run();

      const created = await env.DB.prepare('SELECT * FROM daily_attendance WHERE id = ?')
        .bind(Number(info.meta.last_row_id))
        .first<DailyAttendanceRow>();
      return json({ record: created }, 201);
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
      return json({ error: 'Koordinat GPS wajib aktif untuk absensi masuk harian.' }, 400);
    }

    const gpsTarget = resolveEmployeeGpsTarget(currentUser, settings);
    let finalStatus: DailyStatus = shiftRes.isLate ? 'Terlambat' : 'Tepat Waktu';
    let distanceM: number | null = null;

    if (mode === 'Tugas Luar') {
      if (!cleanNote || cleanNote.length < 5) {
        return json(
          {
            error:
              'Isi lokasi/uraian Tugas Luar (Posyandu/Pusling/Dinas) minimal 5 karakter.',
          },
          400
        );
      }
      finalStatus = 'Tugas Luar';
      const refLat = gpsTarget.ok ? gpsTarget.lat : settings.lat;
      const refLng = gpsTarget.ok ? gpsTarget.lng : settings.lng;
      if (hasCoords) {
        distanceM = haversineDistanceMeters(numLat, numLng, refLat, refLng);
      }
    } else if (settings.gps_verification_enabled) {
      if (!gpsTarget.ok) {
        return json({ error: gpsTarget.error }, 400);
      }
      distanceM = haversineDistanceMeters(numLat, numLng, gpsTarget.lat, gpsTarget.lng);
      if (distanceM > gpsTarget.radius) {
        return json(
          {
            error: `Lokasi Anda berjarak ${distanceM} m dari ${gpsTarget.locationName} (maksimal radius ${gpsTarget.radius} m). Gunakan mode "Tugas Luar" jika sedang bertugas di lapangan.`,
            distance_m: distanceM,
            max_radius_m: gpsTarget.radius,
          },
          400
        );
      }
    } else if (hasCoords && gpsTarget.ok) {
      distanceM = haversineDistanceMeters(numLat, numLng, gpsTarget.lat, gpsTarget.lng);
    }

    const info = await env.DB.prepare(
      `INSERT INTO daily_attendance
       (user_id, attendance_date, shift_type, check_in_time, check_in_lat, check_in_lng, check_in_distance_m, check_in_accuracy_m, check_in_status, check_in_note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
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
      )
      .run();

    const created = await env.DB.prepare('SELECT * FROM daily_attendance WHERE id = ?')
      .bind(Number(info.meta.last_row_id))
      .first<DailyAttendanceRow>();
    return json({ record: created }, 201);
  }

  if (method === 'POST' && path === '/api/attendance/daily/check-out') {
    const uid = currentUser.id;
    const now = getJakartaNow();
    const settings = await getSettings(env.DB);
    const body = await readJson(request);
    const { lat, lng, note } = body;
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : null;

    let existing = await env.DB.prepare(
      'SELECT * FROM daily_attendance WHERE user_id = ? AND attendance_date = ?'
    )
      .bind(uid, now.dateStr)
      .first<DailyAttendanceRow>();

    if (!existing) {
      existing = await env.DB.prepare(
        `SELECT * FROM daily_attendance
         WHERE user_id = ? AND shift_type = 'malam' AND check_out_time IS NULL
           AND check_in_status NOT IN ('Izin', 'Sakit')
         ORDER BY attendance_date DESC LIMIT 1`
      )
        .bind(uid)
        .first<DailyAttendanceRow>();
    }

    if (!existing) {
      return json({ error: 'Anda belum melakukan Absen Masuk hari ini.' }, 400);
    }
    if (existing.check_in_status === 'Izin' || existing.check_in_status === 'Sakit') {
      return json(
        { error: 'Status hari ini adalah Izin/Sakit, tidak perlu Absen Pulang.' },
        400
      );
    }
    if (existing.check_out_time) {
      return json({ error: 'Anda sudah melakukan Absen Pulang hari ini.' }, 409);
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
      return json({ error: 'Koordinat GPS wajib aktif untuk Absen Pulang.' }, 400);
    }

    const gpsTarget = resolveEmployeeGpsTarget(currentUser, settings);
    if (
      settings.gps_verification_enabled &&
      !gpsTarget.ok &&
      existing.check_in_status !== 'Tugas Luar'
    ) {
      return json({ error: gpsTarget.error }, 400);
    }
    const refLat = gpsTarget.ok ? gpsTarget.lat : settings.lat;
    const refLng = gpsTarget.ok ? gpsTarget.lng : settings.lng;
    const refRadius = gpsTarget.ok ? gpsTarget.radius : settings.radius_meters;
    const targetLocationName = gpsTarget.ok
      ? gpsTarget.locationName
      : currentUser.lokasi_tugas || settings.puskesmas_name;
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
      return json(
        {
          error: `Jarak GPS ${distanceM} m di luar radius ${targetLocationName} (${refRadius} m). Jika pulang dari tugas lapangan, isi catatan keterangan.`,
          distance_m: distanceM,
        },
        400
      );
    }

    await env.DB.prepare(
      `UPDATE daily_attendance
       SET check_out_time = ?, check_out_lat = ?, check_out_lng = ?, check_out_distance_m = ?, check_out_note = ?
       WHERE id = ?`
    )
      .bind(
        now.timeStr,
        hasCoords ? numLat : null,
        hasCoords ? numLng : null,
        distanceM,
        cleanNote,
        existing.id
      )
      .run();

    const updated = await env.DB.prepare('SELECT * FROM daily_attendance WHERE id = ?')
      .bind(existing.id)
      .first<DailyAttendanceRow>();
    return json({ record: updated });
  }

  if (method === 'GET' && path === '/api/attendance/today-all') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const now = getJakartaNow();
    const res = await env.DB.prepare(
      `SELECT u.id as user_id, u.nip_nik, u.name, u.jabatan, u.unit_poli, u.status_pegawai,
              u.jenis_karyawan, u.lokasi_tugas,
              d.shift_type, d.check_in_time, d.check_out_time, d.check_in_status, d.check_in_distance_m, d.check_in_note
       FROM users u
       LEFT JOIN daily_attendance d ON d.user_id = u.id AND d.attendance_date = ?
       WHERE u.is_active = 1
       ORDER BY u.name ASC`
    )
      .bind(now.dateStr)
      .all();

    return json({ date: now.dateStr, rows: res.results });
  }

  // Live Attendance Data by Date (defaults to today WIB; Admin sees all employees, Pegawai sees own records)
  if (method === 'GET' && path === '/api/attendance/by-date') {
    const now = getJakartaNow();
    const rawDate = (url.searchParams.get('date') || '').trim();
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : now.dateStr;
    const isAdminView = currentUser.role === 'admin';

    const [dailyRes, activityRes] = await Promise.all([
      isAdminView
        ? env.DB.prepare(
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
            .bind(targetDate)
            .all()
        : env.DB.prepare(
            `SELECT u.id as user_id, u.nip_nik, u.name, u.jabatan, u.unit_poli, u.status_pegawai,
                    u.jenis_karyawan, u.lokasi_tugas,
                    d.shift_type, d.check_in_time, d.check_out_time, d.check_in_status,
                    d.check_in_distance_m, d.check_in_note, d.check_out_note
             FROM users u
             LEFT JOIN daily_attendance d ON d.user_id = u.id AND d.attendance_date = ?
             WHERE u.id = ?`
          )
            .bind(targetDate, currentUser.id)
            .all(),
      isAdminView
        ? env.DB.prepare(
            `SELECT a.id, a.schedule_id, s.title as schedule_title, s.category, s.location_name,
                    a.user_id, u.nip_nik, u.name, u.unit_poli,
                    a.status, a.checked_in_at, a.distance_m, a.note
             FROM activity_attendance a
             JOIN schedules s ON s.id = a.schedule_id
             JOIN users u ON u.id = a.user_id
             WHERE s.event_date = ? OR a.checked_in_at LIKE ?
             ORDER BY a.checked_in_at DESC, u.name COLLATE NOCASE ASC`
          )
            .bind(targetDate, `${targetDate}%`)
            .all()
        : env.DB.prepare(
            `SELECT a.id, a.schedule_id, s.title as schedule_title, s.category, s.location_name,
                    a.user_id, u.nip_nik, u.name, u.unit_poli,
                    a.status, a.checked_in_at, a.distance_m, a.note
             FROM activity_attendance a
             JOIN schedules s ON s.id = a.schedule_id
             JOIN users u ON u.id = a.user_id
             WHERE a.user_id = ? AND (s.event_date = ? OR a.checked_in_at LIKE ?)
             ORDER BY a.checked_in_at DESC`
          )
            .bind(currentUser.id, targetDate, `${targetDate}%`)
            .all(),
    ]);

    return json({
      date: targetDate,
      today: now.dateStr,
      serverTime: now.timeStr,
      isAdminView,
      dailyRows: dailyRes.results,
      activityRows: activityRes.results,
    });
  }

  // Schedules & Activities
  if (method === 'GET' && path === '/api/schedules') {
    const uid = currentUser.id;
    const category = url.searchParams.get('category') || '';
    const monthParam = url.searchParams.get('month') || '';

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

    const schedulesRes = await env.DB.prepare(sql).bind(...params).all();
    return json({ schedules: schedulesRes.results });
  }

  if (method === 'POST' && path === '/api/schedules') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const body = await readJson(request);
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
    } = body;

    if (!VALID_CATEGORIES.has(category as ActivityCategory)) {
      return json({ error: 'Kategori kegiatan tidak valid.' }, 400);
    }
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const cleanLocation = typeof location_name === 'string' ? location_name.trim() : '';
    if (cleanTitle.length < 3 || cleanLocation.length < 2) {
      return json({ error: 'Judul agenda dan lokasi wajib diisi.' }, 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(event_date || ''))) {
      return json({ error: 'Format tanggal harus YYYY-MM-DD.' }, 400);
    }

    const now = getJakartaNow();
    const settings = await getSettings(env.DB);
    const info = await env.DB.prepare(
      `INSERT INTO schedules
       (category, title, description, event_date, start_time, end_time, location_name, require_gps, custom_lat, custom_lng, radius_meters, reminder_minutes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)`
    )
      .bind(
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
        currentUser.id,
        `${now.dateStr} ${now.timeStr}`
      )
      .run();

    const created = await env.DB.prepare('SELECT * FROM schedules WHERE id = ?')
      .bind(Number(info.meta.last_row_id))
      .first();
    return json({ schedule: created }, 201);
  }

  const schedIdMatch = path.match(/^\/api\/schedules\/(\d+)$/);
  if (schedIdMatch && method === 'PUT') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const id = Number(schedIdMatch[1]);
    const existing = await env.DB.prepare('SELECT * FROM schedules WHERE id = ?')
      .bind(id)
      .first<ScheduleRow>();
    if (!existing) {
      return json({ error: 'Agenda tidak ditemukan.' }, 404);
    }

    const body = await readJson(request);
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
    } = body;

    const nextCat = VALID_CATEGORIES.has(category as ActivityCategory)
      ? (category as ActivityCategory)
      : existing.category;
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

    await env.DB.prepare(
      `UPDATE schedules
       SET category = ?, title = ?, description = ?, event_date = ?, start_time = ?, end_time = ?,
           location_name = ?, require_gps = ?, radius_meters = ?, reminder_minutes = ?
       WHERE id = ?`
    )
      .bind(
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
      )
      .run();

    const updated = await env.DB.prepare('SELECT * FROM schedules WHERE id = ?')
      .bind(id)
      .first();
    return json({ schedule: updated });
  }

  if (schedIdMatch && method === 'DELETE') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const id = Number(schedIdMatch[1]);
    await env.DB.prepare('DELETE FROM schedules WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }

  const schedAttendeesMatch = path.match(/^\/api\/schedules\/(\d+)\/attendees$/);
  if (schedAttendeesMatch && method === 'GET') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const id = Number(schedAttendeesMatch[1]);
    const rowsRes = await env.DB.prepare(
      `SELECT a.*, u.nip_nik, u.name, u.jabatan, u.unit_poli
       FROM activity_attendance a
       JOIN users u ON u.id = a.user_id
       WHERE a.schedule_id = ?
       ORDER BY a.checked_in_at DESC`
    )
      .bind(id)
      .all();
    return json({ attendees: rowsRes.results });
  }

  if (method === 'POST' && path === '/api/attendance/activity') {
    const uid = currentUser.id;
    const body = await readJson(request);
    const { schedule_id, status, lat, lng, accuracy, note } = body;
    const schedId = Number(schedule_id);
    if (!Number.isInteger(schedId)) {
      return json({ error: 'Jadwal kegiatan tidak valid.' }, 400);
    }

    const schedule = await env.DB.prepare('SELECT * FROM schedules WHERE id = ?')
      .bind(schedId)
      .first<ScheduleRow>();
    if (!schedule) {
      return json({ error: 'Jadwal kegiatan tidak ditemukan.' }, 404);
    }

    const existing = await env.DB.prepare(
      'SELECT * FROM activity_attendance WHERE schedule_id = ? AND user_id = ?'
    )
      .bind(schedId, uid)
      .first();
    if (existing) {
      return json({ error: 'Anda sudah mengisi absensi untuk kegiatan ini.' }, 409);
    }

    const cleanStatus = status === 'Izin' || status === 'Tugas Luar' ? status : 'Hadir';
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 300) : null;
    const settings = await getSettings(env.DB);
    const targetLat = schedule.custom_lat ?? settings.lat;
    const targetLng = schedule.custom_lng ?? settings.lng;

    let distanceM: number | null = null;
    const numLat = lat !== null && lat !== undefined ? Number(lat) : NaN;
    const numLng = lng !== null && lng !== undefined ? Number(lng) : NaN;
    const numAcc = accuracy !== undefined && accuracy !== null ? Number(accuracy) : null;

    if (Number.isFinite(numLat) && Number.isFinite(numLng)) {
      distanceM = haversineDistanceMeters(numLat, numLng, targetLat, targetLng);
    }

    if (
      settings.gps_verification_enabled &&
      schedule.require_gps === 1 &&
      cleanStatus === 'Hadir'
    ) {
      if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
        return json({ error: 'Kegiatan ini memerlukan verifikasi lokasi GPS aktif.' }, 400);
      }
      if (distanceM !== null && distanceM > schedule.radius_meters) {
        return json(
          {
            error: `Lokasi Anda berjarak ${distanceM} m dari titik kegiatan (maks ${schedule.radius_meters} m). Pilih status "Tugas Luar" jika sedang bertugas di luar gedung.`,
            distance_m: distanceM,
          },
          400
        );
      }
    }

    if (
      (cleanStatus === 'Izin' || cleanStatus === 'Tugas Luar') &&
      (!cleanNote || cleanNote.length < 4)
    ) {
      return json(
        {
          error: 'Mohon isi keterangan/catatan singkat untuk status Izin atau Tugas Luar.',
        },
        400
      );
    }

    const now = getJakartaNow();
    const checkedAt = `${now.dateStr} ${now.timeStr}`;
    const info = await env.DB.prepare(
      `INSERT INTO activity_attendance
       (schedule_id, user_id, category, status, checked_in_at, lat, lng, distance_m, accuracy_m, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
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
      )
      .run();

    const created = await env.DB.prepare('SELECT * FROM activity_attendance WHERE id = ?')
      .bind(Number(info.meta.last_row_id))
      .first();
    return json({ record: created }, 201);
  }

  // Automatic Monthly Recap & Excel Export
  if (method === 'GET' && path === '/api/reports/monthly') {
    const now = getJakartaNow();
    const rawDate = (url.searchParams.get('date') || '').trim();
    const dateFilter = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
    const year = dateFilter ? Number(dateFilter.slice(0, 4)) : Number(url.searchParams.get('year')) || now.year;
    const month = dateFilter ? Number(dateFilter.slice(5, 7)) : Number(url.searchParams.get('month')) || now.month;
    const scope = url.searchParams.get('scope') || 'auto';

    if (month < 1 || month > 12 || year < 2020 || year > 2100) {
      return json({ error: 'Periode bulan atau tahun tidak valid.' }, 400);
    }

    const onlyUserId =
      currentUser.role !== 'admin' || scope === 'me' ? currentUser.id : undefined;

    const recap = await computeMonthlyRecap(env.DB, year, month, onlyUserId, dateFilter);
    return json(recap);
  }

  if (method === 'GET' && path === '/api/reports/export') {
    const now = getJakartaNow();
    const rawDate = (url.searchParams.get('date') || '').trim();
    const dateFilter = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
    const year = dateFilter
      ? Math.max(2020, Math.min(2100, Number(dateFilter.slice(0, 4))))
      : Math.max(2020, Math.min(2100, Number(url.searchParams.get('year')) || now.year));
    const month = dateFilter
      ? Math.max(1, Math.min(12, Number(dateFilter.slice(5, 7))))
      : Math.max(1, Math.min(12, Number(url.searchParams.get('month')) || now.month));
    const scope = url.searchParams.get('scope') || 'auto';

    const onlyUserId =
      currentUser.role !== 'admin' || scope === 'me' ? currentUser.id : undefined;

    const bytes = await generateMonthlyExcelBytes(env.DB, year, month, onlyUserId, dateFilter);
    const filename = dateFilter
      ? `Rekap_Absensi_Puskesmas_Kebonagung_${dateFilter}.xlsx`
      : `Rekap_Absensi_Puskesmas_Kebonagung_${year}_${String(month).padStart(2, '0')}.xlsx`;

    return new Response(bytes as BodyInit, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  // Admin: Employee Management
  if (method === 'GET' && path === '/api/users') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const res = await env.DB.prepare('SELECT * FROM users ORDER BY role ASC, name COLLATE NOCASE ASC').all<UserRow>();
    return json({ users: res.results.map(toSafeUser) });
  }

  if (method === 'POST' && path === '/api/users') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const body = await readJson(request);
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
    } = body;

    const cleanNip =
      typeof nip_nik === 'string' && nip_nik.trim()
        ? nip_nik.trim()
        : typeof body.user_id === 'string'
          ? body.user_id.trim()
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
      return json({ error: 'User ID (3–32 karakter), Nama, Jabatan, dan Unit/Poli wajib diisi.' }, 400);
    }
    if (cleanPassword.length < 6) {
      return json({ error: 'Password awal pegawai minimal 6 karakter.' }, 400);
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
        return json(
          {
            error:
              'Pegawai Pustu / Polindes wajib memiliki koordinat Latitude dan Longitude gedung desa.',
          },
          400
        );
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
        return json({ error: 'Koordinat GPS Pustu / Polindes tidak valid.' }, 400);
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
    const pwHash = await hashPassword(cleanPassword);

    try {
      const info = await env.DB.prepare(
        `INSERT INTO users (nip_nik, name, jabatan, unit_poli, status_pegawai, role, jenis_karyawan, lokasi_tugas, lokasi_lat, lokasi_lng, lokasi_radius_m, password_hash, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
        .bind(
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
          `${now.dateStr} ${now.timeStr}`
        )
        .run();
      const created = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
        .bind(Number(info.meta.last_row_id))
        .first<UserRow>();
      return json({ user: created ? toSafeUser(created) : null }, 201);
    } catch {
      return json({ error: 'User ID tersebut sudah terdaftar.' }, 409);
    }
  }

  if (method === 'GET' && path === '/api/users/template') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const withDataParam = url.searchParams.get('with_data');
    const withData = withDataParam === '1' || withDataParam === 'true';
    const bytes = await generateEmployeeTemplateBytes(env.DB, withData);
    const filename = withData
      ? 'Data_Pegawai_Puskesmas_Kebonagung.xlsx'
      : 'Format_Data_Pegawai_Puskesmas_Kebonagung.xlsx';
    return new Response(bytes as BodyInit, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  if (method === 'POST' && path === '/api/users/bulk') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const body = await readJson(request);
    const rows = body.rows;
    const importMode = body.mode === 'skip_existing' ? 'skip_existing' : 'upsert';

    if (!Array.isArray(rows) || rows.length === 0) {
      return json({ error: 'Tidak ada baris data pegawai untuk diunggah.' }, 400);
    }
    if (rows.length > 500) {
      return json({ error: 'Maksimal 500 data pegawai per unggahan.' }, 400);
    }

    const now = getJakartaNow();
    const createdAt = `${now.dateStr} ${now.timeStr}`;

    const existingUsersRes = await env.DB.prepare('SELECT id, nip_nik, role FROM users').all<{
      id: number;
      nip_nik: string;
      role: UserRole;
    }>();
    const existingByNip = new Map<string, { id: number; role: UserRole }>();
    for (const u of existingUsersRes.results) {
      existingByNip.set(u.nip_nik.replace(/\s+/g, '').toLowerCase(), { id: u.id, role: u.role });
    }

    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    let defaultPasswordHash: string | null = null;
    const failed: Array<{ rowNumber: number; nip_nik: string; error: string }> = [];
    const statements: D1PreparedStatement[] = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const raw = (rows[idx] || {}) as Record<string, unknown>;
      const rowNum = Number(raw.rowNumber) || idx + 2;
      const cleanNip =
        typeof raw.nip_nik === 'string' && raw.nip_nik.trim()
          ? raw.nip_nik.trim()
          : typeof raw.user_id === 'string'
            ? raw.user_id.trim()
            : '';
      const cleanName = typeof raw.name === 'string' ? raw.name.trim() : '';
      const rawJabatan = typeof raw.jabatan === 'string' ? raw.jabatan.trim() : '';
      const rawUnit = typeof raw.unit_poli === 'string' ? raw.unit_poli.trim() : '';
      const cleanStatus =
        typeof raw.status_pegawai === 'string' && raw.status_pegawai.trim()
          ? raw.status_pegawai.trim()
          : 'PNS';
      const cleanRole: UserRole = raw.role === 'admin' ? 'admin' : 'pegawai';
      const cleanJenis: EmployeeCategory = normalizeEmployeeCategory(raw.jenis_karyawan);
      const rawPass = typeof raw.password === 'string' ? raw.password : '';
      const cleanJabatan = rawJabatan || 'Pegawai Puskesmas';
      const rawLokasiTugas =
        typeof raw.lokasi_tugas === 'string' && raw.lokasi_tugas.trim()
          ? raw.lokasi_tugas.trim().slice(0, 120)
          : '';
      const cleanUnit =
        rawUnit ||
        (cleanJenis === 'pustu_polindes' && rawLokasiTugas
          ? rawLokasiTugas
          : 'UPT Puskesmas Kebonagung');

      if (cleanNip.length < 3 || cleanNip.length > 32) {
        failed.push({ rowNumber: rowNum, nip_nik: cleanNip, error: 'User ID harus 3–32 karakter.' });
        continue;
      }
      if (cleanName.length < 3) {
        failed.push({
          rowNumber: rowNum,
          nip_nik: cleanNip,
          error: 'Nama pegawai minimal 3 karakter.',
        });
        continue;
      }
      if (rawPass !== '' && rawPass.length < 6) {
        failed.push({ rowNumber: rowNum, nip_nik: cleanNip, error: 'Password minimal 6 karakter.' });
        continue;
      }

      let cleanLokasiTugas =
        rawLokasiTugas ||
        (cleanJenis === 'pustu_polindes' ? cleanUnit : 'UPT Puskesmas Kebonagung');
      let cleanLokasiLat: number | null = null;
      let cleanLokasiLng: number | null = null;
      let cleanLokasiRadius: number | null = null;

      if (cleanJenis === 'pustu_polindes') {
        const latRaw = raw.lokasi_lat;
        const lngRaw = raw.lokasi_lng;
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
          continue;
        }
        cleanLokasiLat = parsedLat;
        cleanLokasiLng = parsedLng;
        const radRaw = raw.lokasi_radius_m;
        cleanLokasiRadius =
          radRaw !== null && radRaw !== undefined && radRaw !== '' && Number.isFinite(Number(radRaw))
            ? Math.max(25, Math.min(10000, Math.round(Number(radRaw))))
            : 150;
      } else {
        cleanLokasiTugas = 'UPT Puskesmas Kebonagung';
      }

      const normNipKey = cleanNip.replace(/\s+/g, '').toLowerCase();
      const existing = existingByNip.get(normNipKey);
      if (existing) {
        if (importMode === 'skip_existing') {
          skipped++;
          continue;
        }
        const nextRole = existing.id === currentUser.id ? existing.role : cleanRole;
        const useNipWhere = existing.id < 0;
        statements.push(
          env.DB.prepare(
            useNipWhere
              ? `UPDATE users
                 SET name = ?, jabatan = ?, unit_poli = ?, status_pegawai = ?, role = ?,
                     jenis_karyawan = ?, lokasi_tugas = ?, lokasi_lat = ?, lokasi_lng = ?, lokasi_radius_m = ?
                 WHERE REPLACE(LOWER(nip_nik), ' ', '') = ?`
              : `UPDATE users
                 SET name = ?, jabatan = ?, unit_poli = ?, status_pegawai = ?, role = ?,
                     jenis_karyawan = ?, lokasi_tugas = ?, lokasi_lat = ?, lokasi_lng = ?, lokasi_radius_m = ?
                 WHERE id = ?`
          ).bind(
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
            useNipWhere ? normNipKey : existing.id
          )
        );
        if (rawPass !== '') {
          const pwHash = await hashPassword(rawPass);
          statements.push(
            env.DB.prepare(
              useNipWhere
                ? "UPDATE users SET password_hash = ? WHERE REPLACE(LOWER(nip_nik), ' ', '') = ?"
                : 'UPDATE users SET password_hash = ? WHERE id = ?'
            ).bind(pwHash, useNipWhere ? normNipKey : existing.id)
          );
        }
        updated++;
      } else {
        let pwHash: string;
        if (rawPass === '') {
          if (defaultPasswordHash === null) {
            defaultPasswordHash = await hashPassword('pkmkba1234');
          }
          pwHash = defaultPasswordHash;
        } else {
          pwHash = await hashPassword(rawPass);
        }
        statements.push(
          env.DB.prepare(
            `INSERT INTO users (nip_nik, name, jabatan, unit_poli, status_pegawai, role, jenis_karyawan, lokasi_tugas, lokasi_lat, lokasi_lng, lokasi_radius_m, password_hash, is_active, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
          ).bind(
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
          )
        );
        existingByNip.set(normNipKey, { id: -1, role: cleanRole });
        inserted++;
      }
    }

    for (let i = 0; i < statements.length; i += 50) {
      await env.DB.batch(statements.slice(i, i + 50));
    }

    return json({
      ok: true,
      inserted,
      updated,
      skipped,
      failed,
      message: `Impor selesai: ${inserted} pegawai baru ditambahkan, ${updated} diperbarui, ${skipped} dilewati, ${failed.length} gagal.`,
    });
  }

  if (method === 'POST' && path === '/api/users/set-default-password') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const staffRes = await env.DB.prepare("SELECT id FROM users WHERE role = 'pegawai'").all<{
      id: number;
    }>();
    const staff = staffRes.results;
    const stmts = await Promise.all(
      staff.map(async (row) =>
        env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(
          await hashPassword('pkmkba1234'),
          row.id
        )
      )
    );
    for (let i = 0; i < stmts.length; i += 50) {
      await env.DB.batch(stmts.slice(i, i + 50));
    }
    return json({
      ok: true,
      updated: staff.length,
      message: `Password default pkmkba1234 berhasil diterapkan ke ${staff.length} karyawan.`,
    });
  }

  const userPatchMatch = path.match(/^\/api\/users\/(\d+)$/);
  if (userPatchMatch && method === 'PATCH') {
    const adminErr = requireAdmin(currentUser);
    if (adminErr) return adminErr;
    const id = Number(userPatchMatch[1]);
    const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(id)
      .first<UserRow>();
    if (!target) {
      return json({ error: 'Pegawai tidak ditemukan.' }, 404);
    }

    const body = await readJson(request);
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
    } = body;

    let nextNip = target.nip_nik;
    const incomingId = nip_nik !== undefined ? nip_nik : body.user_id;
    if (incomingId !== undefined) {
      const cleanNip = typeof incomingId === 'string' ? incomingId.trim() : '';
      if (cleanNip.length < 3 || cleanNip.length > 32) {
        return json({ error: 'User ID harus 3–32 karakter.' }, 400);
      }
      if (cleanNip !== target.nip_nik) {
        const dup = await env.DB.prepare(
          'SELECT id FROM users WHERE nip_nik = ? AND id != ?'
        )
          .bind(cleanNip, id)
          .first<{ id: number }>();
        if (dup) {
          return json(
            { error: 'User ID tersebut sudah digunakan pegawai lain.' },
            409
          );
        }
        nextNip = cleanNip;
      }
    }

    let nextName = target.name;
    if (name !== undefined) {
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
      if (cleanName.length < 3) {
        return json({ error: 'Nama lengkap minimal 3 karakter.' }, 400);
      }
      nextName = cleanName;
    }

    let nextJabatan = target.jabatan;
    if (jabatan !== undefined) {
      const cleanJabatan = typeof jabatan === 'string' ? jabatan.trim().slice(0, 120) : '';
      if (!cleanJabatan) {
        return json({ error: 'Jabatan wajib diisi.' }, 400);
      }
      nextJabatan = cleanJabatan;
    }

    let nextUnit = target.unit_poli;
    if (unit_poli !== undefined) {
      const cleanUnit = typeof unit_poli === 'string' ? unit_poli.trim().slice(0, 120) : '';
      if (!cleanUnit) {
        return json({ error: 'Unit / Poli wajib diisi.' }, 400);
      }
      nextUnit = cleanUnit;
    }

    const nextStatusPeg =
      typeof status_pegawai === 'string' && status_pegawai.trim()
        ? status_pegawai.trim().slice(0, 40)
        : target.status_pegawai;

    if (new_password !== undefined && new_password !== '') {
      if (typeof new_password !== 'string' || new_password.length < 6) {
        return json({ error: 'Password baru minimal 6 karakter.' }, 400);
      }
      const nextHash = await hashPassword(new_password);
      await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        .bind(nextHash, id)
        .run();
    }

    const nextRole: UserRole =
      role === 'admin' || role === 'pegawai' ? role : target.role;
    const nextActive =
      typeof is_active === 'boolean' ? (is_active ? 1 : 0) : target.is_active;

    if (id === currentUser.id && (nextRole !== 'admin' || nextActive === 0)) {
      return json(
        {
          error: 'Anda tidak dapat menurunkan peran atau menonaktifkan akun sendiri.',
        },
        400
      );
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
        return json(
          {
            error:
              'Pegawai Pustu / Polindes wajib memiliki koordinat Latitude dan Longitude gedung desa yang valid.',
          },
          400
        );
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

    await env.DB.prepare(
      `UPDATE users
       SET nip_nik = ?, name = ?, jabatan = ?, unit_poli = ?, status_pegawai = ?, role = ?, is_active = ?,
           jenis_karyawan = ?, lokasi_tugas = ?, lokasi_lat = ?, lokasi_lng = ?, lokasi_radius_m = ?
       WHERE id = ?`
    )
      .bind(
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
      )
      .run();

    const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(id)
      .first<UserRow>();
    return json({ user: updated ? toSafeUser(updated) : null });
  }

  return json({ error: 'Endpoint API tidak ditemukan.' }, 404);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        console.error('Worker API error:', err);
        return json({ error: 'Terjadi kesalahan pada layanan server Cloudflare.' }, 500);
      }
    }

    // Serve compiled frontend assets from Wrangler [assets] (run_worker_first = true)
    const assetResponse = await env.ASSETS.fetch(request);
    if (
      assetResponse.status === 404 &&
      request.method === 'GET' &&
      !url.pathname.includes('.')
    ) {
      const indexUrl = new URL('/index.html', url.origin);
      return env.ASSETS.fetch(new Request(indexUrl.toString(), request));
    }
    return assetResponse;
  },
};
