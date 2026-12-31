import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  BellRing,
  Briefcase,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  QrCode,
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
    gps_verification_enabled?: boolean;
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

const APP_QR_URL = 'https://sipresensipkmkba.pasa.workers.dev/';

const SHOWCASE_SLIDES = [
  {
    image: '/src/assets/images/puskesmas_kebonagung_building_1797329422828.jpg',
    caption: 'Pelayanan Kesehatan Primer · Pacitan',
    title: 'Presensi Cepat Pegawai Puskesmas Kebonagung',
    desc: 'Catat absen masuk, pulang, tugas lapangan, atau agenda kegiatan resmi langsung dari beranda dengan verifikasi titik GPS instansi maupun Pustu desa.',
  },
  {
    image: '/src/assets/images/kegiatan_apel_upacara_1797430743977.jpg',
    caption: 'Kedisiplinan & Apel Pagi',
    title: 'Apel Pagi, Rapat Lintas Program & PHBN',
    desc: 'Daftar hadir terintegrasi untuk apel pagi, rapat koordinasi, peringatan hari besar nasional, hingga pengingat jadwal otomatis.',
  },
  {
    image: '/src/assets/images/kegiatan_senam_pagi_1797430744257.jpg',
    caption: 'Kebugaran & Kebersamaan',
    title: 'Senam Pagi, Kerja Bhakti & Kegiatan Rutin',
    desc: 'Rekam kehadiran seluruh pegawai Induk, bidan Pustu/Polindes, dan perawat Rawat Inap 3 shift dalam satu laporan bulanan siap ekspor Excel.',
  },
  {
    image: '/src/assets/images/kegiatan_wisata_pacitan_1797430745257.jpg',
    caption: 'Kecamatan Kebonagung · Jawa Timur',
    title: 'Rekapitulasi Akurat & Transparan',
    desc: 'Perhitungan jam kerja, status ketepatan waktu, dan log GPS tersinkronisasi real-time dengan jam server Waktu Indonesia Barat.',
  },
];

const QUICK_OPTIONS: Array<{
  id: QuickOption;
  label: string;
  hint: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'daily_in',
    label: 'Masuk Harian',
    hint: 'Absen datang GPS',
    icon: LogIn,
  },
  {
    id: 'daily_out',
    label: 'Pulang Harian',
    hint: 'Rekam jam pulang',
    icon: LogOut,
  },
  {
    id: 'tugas_luar',
    label: 'Tugas Luar',
    hint: 'Dinas di lapangan',
    icon: Briefcase,
  },
  {
    id: 'izin_sakit',
    label: 'Izin / Sakit',
    hint: 'Keterangan resmi',
    icon: FileText,
  },
  {
    id: 'activity',
    label: 'Apel, Rapat & Kegiatan',
    hint: 'PHBN, Senam, Kerja Bhakti & Wisata',
    icon: CalendarCheck,
  },
];

export const LoginView: React.FC<LoginViewProps> = ({
  needsSetup,
  bootError = null,
  puskesmasName,
  puskesmasAddress,
  onAuthenticated,
}) => {
  const [frontMode, setFrontMode] = useState<'quick' | 'portal'>('quick');

  const [nipNik, setNipNik] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [jabatan, setJabatan] = useState('Kepala Sub Bagian Tata Usaha');
  const [seedDemo, setSeedDemo] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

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
  const [emblemFailed, setEmblemFailed] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrCopied, setQrCopied] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(APP_QR_URL, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCopyQrUrl = async () => {
    try {
      await navigator.clipboard.writeText(APP_QR_URL);
      setQrCopied(true);
      setTimeout(() => setQrCopied(false), 2000);
    } catch {
      // clipboard unavailable in restricted iframe
    }
  };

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

  const gpsEnabled = pubData?.settings.gps_verification_enabled === true;

  useEffect(() => {
    if (!needsSetup) {
      loadPublicOptions();
      const poll = setInterval(loadPublicOptions, 60000);
      return () => clearInterval(poll);
    }
  }, [needsSetup, loadPublicOptions]);

  useEffect(() => {
    if (!needsSetup && gpsEnabled) {
      refreshGps();
    }
  }, [needsSetup, gpsEnabled, refreshGps]);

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

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleSelectScheduleFromShowcase = (scheduleId: number) => {
    setFrontMode('quick');
    setQuickOption('activity');
    setSelectedScheduleId(scheduleId);
    setError(null);
    setReceipt(null);
    scrollToSection('absen-cepat');
  };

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

      if (gpsEnabled && needsGps && !currentGps) {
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

  const todayFormatted = pubData?.serverNow?.dateStr
    ? formatDateId(pubData.serverNow.dateStr)
    : formatDateId(new Date().toISOString().slice(0, 10));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean Three-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-7xl mx-auto h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          <a
            href="#absen-cepat"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('absen-cepat');
            }}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0"
          >
            SIPRESENSI Kebonagung
          </a>

          {!needsSetup && (
            <nav
              aria-label="Navigasi Beranda"
              className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
            >
              <button
                type="button"
                onClick={() => {
                  setFrontMode('quick');
                  scrollToSection('absen-cepat');
                }}
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Absen Langsung
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('jadwal-shift')}
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Jam &amp; Shift
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('kode-qr')}
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Kode QR
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('agenda-terbuka')}
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Agenda Kegiatan
              </button>
              <button
                type="button"
                onClick={() => {
                  setFrontMode('portal');
                  setError(null);
                  scrollToSection('absen-cepat');
                }}
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Portal Admin
              </button>
            </nav>
          )}

          <div className="flex items-center gap-3 shrink-0">
            {!needsSetup && (
              <button
                type="button"
                onClick={() => {
                  setFrontMode((prev) => (prev === 'quick' ? 'portal' : 'quick'));
                  setError(null);
                  scrollToSection('absen-cepat');
                }}
                className="h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {frontMode === 'quick' ? 'Masuk Portal' : 'Absen Pegawai'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Hero & Interactive Attendance Workspace */}
      <main id="absen-cepat" className="flex-1">
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-8 lg:pt-8 lg:pb-10">
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-xs">
            {/* Left Visual & Live Clock Showcase Column */}
            <div className="lg:col-span-6 relative min-h-[340px] lg:min-h-[680px] bg-slate-900 flex flex-col justify-between overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.div
                  key={slideIdx}
                  initial={{ opacity: 0.35, scale: 1.02 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0.35 }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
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
                    <div className="w-full h-full bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-950" />
                  )}
                </motion.div>
              </AnimatePresence>

              <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/65 to-slate-950/35" />

              {/* Institutional Header + Live WIB Clock */}
              <div className="relative z-10 p-6 sm:p-8 flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  {!emblemFailed ? (
                    <img
                      src="/src/assets/images/puskesmas_kebonagung_emblem_1797329422238.jpg"
                      alt="Logo UPT Puskesmas Kebonagung"
                      referrerPolicy="no-referrer"
                      onError={() => setEmblemFailed(true)}
                      className="w-12 h-12 rounded-xl object-cover bg-white p-0.5 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-emerald-700 text-white font-bold flex items-center justify-center shrink-0">
                      PK
                    </div>
                  )}
                  <div>
                    <p className="text-sm sm:text-base font-bold text-white tracking-tight">
                      {puskesmasName}
                    </p>
                    <p className="text-xs text-slate-200">
                      Dinas Kesehatan Kabupaten Pacitan · Jawa Timur
                    </p>
                  </div>
                </div>

                <div className="bg-slate-950/70 backdrop-blur-xs border border-white/15 rounded-xl px-4 py-2.5 text-right">
                  <p className="text-[11px] font-medium text-emerald-300">
                    Waktu Server WIB
                  </p>
                  <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white leading-tight mt-0.5">
                    {liveTime || pubData?.serverNow?.timeStr || '--:--:--'}
                  </p>
                </div>
              </div>

              {/* Bottom Editorial Showcase + Real Schedule Info */}
              <div className="relative z-10 p-6 sm:p-8 space-y-5">
                {!needsSetup && pubData && (
                  <div className="rounded-xl bg-slate-950/70 backdrop-blur-xs border border-white/15 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
                      <span className="font-medium">{todayFormatted}</span>
                      <span className="font-mono tabular-nums text-emerald-300">
                        Reguler: Masuk ≤ {pubData.settings.checkin_deadline} · Pulang ≥{' '}
                        {pubData.settings.checkout_start}
                      </span>
                    </div>

                    {pubData.publicReminders.length > 0 && (
                      <div className="pt-2.5 border-t border-white/10 text-xs text-amber-100 flex items-start gap-2.5">
                        <BellRing className="w-4 h-4 mt-0.5 shrink-0 text-amber-300" />
                        <span>
                          <strong className="text-amber-200">
                            {pubData.publicReminders[0].title}:
                          </strong>{' '}
                          {pubData.publicReminders[0].message}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-emerald-300 tracking-wide">
                    {activeSlide.caption}
                  </p>
                  <h1 className="text-2xl sm:text-3xl font-bold text-white leading-tight text-balance font-display">
                    {activeSlide.title}
                  </h1>
                  <p className="text-sm text-slate-200 leading-relaxed max-w-xl">
                    {activeSlide.desc}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-4 pt-1">
                  <div className="flex items-center gap-2">
                    {SHOWCASE_SLIDES.map((s, idx) => (
                      <button
                        key={s.title}
                        type="button"
                        onClick={() => setSlideIdx(idx)}
                        aria-label={`Tampilkan slide ${idx + 1}: ${s.title}`}
                        className={`h-2 rounded-full transition-all cursor-pointer ${
                          idx === slideIdx
                            ? 'w-9 bg-emerald-400'
                            : 'w-2.5 bg-white/35 hover:bg-white/60'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setSlideIdx(
                          (prev) => (prev - 1 + SHOWCASE_SLIDES.length) % SHOWCASE_SLIDES.length
                        )
                      }
                      aria-label="Slide sebelumnya"
                      className="w-9 h-9 rounded-lg border border-white/20 bg-slate-950/50 hover:bg-slate-900 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSlideIdx((prev) => (prev + 1) % SHOWCASE_SLIDES.length)
                      }
                      aria-label="Slide berikutnya"
                      className="w-9 h-9 rounded-lg border border-white/20 bg-slate-950/50 hover:bg-slate-900 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-300 border-t border-white/15 pt-3 truncate">
                  {puskesmasAddress}
                </p>
              </div>
            </div>

            {/* Right Interactive Attendance & Portal Column */}
            <div className="lg:col-span-6 p-6 sm:p-8 lg:p-10 flex flex-col justify-center bg-white">
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="w-full max-w-xl mx-auto space-y-5"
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
                      <h2 className="text-2xl font-bold text-slate-900 tracking-tight font-display">
                        Buat Akun Admin Kepegawaian
                      </h2>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Daftarkan User ID Admin pertama untuk mengelola data pegawai, jadwal kegiatan, titik GPS Puskesmas, dan rekapitulasi laporan bulanan.
                      </p>
                    </div>

                    <form onSubmit={handleSetupAdmin} className="space-y-4">
                      <div>
                        <label
                          htmlFor="setup-nip"
                          className="block text-xs font-semibold text-slate-700 mb-1.5"
                        >
                          User ID Admin
                        </label>
                        <input
                          id="setup-nip"
                          type="text"
                          required
                          minLength={3}
                          maxLength={32}
                          value={nipNik}
                          onChange={(e) => setNipNik(e.target.value)}
                          placeholder="Contoh: admin01 atau NIP/NIK"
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
                        className="w-full h-12 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
                      >
                        {loading ? 'Menyimpan Akun Admin...' : 'Aktifkan Admin & Masuk'}
                      </button>
                    </form>
                  </>
                ) : (
                  <>
                    {/* Segmented Switcher: Quick Attendance vs Portal Login */}
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                      <button
                        type="button"
                        onClick={() => {
                          setFrontMode('quick');
                          setError(null);
                        }}
                        className={`h-10 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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
                        className={`h-10 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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
                            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight font-display">
                              Absensi Cepat di Beranda
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                              Pilih jenis absensi lalu masukkan User ID dan Password pegawai.
                            </p>
                          </div>
                          {gpsEnabled && (
                            <button
                              type="button"
                              onClick={refreshGps}
                              disabled={gpsLoading}
                              className="h-10 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${gpsLoading ? 'animate-spin' : ''}`}
                              />
                              <span>Perbarui GPS</span>
                            </button>
                          )}
                        </div>

                        {/* Live GPS Telemetry Bar */}
                        <div className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-2 text-slate-700 min-w-0">
                            <Compass className="w-4 h-4 text-emerald-700 shrink-0" />
                            <span className="truncate font-mono tabular-nums">
                              {!gpsEnabled
                                ? 'Verifikasi lokasi GPS sementara nonaktif'
                                : gpsError
                                  ? gpsError
                                  : gps
                                    ? `Jarak ${distanceM ?? '--'} m dari Puskesmas (±${gps.accuracy}m)`
                                    : 'Mendeteksi lokasi GPS perangkat...'}
                            </span>
                          </span>
                          {!gpsEnabled ? (
                            <span className="font-semibold text-slate-500 whitespace-nowrap">
                              Absensi tanpa batas jarak
                            </span>
                          ) : (
                            gps &&
                            pubData && (
                              <span
                                className={`font-semibold whitespace-nowrap ${
                                  withinRadius ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {withinRadius
                                  ? 'Dalam Radius'
                                  : `Luar Radius (>${pubData.settings.radius_meters}m)`}
                              </span>
                            )
                          )}
                        </div>

                        {/* Step 1: Tactile Attendance Action Selector */}
                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-slate-700">
                            1. Pilih Jenis Absensi
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            {QUICK_OPTIONS.map((opt) => {
                              const Icon = opt.icon;
                              const isSelected = quickOption === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    setQuickOption(opt.id);
                                    setError(null);
                                    setReceipt(null);
                                  }}
                                  className={`px-3.5 py-2.5 rounded-xl border text-left transition-colors flex items-center gap-3 cursor-pointer ${
                                    opt.id === 'activity' ? 'col-span-2' : ''
                                  } ${
                                    isSelected
                                      ? 'bg-emerald-700 border-emerald-700 text-white'
                                      : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50 hover:border-slate-300'
                                  }`}
                                >
                                  <div
                                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                      isSelected
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-slate-100 text-emerald-700'
                                    }`}
                                  >
                                    <Icon className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs sm:text-sm font-semibold leading-tight truncate">
                                      {opt.label}
                                    </p>
                                    <p
                                      className={`text-[11px] truncate mt-0.5 ${
                                        isSelected ? 'text-emerald-100' : 'text-slate-500'
                                      }`}
                                    >
                                      {opt.hint}
                                    </p>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <form onSubmit={handleQuickAttendance} className="space-y-3.5">
                          {(quickOption === 'daily_in' ||
                            quickOption === 'tugas_luar' ||
                            quickOption === 'izin_sakit') && (
                            <div className="space-y-1.5">
                              <span className="block text-xs font-semibold text-slate-700">
                                Shift Tugas (Rawat Inap pilih Pagi / Sore / Malam)
                              </span>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-slate-100 rounded-xl">
                                {(
                                  [
                                    { id: 'reguler', label: 'Reguler' },
                                    { id: 'pagi', label: 'Shift Pagi' },
                                    { id: 'sore', label: 'Shift Sore' },
                                    { id: 'malam', label: 'Shift Malam' },
                                  ] as const
                                ).map((sh) => (
                                  <button
                                    key={sh.id}
                                    type="button"
                                    onClick={() => setShiftType(sh.id)}
                                    className={`h-9 px-2 rounded-lg text-xs font-semibold whitespace-nowrap truncate cursor-pointer transition-colors ${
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
                                Pegawai Pustu/Polindes otomatis diverifikasi terhadap koordinat gedung desa masing-masing.
                              </p>
                            </div>
                          )}

                          {quickOption === 'izin_sakit' && (
                            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                              {(['Izin', 'Sakit'] as const).map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={() => setIzinType(t)}
                                  className={`h-9 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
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
                            <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                              <div>
                                <label
                                  htmlFor="quick-sched"
                                  className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                                    className={`h-9 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                                      activityStatus === st
                                        ? 'bg-emerald-700 text-white'
                                        : 'text-slate-600 hover:text-slate-900'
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
                                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                              />
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            <div>
                              <label
                                htmlFor="quick-nip"
                                className="block text-xs font-semibold text-slate-700 mb-1"
                              >
                                2. User ID
                              </label>
                              <input
                                id="quick-nip"
                                type="text"
                                required
                                autoComplete="username"
                                value={nipNik}
                                onChange={(e) => setNipNik(e.target.value)}
                                placeholder="Masukkan User ID"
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
                            className="w-full h-12 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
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
                          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight font-display">
                            Masuk ke Dashboard Lengkap
                          </h2>
                          <p className="text-xs sm:text-sm text-slate-600">
                            Untuk melihat riwayat bulanan, grafik statistik, ekspor Excel, atau mengelola data pegawai &amp; agenda kegiatan.
                          </p>
                        </div>

                        <form onSubmit={handleLogin} className="space-y-4">
                          <div>
                            <label
                              htmlFor="login-nip"
                              className="block text-xs font-semibold text-slate-700 mb-1.5"
                            >
                              User ID
                            </label>
                            <input
                              id="login-nip"
                              type="text"
                              required
                              autoComplete="username"
                              value={nipNik}
                              onChange={(e) => setNipNik(e.target.value)}
                              placeholder="Masukkan User ID Anda"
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
                            className="w-full h-12 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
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
        </section>

        {/* Scannable QR Code Access Card */}
        <section
          id="kode-qr"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-8"
        >
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row items-center gap-6 sm:gap-8">
            <div className="bg-white border border-slate-200 rounded-2xl p-3 shrink-0">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`Kode QR ${APP_QR_URL}`}
                  className="w-36 h-36 sm:w-40 sm:h-40 block"
                />
              ) : (
                <div className="w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center text-slate-400 bg-slate-50 rounded-xl">
                  <QrCode className="w-10 h-10" />
                </div>
              )}
            </div>

            <div className="flex-1 text-center md:text-left space-y-2.5 min-w-0">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700">
                <QrCode className="w-4 h-4" />
                <span>Akses Cepat dari Ponsel</span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-display">
                Scan Kode QR untuk Membuka Absensi
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-2xl">
                Arahkan kamera HP ke kode QR di samping untuk langsung membuka aplikasi presensi pegawai {puskesmasName}. Anda juga dapat mengunduh gambar QR ini untuk dicetak dan dipasang di area masuk puskesmas atau pustu.
              </p>
              <p className="text-xs sm:text-sm font-mono font-semibold text-slate-800 break-all pt-0.5">
                {APP_QR_URL}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center md:justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleCopyQrUrl}
                className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {qrCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    <span className="text-emerald-700">Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-600" />
                    <span>Salin Alamat</span>
                  </>
                )}
              </button>
              {qrDataUrl && (
                <a
                  href={qrDataUrl}
                  download="QR_SIPRESENSI_Puskesmas_Kebonagung.png"
                  className="h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh QR (PNG)</span>
                </a>
              )}
            </div>
          </div>
        </section>

        {/* Full-Width Operational Schedule & Employee Category Strip */}
        {!needsSetup && (
          <section
            id="jadwal-shift"
            className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-8"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-700">
                    01. Puskesmas Induk
                  </span>
                  <MapPin className="w-4 h-4 text-slate-400" />
                </div>
                <h3 className="text-base font-bold text-slate-900 font-display">
                  Jam Kerja Reguler Gedung Induk
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Verifikasi GPS terhubung ke gedung {puskesmasName} dalam radius{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-800">
                    {pubData?.settings?.radius_meters ?? 150} m
                  </span>
                  .
                </p>
                <p className="pt-1 text-xs font-mono tabular-nums text-slate-800 font-semibold border-t border-slate-100">
                  Masuk {pubData?.settings?.checkin_start ?? '06:00'}–
                  {pubData?.settings?.checkin_deadline ?? '07:30'} WIB · Pulang ≥{' '}
                  {pubData?.settings?.checkout_start ?? '14:00'} WIB
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-700">
                    02. Pustu &amp; Polindes Desa
                  </span>
                  <Compass className="w-4 h-4 text-slate-400" />
                </div>
                <h3 className="text-base font-bold text-slate-900 font-display">
                  Geofence Gedung Desa Masing-masing
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Bidan dan petugas Pustu/Polindes cukup memilih mode Reguler dan sistem otomatis mencocokkan GPS dengan gedung desa tempat bertugas.
                </p>
                <p className="pt-1 text-xs font-mono tabular-nums text-slate-800 font-semibold border-t border-slate-100">
                  Validasi Koordinat Gedung Desa Otomatis
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-700">
                    03. Layanan Rawat Inap
                  </span>
                  <Clock className="w-4 h-4 text-slate-400" />
                </div>
                <h3 className="text-base font-bold text-slate-900 font-display">
                  Jadwal 3 Shift Pagi, Sore &amp; Malam
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Petugas jaga Rawat Inap memilih shift yang sesuai sebelum mengirim presensi di lingkungan gedung induk.
                </p>
                <p className="pt-1 text-xs font-mono tabular-nums text-slate-800 font-semibold border-t border-slate-100">
                  Pagi {pubData?.settings?.shift_pagi_start ?? '06:30'} · Sore{' '}
                  {pubData?.settings?.shift_sore_start ?? '13:30'} · Malam{' '}
                  {pubData?.settings?.shift_malam_start ?? '20:30'} WIB
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Open Activity Schedules Strip */}
        {!needsSetup && (
          <section
            id="agenda-terbuka"
            className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-5"
          >
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 font-display">
                  Agenda Apel, Rapat, PHBN &amp; Kegiatan Terbuka
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Pilih salah satu agenda di bawah untuk langsung mengisi daftar hadir pada formulir beranda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFrontMode('quick');
                  setQuickOption('activity');
                  scrollToSection('absen-cepat');
                }}
                className="h-10 px-4 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Isi Daftar Hadir Kegiatan</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {pubData && pubData.activeSchedules.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {pubData.activeSchedules.slice(0, 6).map((sc) => {
                  const isPicked =
                    frontMode === 'quick' &&
                    quickOption === 'activity' &&
                    selectedScheduleId === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => handleSelectScheduleFromShowcase(sc.id)}
                      className={`p-5 rounded-2xl border text-left transition-colors space-y-2 cursor-pointer ${
                        isPicked
                          ? 'bg-emerald-50 border-emerald-400'
                          : 'bg-white border-slate-200 hover:border-emerald-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-emerald-700">
                          {CATEGORY_META[sc.category]?.shortLabel || sc.category}
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatDateId(sc.event_date)}
                        </span>
                      </div>
                      <p className="text-sm sm:text-base font-bold text-slate-900 line-clamp-1">
                        {sc.title}
                      </p>
                      <p className="text-xs text-slate-600 font-mono tabular-nums truncate">
                        {sc.start_time}–{sc.end_time} WIB · {sc.location_name}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 text-xs text-slate-500">
                Belum ada agenda apel, rapat, atau kegiatan puskesmas yang terbuka saat ini. Admin dapat menambahkan agenda melalui Portal Admin.
              </div>
            )}
          </section>
        )}
      </main>

      {/* Quiet Institutional Footer */}
      <footer className="bg-white border-t border-slate-200 py-5 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span className="font-semibold text-slate-700">{puskesmasName}</span>
          <span>
            {puskesmasAddress} · Dinas Kesehatan Kabupaten Pacitan
          </span>
        </div>
      </footer>
    </div>
  );
};
