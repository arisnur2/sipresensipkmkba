import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BellRing,
  CalendarCheck,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  apiFetch,
  formatDateId,
  getBrowserGps,
  haversineMeters,
  setAuthToken,
  type GpsPosition,
} from '../api';
import {
  CATEGORY_META,
  type ActivityCategory,
  type SafeUser,
  type ShiftType,
} from '../types';

interface LoginViewProps {
  needsSetup: boolean;
  bootError?: string | null;
  puskesmasName: string;
  puskesmasAddress: string;
  onAuthenticated: (user: SafeUser) => void;
}

interface PublicScheduleOption {
  id: number;
  category: ActivityCategory;
  title: string;
  event_date: string;
  start_time: string;
  end_time: string;
  location_name: string;
  require_gps: number;
  radius_meters: number;
}

interface PublicReminder {
  id: string;
  title: string;
  time: string;
  message: string;
}

interface PublicOptionsResponse {
  settings: {
    puskesmas_name: string;
    puskesmas_address: string;
    lat: number;
    lng: number;
    radius_meters: number;
    checkin_start: string;
    checkin_deadline: string;
    checkout_start: string;
    shift_pagi_start?: string;
    shift_pagi_deadline?: string;
    shift_pagi_end?: string;
    shift_sore_start?: string;
    shift_sore_deadline?: string;
    shift_sore_end?: string;
    shift_malam_start?: string;
    shift_malam_deadline?: string;
    shift_malam_end?: string;
  };
  serverNow: {
    dateStr: string;
    timeStr: string;
    hmStr: string;
  };
  activeSchedules: PublicScheduleOption[];
  publicReminders: PublicReminder[];
}

interface QuickReceipt {
  employee_name: string;
  unit_poli: string;
  jabatan: string;
  location_name?: string;
  shift_label?: string;
  action_label: string;
  status: string;
  timestamp_wib: string;
  distance_m: number | null;
}

type QuickOption = 'daily_in' | 'daily_out' | 'tugas_luar' | 'izin_sakit' | 'activity';

const SHOWCASE_SLIDES = [
  {
    image: '/src/assets/images/puskesmas_kebonagung_building_1797329422828.jpg',
    caption: 'Pelayanan Kesehatan Primer',
    title: 'UPT Puskesmas Kebonagung',
    desc: 'Absensi langsung dari beranda depan cukup dengan memilih jenis absen, NIP/NIK, dan password tanpa perlu login dashboard.',
  },
  {
    image: '/src/assets/images/kegiatan_apel_upacara_1797430743977.jpg',
    caption: 'Kedisiplinan & Kebersamaan',
    title: 'Apel, Rapat & Peringatan Hari Besar',
    desc: 'Catat kehadiran apel pagi, rapat lintas program, kerja bhakti, senam pagi, dan upacara hari besar nasional dengan pengingat otomatis.',
  },
  {
    image: '/src/assets/images/kegiatan_wisata_pacitan_1797430745257.jpg',
    caption: 'Kecamatan Kebonagung · Pacitan',
    title: 'Pelaporan Cepat & Ekspor Excel',
    desc: 'Statistik kedisiplinan harian dan rekapitulasi bulanan siap unduh langsung ke format Microsoft Excel (.xlsx).',
  },
];

export const LoginView: React.FC<LoginViewProps> = ({
  needsSetup,
  bootError = null,
  puskesmasName,
  puskesmasAddress,
  onAuthenticated,
}) => {
  // Front mode: 'quick' (absen langsung tanpa login) vs 'portal' (masuk ke dashboard Admin/Riwayat)
  const [frontMode, setFrontMode] = useState<'quick' | 'portal'>('quick');

  // Shared credentials state
  const [nipNik, setNipNik] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [jabatan, setJabatan] = useState('Kepala Sub Bagian Tata Usaha');
  const [seedDemo, setSeedDemo] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  // Quick attendance state
  const [pubData, setPubData] = useState<PublicOptionsResponse | null>(null);
  const [quickOption, setQuickOption] = useState<QuickOption>('daily_in');
  const [shiftType, setShiftType] = useState<ShiftType>('reguler');
  const [izinType, setIzinType] = useState<'Izin' | 'Sakit'>('Izin');
  const [selectedScheduleId, setSelectedScheduleId] = useState<number | ''>('');
  const [activityStatus, setActivityStatus] = useState<'Hadir' | 'Tugas Luar' | 'Izin'>('Hadir');
  const [note, setNote] = useState('');
  const [gps, setGps] = useState<GpsPosition | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [liveTime, setLiveTime] = useState('');
  const [receipt, setReceipt] = useState<QuickReceipt | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [failedSlides, setFailedSlides] = useState<Record<number, boolean>>({});

  useEffect(() => {
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
    }, 6500);
    return () => clearInterval(timer);
  }, []);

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

  const loadPublicOptions = useCallback(async () => {
    try {
      const res = await apiFetch<PublicOptionsResponse>('/api/public/attendance-options');
      setPubData(res);
      if (res.activeSchedules.length > 0 && selectedScheduleId === '') {
        setSelectedScheduleId(res.activeSchedules[0].id);
      }
    } catch {
      // ignore initial fetch error
    }
  }, [selectedScheduleId]);

  const refreshGps = useCallback(async () => {
    setGpsLoading(true);
    setGpsError(null);
    try {
      const pos = await getBrowserGps();
      setGps(pos);
    } catch (err) {
      setGpsError(err instanceof Error ? err.message : 'Gagal membaca GPS.');
    } finally {
      setGpsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!needsSetup) {
      loadPublicOptions();
      refreshGps();
      const poll = setInterval(loadPublicOptions, 60000);
      return () => clearInterval(poll);
    }
  }, [needsSetup, loadPublicOptions, refreshGps]);

  const distanceM =
    gps && pubData
      ? haversineMeters(
          gps.lat,
          gps.lng,
          pubData.settings.lat,
          pubData.settings.lng
        )
      : null;
  const withinRadius =
    distanceM !== null &&
    pubData !== null &&
    distanceM <= pubData.settings.radius_meters;

  const handleQuickAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setReceipt(null);
    setLoading(true);

    try {
      let currentGps = gps;
      const needsGps =
        quickOption === 'daily_in' ||
        quickOption === 'daily_out' ||
        quickOption === 'tugas_luar' ||
        (quickOption === 'activity' && activityStatus === 'Hadir');

      if (needsGps && !currentGps) {
        currentGps = await getBrowserGps();
        setGps(currentGps);
      }

      let action_type: 'daily_in' | 'daily_out' | 'activity' = 'daily_in';
      let status_mode = 'Hadir';

      if (quickOption === 'daily_in') {
        action_type = 'daily_in';
        status_mode = 'Hadir';
      } else if (quickOption === 'daily_out') {
        action_type = 'daily_out';
      } else if (quickOption === 'tugas_luar') {
        action_type = 'daily_in';
        status_mode = 'Tugas Luar';
      } else if (quickOption === 'izin_sakit') {
        action_type = 'daily_in';
        status_mode = izinType;
      } else if (quickOption === 'activity') {
        action_type = 'activity';
        status_mode = activityStatus;
      }

      const res = await apiFetch<QuickReceipt & { ok: boolean }>(
        '/api/public/quick-attendance',
        {
          method: 'POST',
          body: JSON.stringify({
            nip_nik: nipNik.trim(),
            password,
            action_type,
            schedule_id: quickOption === 'activity' ? selectedScheduleId : undefined,
            status_mode,
            shift_type: shiftType,
            lat: currentGps?.lat ?? null,
            lng: currentGps?.lng ?? null,
            accuracy: currentGps?.accuracy ?? null,
            note: note.trim(),
          }),
        }
      );

      setReceipt(res);
      setNipNik('');
      setPassword('');
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencatat presensi.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: SafeUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ nip_nik: nipNik.trim(), password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: SafeUser }>(
        '/api/auth/setup-admin',
        {
          method: 'POST',
          body: JSON.stringify({
            nip_nik: nipNik.trim(),
            name: fullName.trim(),
            jabatan: jabatan.trim(),
            password,
            seed_demo: seedDemo,
          }),
        }
      );
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat akun admin.');
    } finally {
      setLoading(false);
    }
  };

  const activeSlide = SHOWCASE_SLIDES[slideIdx];
  const needsNote =
    quickOption === 'tugas_luar' ||
    quickOption === 'izin_sakit' ||
    (quickOption === 'activity' && activityStatus !== 'Hadir');

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col justify-center p-4 sm:p-6 lg:p-10">
      <div className="mx-auto w-full max-w-6xl bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-sm">
        {/* Left Architectural & Pacitan Visual Showcase Column */}
        <div className="lg:col-span-5 relative min-h-[290px] lg:min-h-[680px] bg-slate-900 flex flex-col justify-between overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={slideIdx}
              initial={{ opacity: 0.2, scale: 1.03 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0.2 }}
              transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className="absolute inset-0"
            >
              {!failedSlides[slideIdx] ? (
                <img
                  src={activeSlide.image}
                  alt={activeSlide.title}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedSlides((prev) => ({ ...prev, [slideIdx]: true }))
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-emerald-900 via-slate-900 to-slate-950" />
              )}
            </motion.div>
          </AnimatePresence>

          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/55 to-slate-950/35" />

          {/* Top Brand Emblem Header */}
          <div className="relative z-10 p-6 sm:p-7 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img
                src="/src/assets/images/puskesmas_kebonagung_emblem_1797329422238.jpg"
                alt="Logo UPT Puskesmas Kebonagung"
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-xl object-cover bg-white p-0.5 shrink-0 shadow-xs"
              />
              <div>
                <p className="text-sm font-bold text-white tracking-tight">
                  {puskesmasName}
                </p>
                <p className="text-xs text-slate-200">
                  Dinas Kesehatan Kabupaten Pacitan · Jawa Timur
                </p>
              </div>
            </div>
          </div>

          {/* Bottom Editorial Content + Live Clock & Reminders */}
          <div className="relative z-10 p-6 sm:p-7 space-y-5">
            {!needsSetup && pubData && (
              <div className="rounded-xl bg-slate-950/65 backdrop-blur-xs border border-white/15 p-4 space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-emerald-300">
                    Waktu Server WIB
                  </span>
                  <span className="text-xl font-bold font-mono tabular-nums text-white">
                    {liveTime || pubData.serverNow.timeStr}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>{formatDateId(pubData.serverNow.dateStr)}</span>
                  <span className="font-mono tabular-nums">
                    Masuk ≤ {pubData.settings.checkin_deadline} · Pulang ≥{' '}
                    {pubData.settings.checkout_start}
                  </span>
                </div>
                {pubData.publicReminders.length > 0 && (
                  <div className="pt-2 border-t border-white/10 text-xs text-amber-200 flex items-start gap-2">
                    <BellRing className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-300" />
                    <span>
                      <strong>{pubData.publicReminders[0].title}:</strong>{' '}
                      {pubData.publicReminders[0].message}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-semibold text-emerald-300 tracking-wide">
                {activeSlide.caption}
              </p>
              <h1 className="text-2xl font-bold text-white leading-tight text-balance">
                {activeSlide.title}
              </h1>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                {activeSlide.desc}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {SHOWCASE_SLIDES.map((s, idx) => (
                <button
                  key={s.title}
                  type="button"
                  onClick={() => setSlideIdx(idx)}
                  aria-label={`Tampilkan slide ${idx + 1}: ${s.title}`}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    idx === slideIdx
                      ? 'w-8 bg-emerald-400'
                      : 'w-3 bg-white/35 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>

            <div className="pt-3 border-t border-white/15 grid grid-cols-3 gap-2 text-xs text-slate-200">
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">GPS Geofence</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CalendarCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">Apel &amp; Rapat</span>
              </div>
              <div className="flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">Ekspor Excel</span>
              </div>
            </div>

            <p className="text-[11px] text-slate-400 truncate">
              {puskesmasAddress}
            </p>
          </div>
        </div>

        {/* Right Interactive Front Dashboard Column */}
        <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-center bg-white">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-lg w-full mx-auto space-y-5"
          >
            {bootError && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <p className="font-semibold">Koneksi server/database belum siap:</p>
                <p className="mt-0.5">{bootError}</p>
              </div>
            )}
            {needsSetup ? (
              <>
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Aktivasi Perdana Sistem</span>
                  </div>
                  <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                    Buat Akun Admin Kepegawaian
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Daftarkan NIP atau NIK Admin pertama untuk mengelola data pegawai, jadwal kegiatan, titik GPS Puskesmas, dan rekapitulasi laporan bulanan.
                  </p>
                </div>

                <form onSubmit={handleSetupAdmin} className="space-y-4">
                  <div>
                    <label
                      htmlFor="setup-nip"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      NIP / NIK Admin
                    </label>
                    <input
                      id="setup-nip"
                      type="text"
                      required
                      value={nipNik}
                      onChange={(e) => setNipNik(e.target.value)}
                      placeholder="Contoh: 198501012010011001"
                      className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="setup-name"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Nama Lengkap
                      </label>
                      <input
                        id="setup-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Nama & gelar"
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="setup-jabatan"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Jabatan
                      </label>
                      <input
                        id="setup-jabatan"
                        type="text"
                        required
                        value={jabatan}
                        onChange={(e) => setJabatan(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="setup-pass"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Password
                      </label>
                      <input
                        id="setup-pass"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimal 6 karakter"
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="setup-pass2"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Ulangi Password
                      </label>
                      <input
                        id="setup-pass2"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Ulangi password"
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={seedDemo}
                      onChange={(e) => setSeedDemo(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span className="text-xs text-slate-600 leading-relaxed">
                      Muat contoh data pegawai, jadwal kegiatan (Apel, Rapat, PHBN, Kerja Bhakti, Senam, Wisata), serta riwayat absensi bulan berjalan.
                    </span>
                  </label>

                  {error && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {loading ? 'Menyimpan Akun Admin...' : 'Aktifkan Admin & Masuk'}
                  </button>
                </form>
              </>
            ) : (
              <>
                {/* Front Mode Switcher: Quick Attendance (No Login) vs Full Portal Login */}
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setFrontMode('quick');
                      setError(null);
                    }}
                    className={`h-10 px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      frontMode === 'quick'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Absen Langsung Pegawai
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFrontMode('portal');
                      setError(null);
                    }}
                    className={`h-10 px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      frontMode === 'portal'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Masuk Portal Admin / Riwayat
                  </button>
                </div>

                {frontMode === 'quick' ? (
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                          Absensi Cepat di Beranda
                        </h2>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Pilih jenis absen lalu isi NIP/NIK &amp; Password tanpa perlu login.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={refreshGps}
                        disabled={gpsLoading}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${gpsLoading ? 'animate-spin' : ''}`}
                        />
                        <span>GPS</span>
                      </button>
                    </div>

                    {/* Live GPS Status Strip */}
                    <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs">
                      <span className="inline-flex items-center gap-1.5 text-slate-600 min-w-0 truncate">
                        <Compass className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        {gpsError
                          ? gpsError
                          : gps
                            ? `Jarak ${distanceM ?? '--'} m dari Puskesmas (±${gps.accuracy}m)`
                            : 'Mendeteksi lokasi GPS...'}
                      </span>
                      {gps && pubData && (
                        <span
                          className={`font-semibold shrink-0 ${
                            withinRadius ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {withinRadius
                            ? 'Dalam Radius'
                            : `Luar Radius (>${pubData.settings.radius_meters}m)`}
                        </span>
                      )}
                    </div>

                    {/* Attendance Type Selector */}
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-700">
                        1. Pilih Jenis Absensi
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'daily_in', label: 'Masuk Harian (GPS)' },
                            { id: 'daily_out', label: 'Pulang Harian (GPS)' },
                            { id: 'tugas_luar', label: 'Tugas Luar' },
                            { id: 'izin_sakit', label: 'Izin / Sakit' },
                            { id: 'activity', label: 'Apel, Rapat & Kegiatan' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setQuickOption(opt.id);
                              setError(null);
                              setReceipt(null);
                            }}
                            className={`h-9 px-2.5 rounded-lg border text-xs font-semibold transition-all text-left truncate cursor-pointer ${
                              quickOption === opt.id
                                ? 'bg-emerald-700 border-emerald-700 text-white shadow-xs'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            } ${opt.id === 'activity' ? 'col-span-2 sm:col-span-2' : ''}`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <form onSubmit={handleQuickAttendance} className="space-y-3.5">
                      {(quickOption === 'daily_in' ||
                        quickOption === 'tugas_luar' ||
                        quickOption === 'izin_sakit') && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-700">
                              Shift Tugas (Rawat Inap pilih Pagi / Sore / Malam)
                            </span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-slate-100 rounded-lg">
                            {(
                              [
                                { id: 'reguler', label: 'Reguler (Induk/Pustu)' },
                                { id: 'pagi', label: 'Shift Pagi' },
                                { id: 'sore', label: 'Shift Sore' },
                                { id: 'malam', label: 'Shift Malam' },
                              ] as const
                            ).map((sh) => (
                              <button
                                key={sh.id}
                                type="button"
                                onClick={() => setShiftType(sh.id)}
                                className={`h-8 px-2 rounded-md text-[11px] font-semibold whitespace-nowrap truncate cursor-pointer ${
                                  shiftType === sh.id
                                    ? 'bg-white text-emerald-800 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {sh.label}
                              </button>
                            ))}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Karyawan Pustu/Polindes otomatis diverifikasi ke koordinat gedung desa masing-masing.
                          </p>
                        </div>
                      )}

                      {quickOption === 'izin_sakit' && (
                        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                          {(['Izin', 'Sakit'] as const).map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setIzinType(t)}
                              className={`h-8 rounded-md text-xs font-semibold cursor-pointer ${
                                izinType === t
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600'
                              }`}
                            >
                              {t}
                            </button>
                          ))}
                        </div>
                      )}

                      {quickOption === 'activity' && (
                        <div className="space-y-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                          <div>
                            <label
                              htmlFor="quick-sched"
                              className="block text-xs font-semibold text-slate-700 mb-1"
                            >
                              Pilih Agenda (Apel / Rapat / PHBN / Kerja Bhakti / Senam / Wisata)
                            </label>
                            {pubData && pubData.activeSchedules.length > 0 ? (
                              <select
                                id="quick-sched"
                                value={selectedScheduleId}
                                onChange={(e) =>
                                  setSelectedScheduleId(Number(e.target.value))
                                }
                                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                              >
                                {pubData.activeSchedules.map((sc) => (
                                  <option key={sc.id} value={sc.id}>
                                    [{CATEGORY_META[sc.category]?.shortLabel}] {sc.title} (
                                    {formatDateId(sc.event_date)} · {sc.start_time})
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <p className="text-xs text-slate-500">
                                Belum ada jadwal kegiatan terbuka saat ini.
                              </p>
                            )}
                          </div>

                          <div className="grid grid-cols-3 gap-1.5 p-1 bg-white border border-slate-200 rounded-lg">
                            {(['Hadir', 'Tugas Luar', 'Izin'] as const).map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setActivityStatus(st)}
                                className={`h-8 rounded-md text-xs font-semibold cursor-pointer ${
                                  activityStatus === st
                                    ? 'bg-emerald-700 text-white'
                                    : 'text-slate-600'
                                }`}
                              >
                                {st}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {needsNote && (
                        <div>
                          <label
                            htmlFor="quick-note"
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            {quickOption === 'tugas_luar' || activityStatus === 'Tugas Luar'
                              ? 'Lokasi / Keterangan Tugas Luar'
                              : 'Alasan Izin / Keterangan Sakit'}
                          </label>
                          <input
                            id="quick-note"
                            type="text"
                            required
                            minLength={4}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Contoh: Posyandu Balita Desa Karangrejo"
                            className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label
                            htmlFor="quick-nip"
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            2. NIP / NIK Pegawai
                          </label>
                          <input
                            id="quick-nip"
                            type="text"
                            required
                            value={nipNik}
                            onChange={(e) => setNipNik(e.target.value)}
                            placeholder="Masukkan NIP / NIK"
                            className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="quick-pass"
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            3. Password
                          </label>
                          <div className="relative">
                            <input
                              id="quick-pass"
                              type={showPassword ? 'text' : 'password'}
                              required
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="Password akun"
                              className="w-full h-11 pl-3.5 pr-10 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((v) => !v)}
                              aria-label={
                                showPassword ? 'Sembunyikan password' : 'Tampilkan password'
                              }
                              className="absolute right-1 top-1 h-9 w-9 flex items-center justify-center rounded-md text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              {showPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>

                      {error && (
                        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                          {error}
                        </div>
                      )}

                      {receipt && (
                        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                          <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>Presensi Berhasil Dicatat</span>
                          </div>
                          <p className="text-xs text-emerald-950 font-semibold">
                            {receipt.employee_name} · {receipt.unit_poli}
                            {receipt.location_name ? ` (${receipt.location_name})` : ''}
                          </p>
                          <p className="text-xs text-emerald-800 font-mono tabular-nums">
                            {receipt.action_label} · {receipt.status} · {receipt.timestamp_wib}
                            {receipt.distance_m !== null && ` · Jarak ${receipt.distance_m} m`}
                          </p>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={
                          loading ||
                          (quickOption === 'activity' && !selectedScheduleId)
                        }
                        className="w-full h-11 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                      >
                        <UserCheck className="w-4 h-4" />
                        <span>
                          {loading ? 'Memverifikasi & Mencatat...' : 'Kirim Absensi Sekarang'}
                        </span>
                      </button>
                    </form>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700">
                        <ShieldCheck className="w-4 h-4" />
                        <span>Portal Admin &amp; Rekapitulasi Pegawai</span>
                      </div>
                      <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                        Masuk ke Dashboard Lengkap
                      </h2>
                      <p className="text-xs text-slate-600">
                        Untuk melihat riwayat bulanan, grafik statistik, ekspor Excel, atau mengelola pegawai &amp; jadwal (Admin).
                      </p>
                    </div>

                    <form onSubmit={handleLogin} className="space-y-4">
                      <div>
                        <label
                          htmlFor="login-nip"
                          className="block text-xs font-semibold text-slate-700 mb-1.5"
                        >
                          NIP / NIK
                        </label>
                        <input
                          id="login-nip"
                          type="text"
                          required
                          autoComplete="username"
                          value={nipNik}
                          onChange={(e) => setNipNik(e.target.value)}
                          placeholder="Masukkan NIP atau NIK Anda"
                          className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="login-pass"
                          className="block text-xs font-semibold text-slate-700 mb-1.5"
                        >
                          Password
                        </label>
                        <div className="relative">
                          <input
                            id="login-pass"
                            type={showPassword ? 'text' : 'password'}
                            required
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Masukkan password"
                            className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={
                              showPassword ? 'Sembunyikan password' : 'Tampilkan password'
                            }
                            className="absolute right-1 top-1 h-9 w-9 flex items-center justify-center rounded-md text-slate-500 hover:text-slate-800 cursor-pointer"
                          >
                            {showPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      {error && (
                        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                          {error}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-11 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Lock className="w-4 h-4" />
                        <span>{loading ? 'Memverifikasi...' : 'Masuk Dashboard'}</span>
                      </button>
                    </form>
                  </div>
                )}
              </>
            )}
          </motion.div>
        </div>
      </div>
    </div>
  );
};
