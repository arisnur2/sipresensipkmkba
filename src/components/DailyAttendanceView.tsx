import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Compass,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import {
  apiFetch,
  formatDateId,
  getBrowserGps,
  haversineMeters,
  type GpsPosition,
} from '../api';
import type {
  DailyAttendance,
  PuskesmasSettings,
  SafeUser,
  ServerClock,
} from '../types';

interface DailyAttendanceViewProps {
  user: SafeUser;
  settings: PuskesmasSettings;
  onAttendanceUpdated: () => void;
}

function getGreetingWib(hmStr?: string): string {
  const hour = hmStr ? Number(hmStr.slice(0, 2)) : new Date().getHours();
  if (hour < 11) return 'Selamat Pagi';
  if (hour < 15) return 'Selamat Siang';
  if (hour < 18) return 'Selamat Sore';
  return 'Selamat Malam';
}

export const DailyAttendanceView: React.FC<DailyAttendanceViewProps> = ({
  user,
  settings,
  onAttendanceUpdated,
}) => {
  const [today, setToday] = useState<DailyAttendance | null>(null);
  const [recent, setRecent] = useState<DailyAttendance[]>([]);
  const [serverNow, setServerNow] = useState<ServerClock | null>(null);
  const [liveTime, setLiveTime] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [heroImgErr, setHeroImgErr] = useState(false);

  const [gps, setGps] = useState<GpsPosition | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);

  const [mode, setMode] = useState<'Hadir' | 'Tugas Luar' | 'Izin' | 'Sakit'>('Hadir');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadToday = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        today: DailyAttendance | null;
        recent: DailyAttendance[];
        serverNow: ServerClock;
      }>('/api/attendance/today');
      setToday(data.today);
      setRecent(data.recent);
      setServerNow(data.serverNow);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat data absensi.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshGps = useCallback(async () => {
    setGpsLoading(true);
    setGpsError(null);
    try {
      const pos = await getBrowserGps();
      setGps(pos);
    } catch (err) {
      setGpsError(
        err instanceof Error ? err.message : 'Tidak dapat membaca lokasi GPS.'
      );
    } finally {
      setGpsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadToday();
    refreshGps();
  }, [loadToday, refreshGps]);

  useEffect(() => {
    const updateClock = () => {
      const formatted = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(new Date());
      setLiveTime(formatted.replace(/\./g, ':'));
    };
    updateClock();
    const t = setInterval(updateClock, 1000);
    return () => clearInterval(t);
  }, []);

  const distanceM =
    gps !== null
      ? haversineMeters(gps.lat, gps.lng, settings.lat, settings.lng)
      : null;
  const withinRadius =
    distanceM !== null && distanceM <= settings.radius_meters;

  // Compute directional marker position inside 140x140 SVG radar
  const getRadarMarker = () => {
    if (!gps || distanceM === null) return null;
    const dLat = gps.lat - settings.lat;
    const dLng = gps.lng - settings.lng;
    const angle = Math.atan2(-dLat, dLng); // SVG y points down
    const maxVisualR = 54;
    const norm = Math.min(
      1.15,
      distanceM / Math.max(1, settings.radius_meters)
    );
    const r = Math.max(6, norm * 42);
    return {
      cx: 70 + Math.cos(angle) * Math.min(maxVisualR, r),
      cy: 70 + Math.sin(angle) * Math.min(maxVisualR, r),
    };
  };
  const radarPoint = getRadarMarker();

  const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      let currentGps = gps;
      if ((mode === 'Hadir' || mode === 'Tugas Luar') && !currentGps) {
        currentGps = await getBrowserGps();
        setGps(currentGps);
      }

      const res = await apiFetch<{ record: DailyAttendance }>(
        '/api/attendance/daily/check-in',
        {
          method: 'POST',
          body: JSON.stringify({
            lat: currentGps?.lat ?? null,
            lng: currentGps?.lng ?? null,
            accuracy: currentGps?.accuracy ?? null,
            status_mode: mode,
            note: note.trim(),
          }),
        }
      );
      setToday(res.record);
      setNote('');
      setFeedback({
        type: 'success',
        text: `Absen masuk tercatat pada ${res.record.check_in_time} WIB (${res.record.check_in_status}).`,
      });
      await loadToday();
      onAttendanceUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan absen masuk.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOut = async () => {
    setFeedback(null);
    setSubmitting(true);
    try {
      const currentGps = await getBrowserGps();
      setGps(currentGps);

      const res = await apiFetch<{ record: DailyAttendance }>(
        '/api/attendance/daily/check-out',
        {
          method: 'POST',
          body: JSON.stringify({
            lat: currentGps.lat,
            lng: currentGps.lng,
            note: note.trim(),
          }),
        }
      );
      setToday(res.record);
      setNote('');
      setFeedback({
        type: 'success',
        text: `Absen pulang berhasil dicatat pukul ${res.record.check_out_time} WIB.`,
      });
      await loadToday();
      onAttendanceUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat absen pulang.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const statusTextColor = (status: string) => {
    if (status === 'Tepat Waktu') return 'text-emerald-700';
    if (status === 'Terlambat') return 'text-amber-700';
    if (status === 'Tugas Luar') return 'text-sky-700';
    return 'text-slate-700';
  };

  const greeting = getGreetingWib(serverNow?.hmStr);

  return (
    <div className="space-y-6">
      {/* Facility Greeting & Live Clock Hero Banner */}
      <section className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-900">
        {!heroImgErr ? (
          <img
            src="/src/assets/images/puskesmas_kebonagung_building_1797329422828.jpg"
            alt="UPT Puskesmas Kebonagung Kabupaten Pacitan"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgErr(true)}
            className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-950" />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/95 via-slate-950/80 to-slate-900/55" />

        <div className="relative z-10 p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-emerald-300">
              {greeting} · {settings.puskesmas_name}
            </p>
            <h2 className="text-2xl font-bold text-white tracking-tight">
              {user.name}
            </h2>
            <p className="text-xs text-slate-300">
              {user.jabatan} · {user.unit_poli} ·{' '}
              <span className="font-mono tabular-nums">{user.nip_nik}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 md:text-right">
            <div>
              <p className="text-[11px] font-medium text-slate-300">
                Jam Kerja Efektif
              </p>
              <p className="text-sm font-semibold font-mono tabular-nums text-white mt-0.5">
                {settings.checkin_start} – {settings.checkout_start} WIB
              </p>
              <p className="text-[11px] text-emerald-300 mt-0.5">
                Batas masuk {settings.checkin_deadline} WIB
              </p>
            </div>
            <div className="pl-0 md:pl-6 md:border-l md:border-white/15">
              <p className="text-3xl sm:text-4xl font-bold font-mono tabular-nums text-white tracking-tight">
                {liveTime || serverNow?.timeStr || '--:--:--'}
                <span className="text-xs font-sans font-semibold text-emerald-300 ml-1.5">
                  WIB
                </span>
              </p>
              <p className="text-xs text-slate-300 mt-0.5">
                {serverNow ? formatDateId(serverNow.dateStr) : 'Memuat tanggal...'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Main Split: Attendance Form + Live GPS Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Attendance Action Card */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-6">
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Presensi Harian Pegawai
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Catat kehadiran masuk, pulang, tugas luar lapangan, atau izin harian.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-slate-600">
              Radius {settings.radius_meters} m
            </span>
          </div>

          {loading ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Memuat status presensi hari ini...
            </div>
          ) : today ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <p className="text-xs text-slate-500">Jam Masuk</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {today.check_in_time || '-'}
                  </p>
                  <p
                    className={`text-xs font-semibold ${statusTextColor(
                      today.check_in_status
                    )}`}
                  >
                    {today.check_in_status}
                    {today.check_in_distance_m !== null &&
                      ` · Jarak ${today.check_in_distance_m} m`}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <p className="text-xs text-slate-500">Jam Pulang</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {today.check_out_time || 'Belum tercatat'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {today.check_out_time
                      ? `Jarak ${today.check_out_distance_m ?? '-'} m dari Puskesmas`
                      : `Jadwal pulang mulai ${settings.checkout_start} WIB`}
                  </p>
                </div>
              </div>

              {today.check_in_note && (
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                  Catatan Masuk: {today.check_in_note}
                </p>
              )}

              {!today.check_out_time &&
                today.check_in_status !== 'Izin' &&
                today.check_in_status !== 'Sakit' && (
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div>
                      <label
                        htmlFor="checkout-note"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Catatan Pulang (Opsional, wajib jika di luar radius tugas luar)
                      </label>
                      <input
                        id="checkout-note"
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Contoh: Selesai kegiatan Posyandu / pelayanan sore"
                        className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleCheckOut}
                      className="w-full h-11 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>
                        {submitting
                          ? 'Memverifikasi GPS & Menyimpan...'
                          : 'Catat Absen Pulang (GPS)'}
                      </span>
                    </button>
                  </div>
                )}

              {today.check_out_time && (
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 inline-flex items-center gap-2 w-full">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Presensi harian hari ini telah lengkap (Masuk {today.check_in_time}{' '}
                    · Pulang {today.check_out_time} WIB).
                  </span>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleCheckIn} className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Pilih Jenis Kehadiran Hari Ini
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  {(['Hadir', 'Tugas Luar', 'Izin', 'Sakit'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className={`h-9 px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        mode === m
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {mode !== 'Hadir' && (
                <div>
                  <label
                    htmlFor="daily-note"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    {mode === 'Tugas Luar'
                      ? 'Lokasi / Uraian Tugas Luar (Posyandu, Pusling, Dinas)'
                      : `Keterangan ${mode}`}
                  </label>
                  <input
                    id="daily-note"
                    type="text"
                    required
                    minLength={5}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={
                      mode === 'Tugas Luar'
                        ? 'Contoh: Posyandu Balita Desa Karangrejo'
                        : 'Tuliskan alasan izin atau keterangan surat sakit'
                    }
                    className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Batas Tepat Waktu:{' '}
                  <strong className="font-mono tabular-nums text-slate-800">
                    {settings.checkin_deadline} WIB
                  </strong>
                </span>
                <span className="font-mono tabular-nums">
                  {gps ? `Akurasi ±${gps.accuracy} m` : 'Menunggu GPS'}
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting || (mode === 'Hadir' && gps !== null && !withinRadius)}
                className="w-full h-11 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-55 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                <LogIn className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Memverifikasi & Menyimpan...'
                    : mode === 'Hadir'
                      ? 'Catat Absen Masuk (GPS)'
                      : `Kirim Presensi ${mode}`}
                </span>
              </button>

              {mode === 'Hadir' && gps !== null && !withinRadius && (
                <p className="text-xs text-amber-700 font-medium">
                  Posisi GPS Anda saat ini berjarak {distanceM} m dari titik Puskesmas Kebonagung (batas {settings.radius_meters} m). Muat ulang GPS atau pilih mode "Tugas Luar".
                </p>
              )}
            </form>
          )}

          {feedback && (
            <div
              className={`p-3 rounded-lg border text-xs font-medium ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>

        {/* Right: Directional GPS Geofence Radar */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Radar Lokasi GPS
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Geofence {settings.puskesmas_name}
              </p>
            </div>
            <button
              type="button"
              onClick={refreshGps}
              disabled={gpsLoading}
              className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${gpsLoading ? 'animate-spin' : ''}`}
              />
              <span>{gpsLoading ? 'Mencari...' : 'Perbarui GPS'}</span>
            </button>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 flex items-center justify-between gap-4">
            <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 140 140" className="w-full h-full">
                {/* Grid axes */}
                <line x1="70" y1="8" x2="70" y2="132" stroke="#E2E8F0" strokeWidth="1" />
                <line x1="8" y1="70" x2="132" y2="70" stroke="#E2E8F0" strokeWidth="1" />
                {/* Outer geofence ring */}
                <circle
                  cx="70"
                  cy="70"
                  r="48"
                  fill="#ECFDF5"
                  fillOpacity="0.65"
                  stroke="#10B981"
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                />
                {/* Inner core ring */}
                <circle
                  cx="70"
                  cy="70"
                  r="24"
                  fill="#D1FAE5"
                  fillOpacity="0.8"
                  stroke="#059669"
                  strokeWidth="1"
                />
                {/* Center Puskesmas anchor */}
                <circle cx="70" cy="70" r="5" fill="#065F46" />
                {/* Bearing line + employee coordinate marker */}
                {radarPoint && (
                  <>
                    <line
                      x1="70"
                      y1="70"
                      x2={radarPoint.cx}
                      y2={radarPoint.cy}
                      stroke={withinRadius ? '#059669' : '#D97706'}
                      strokeWidth="1.5"
                      strokeDasharray="2 2"
                    />
                    <circle
                      cx={radarPoint.cx}
                      cy={radarPoint.cy}
                      r="6.5"
                      fill={withinRadius ? '#059669' : '#D97706'}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                  </>
                )}
              </svg>
            </div>

            <div className="flex-1 min-w-0 space-y-1.5">
              <p className="text-xs text-slate-500">Jarak ke Titik Pusat</p>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
                {distanceM !== null ? `${distanceM} m` : '-- m'}
              </p>
              <p
                className={`text-xs font-semibold ${
                  gpsError
                    ? 'text-red-700'
                    : gps === null
                      ? 'text-slate-500'
                      : withinRadius
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                }`}
              >
                {gpsError
                  ? 'Sinyal GPS belum tersedia'
                  : gps === null
                    ? 'Mengambil posisi perangkat...'
                    : withinRadius
                      ? `Dalam Zona Absen (≤ ${settings.radius_meters} m)`
                      : `Di Luar Zona (> ${settings.radius_meters} m)`}
              </p>
            </div>
          </div>

          <div className="space-y-2 text-xs border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                Titik Puskesmas
              </span>
              <span className="font-mono tabular-nums text-slate-800">
                {settings.lat.toFixed(5)}, {settings.lng.toFixed(5)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 inline-flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5" />
                Koordinat Anda
              </span>
              <span className="font-mono tabular-nums text-slate-800">
                {gps
                  ? `${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)} (±${gps.accuracy}m)`
                  : 'Belum terbaca'}
              </span>
            </div>
            {gpsError && (
              <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5 mt-2">
                {gpsError}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Recent 14-day History Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Riwayat Absensi Harian Anda (14 Hari Terakhir)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tercatat otomatis oleh server dengan verifikasi jarak GPS.
            </p>
          </div>
        </div>

        {recent.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada catatan absensi harian untuk akun Anda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Masuk</th>
                  <th className="py-3 px-4">Pulang</th>
                  <th className="py-3 px-4 text-right">Jarak GPS</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {recent.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {formatDateId(row.attendance_date)}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800">
                      {row.check_in_time || '-'}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800">
                      {row.check_out_time || '-'}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 text-right">
                      {row.check_in_distance_m !== null
                        ? `${row.check_in_distance_m} m`
                        : '-'}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-xs font-semibold ${statusTextColor(
                        row.check_in_status
                      )}`}
                    >
                      {row.check_in_status}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 max-w-xs truncate">
                      {row.check_in_note || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
