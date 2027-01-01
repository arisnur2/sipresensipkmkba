import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  BarChart3,
  Bell,
  CalendarCheck,
  CalendarPlus,
  ClipboardList,
  Clock,
  KeyRound,
  LogOut,
  MapPin,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch, setAuthToken } from './api';
import { ActivityAttendanceView } from './components/ActivityAttendanceView';
import { AdminConsoleView } from './components/AdminConsoleView';
import { AttendanceDataView } from './components/AttendanceDataView';
import { DailyAttendanceView } from './components/DailyAttendanceView';
import { LoginView } from './components/LoginView';
import { MonthlyRecapView } from './components/MonthlyRecapView';
import {
  ReminderDrawer,
  ReminderEngineBanner,
} from './components/ReminderEngine';
import type {
  PuskesmasSettings,
  ReminderItem,
  SafeUser,
  ScheduleItem,
  ServerClock,
} from './types';

type NavTab = 'daily' | 'activities' | 'attendance_data' | 'reports' | 'admin_schedules' | 'admin';

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [puskesmasInfo, setPuskesmasInfo] = useState({
    name: 'UPT Puskesmas Kebonagung',
    address: 'Kec. Kebonagung, Kab. Pacitan, Jawa Timur',
  });

  const [user, setUser] = useState<SafeUser | null>(null);
  const [settings, setSettings] = useState<PuskesmasSettings | null>(null);
  const [serverNow, setServerNow] = useState<ServerClock | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('daily');
  const [activityFilter, setActivityFilter] = useState<string>('all');

  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [upcomingSchedules, setUpcomingSchedules] = useState<ScheduleItem[]>([]);
  const [reminderDrawerOpen, setReminderDrawerOpen] = useState(false);

  // Change own password modal
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [nextPw, setNextPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [bootError, setBootError] = useState<string | null>(null);
  const [liveClock, setLiveClock] = useState<string>('');

  useEffect(() => {
    const tick = () => {
      const formatted = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(new Date());
      setLiveClock(formatted.replace(/\./g, ':'));
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    apiFetch<{
      needsSetup: boolean;
      puskesmasName: string;
      puskesmasAddress: string;
    }>('/api/auth/status')
      .then((res) => {
        setNeedsSetup(res.needsSetup);
        setPuskesmasInfo({
          name: res.puskesmasName,
          address: res.puskesmasAddress,
        });
      })
      .catch((err) => {
        setBootError(
          err instanceof Error
            ? err.message
            : 'Gagal terhubung ke server presensi. Muat ulang halaman.'
        );
      })
      .finally(() => setBootLoading(false));
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!user) return;
    try {
      const [settingsRes, remRes] = await Promise.all([
        apiFetch<{ settings: PuskesmasSettings; serverNow: ServerClock }>(
          '/api/settings'
        ),
        apiFetch<{
          serverNow: ServerClock;
          reminders: ReminderItem[];
          upcomingSchedules: ScheduleItem[];
        }>('/api/reminders'),
      ]);
      setSettings(settingsRes.settings);
      setServerNow(remRes.serverNow);
      setReminders(remRes.reminders);
      setUpcomingSchedules(remRes.upcomingSchedules);
    } catch {
      // ignore transient poll errors
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    refreshWorkspace();
    const interval = setInterval(refreshWorkspace, 60000);
    return () => clearInterval(interval);
  }, [user, refreshWorkspace]);

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setSettings(null);
    setReminders([]);
    setActiveTab('daily');
    apiFetch<{ needsSetup: boolean }>('/api/auth/status')
      .then((res) => setNeedsSetup(res.needsSetup))
      .catch(() => {});
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: curPw,
          new_password: nextPw,
        }),
      });
      setPwMsg({ ok: true, text: res.message });
      setCurPw('');
      setNextPw('');
    } catch (err) {
      setPwMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal mengganti password.',
      });
    }
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Memuat Portal Presensi Puskesmas Kebonagung...
      </div>
    );
  }

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <LoginView
          needsSetup={needsSetup}
          bootError={bootError}
          puskesmasName={puskesmasInfo.name}
          puskesmasAddress={puskesmasInfo.address}
          onAuthenticated={(loggedUser) => {
            setNeedsSetup(false);
            setBootError(null);
            setUser(loggedUser);
            setActiveTab(loggedUser.role === 'admin' ? 'admin' : 'daily');
          }}
        />
      </MotionConfig>
    );
  }

  const navItems: Array<{
    id: NavTab;
    label: string;
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
    adminOnly?: boolean;
  }> = [
    { id: 'daily', label: 'Absen Harian GPS', shortLabel: 'Harian', icon: MapPin },
    {
      id: 'activities',
      label: 'Apel, Rapat & Kegiatan',
      shortLabel: 'Kegiatan',
      icon: CalendarCheck,
    },
    {
      id: 'attendance_data',
      label: 'Data Absensi',
      shortLabel: 'Data Absen',
      icon: ClipboardList,
    },
    {
      id: 'reports',
      label: 'Rekap & Statistik',
      shortLabel: 'Laporan',
      icon: BarChart3,
    },
    {
      id: 'admin_schedules',
      label: 'Buat Agenda',
      shortLabel: 'Agenda',
      icon: CalendarPlus,
      adminOnly: true,
    },
    {
      id: 'admin',
      label: 'Panel Admin',
      shortLabel: 'Admin',
      icon: ShieldCheck,
      adminOnly: true,
    },
  ];

  const visibleNav = navItems.filter((n) => !n.adminOnly || user.role === 'admin');
  const currentTitle =
    visibleNav.find((n) => n.id === activeTab)?.label || 'Absen Harian GPS';

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-[#f3f6f4] flex flex-col lg:flex-row">
      {/* Desktop Deep Forest-Slate Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0b261f] text-slate-100 border-r border-emerald-950/80 z-30">
        <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 overflow-hidden shrink-0">
            <img
              src="/src/assets/images/puskesmas_kebonagung_emblem_1797329422238.jpg"
              alt="Logo Puskesmas Kebonagung"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white tracking-tight truncate font-display">
              Puskesmas Kebonagung
            </p>
            <p className="text-[11px] text-emerald-200/75 truncate">
              Kabupaten Pacitan
            </p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          <p className="px-3 pt-1 pb-2 text-[11px] font-medium text-emerald-200/55">
            Navigasi Utama
          </p>
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'activities') setActivityFilter('all');
                  setActiveTab(item.id);
                }}
                className={`w-full h-10 px-3.5 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-emerald-100/80 hover:bg-white/8 hover:text-white'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-white' : 'text-emerald-300/70'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-4 py-3 mx-3 mb-2 rounded-xl bg-white/6 border border-white/10">
          <p className="text-[11px] text-emerald-200/70 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
            <span>Waktu Server (WIB)</span>
          </p>
          <p className="text-lg font-bold font-mono tabular-nums text-white mt-0.5 tracking-tight">
            {liveClock || '--:--:--'}
          </p>
        </div>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-700/70 border border-emerald-500/30 flex items-center justify-center text-xs font-bold text-white shrink-0 font-display">
              {user.name
                .split(/\s+/)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() || '')
                .join('')}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{user.name}</p>
              <p className="text-[11px] text-emerald-200/70 truncate">
                {user.role === 'admin' ? 'Administrator' : 'Pegawai'} · {user.unit_poli}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPwMsg(null);
                setPwModalOpen(true);
              }}
              className="flex-1 h-9 px-2.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/10 text-xs font-semibold text-emerald-50 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Password</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 px-3 rounded-lg bg-white/8 hover:bg-red-500/25 border border-white/10 hover:border-red-400/40 text-xs font-semibold text-emerald-50 hover:text-red-100 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-16 lg:pb-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-slate-200/90">
          <div className="h-14 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-sm font-bold text-slate-900 whitespace-nowrap shrink-0 font-display lg:hidden">
                Puskesmas Kebonagung
              </span>
              <span className="hidden lg:inline text-sm font-bold text-slate-900 whitespace-nowrap shrink-0 font-display">
                {settings?.puskesmas_name || 'UPT Puskesmas Kebonagung'}
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="hidden sm:inline text-sm font-medium text-slate-600 truncate">
                {currentTitle}
              </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                <Clock className="w-3.5 h-3.5 text-emerald-700" />
                <span>{liveClock || '--:--:--'} WIB</span>
              </span>
              <span className="hidden sm:inline text-slate-200" aria-hidden="true">
                |
              </span>
              <button
                type="button"
                onClick={() => setReminderDrawerOpen(true)}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-200 text-xs font-semibold text-slate-700 hover:text-emerald-800 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Bell className="w-3.5 h-3.5 text-emerald-700" />
                <span>Pengingat</span>
                {reminders.length > 0 && (
                  <span className="font-mono tabular-nums text-emerald-700 font-bold">
                    ({reminders.length})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="lg:hidden h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar</span>
              </button>
            </div>
          </div>

          {/* Tablet / Medium-Viewport Top Navigation Strip */}
          <div className="hidden sm:flex lg:hidden items-center gap-1.5 px-4 sm:px-6 pb-2.5 overflow-x-auto">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'activities') setActivityFilter('all');
                    setActiveTab(item.id);
                  }}
                  className={`h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          <ReminderEngineBanner
            reminders={reminders}
            onOpenDrawer={() => setReminderDrawerOpen(true)}
            onAction={(r) => {
              if (r.type === 'daily_in' || r.type === 'daily_out') {
                setActiveTab('daily');
              } else {
                setActivityFilter(r.type);
                setActiveTab('activities');
              }
            }}
          />

          {!settings ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Menyiapkan data instansi...
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeTab === 'daily' && (
                  <DailyAttendanceView
                    user={user}
                    settings={settings}
                    onAttendanceUpdated={refreshWorkspace}
                  />
                )}

                {activeTab === 'activities' && (
                  <ActivityAttendanceView
                    user={user}
                    settings={settings}
                    initialCategory={activityFilter}
                    onAttendanceUpdated={refreshWorkspace}
                  />
                )}

                {activeTab === 'attendance_data' && (
                  <AttendanceDataView
                    user={user}
                    todayDate={serverNow?.dateStr || ''}
                  />
                )}

                {activeTab === 'reports' && (
                  <MonthlyRecapView
                    user={user}
                    initialYear={serverNow?.year || 2026}
                    initialMonth={serverNow?.month || 12}
                    todayDate={serverNow?.dateStr || ''}
                  />
                )}

                {(activeTab === 'admin' || activeTab === 'admin_schedules') &&
                  user.role === 'admin' && (
                    <AdminConsoleView
                      currentUser={user}
                      settings={settings}
                      todayDate={serverNow?.dateStr || ''}
                      initialSubTab={
                        activeTab === 'admin_schedules' ? 'schedules' : 'monitor'
                      }
                      onSettingsChanged={(next) => setSettings(next)}
                      onDataChanged={refreshWorkspace}
                    />
                  )}
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (<15% viewport height) */}
      <nav
        aria-label="Navigasi Utama"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white/95 backdrop-blur-xs border-t border-slate-200 flex items-center justify-around px-2"
      >
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center flex-1 min-w-0 h-12 rounded-lg text-[10px] font-semibold cursor-pointer ${
                active ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5 shrink-0" />
              <span className="whitespace-nowrap truncate max-w-full">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      <ReminderDrawer
        open={reminderDrawerOpen}
        onClose={() => setReminderDrawerOpen(false)}
        reminders={reminders}
        upcomingSchedules={upcomingSchedules}
        onGoToDaily={() => setActiveTab('daily')}
        onGoToSchedule={(cat) => {
          setActivityFilter(cat);
          setActiveTab('activities');
        }}
      />

      {/* Change Password Modal */}
      {pwModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Ubah Password Akun
              </h3>
              <button
                type="button"
                onClick={() => setPwModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleChangeOwnPassword} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Saat Ini
                </label>
                <input
                  type="password"
                  required
                  value={curPw}
                  onChange={(e) => setCurPw(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Baru (min 6 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={nextPw}
                  onChange={(e) => setNextPw(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              {pwMsg && (
                <p
                  className={`text-xs font-medium p-2.5 rounded-lg border ${
                    pwMsg.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {pwMsg.text}
                </p>
              )}

              <button
                type="submit"
                className="w-full h-10 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
              >
                Simpan Password Baru
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
    </MotionConfig>
  );
}
