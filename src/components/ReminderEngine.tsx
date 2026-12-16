import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellRing, Clock, MapPin, Volume2, VolumeX, X } from 'lucide-react';
import type { ReminderItem, ScheduleItem } from '../types';
import { CATEGORY_META } from '../types';
import { formatDateId } from '../api';

interface ReminderDrawerProps {
  open: boolean;
  onClose: () => void;
  reminders: ReminderItem[];
  upcomingSchedules: ScheduleItem[];
  onGoToDaily: () => void;
  onGoToSchedule: (category: string) => void;
}

export function playReminderChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.06, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.36);
    });
  } catch {
    // ignore audio block
  }
}

export const ReminderEngineBanner: React.FC<{
  reminders: ReminderItem[];
  onOpenDrawer: () => void;
  onAction: (r: ReminderItem) => void;
}> = ({ reminders, onOpenDrawer, onAction }) => {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [browserPerm, setBrowserPerm] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const urgent = reminders.filter(
      (r) => r.urgency === 'active' || r.urgency === 'missed_warning'
    );
    for (const r of urgent) {
      if (!notifiedIdsRef.current.has(r.id)) {
        notifiedIdsRef.current.add(r.id);
        if (soundEnabled) {
          playReminderChime();
        }
        if (
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          new Notification(`Pengingat Absen: ${r.title}`, {
            body: r.message,
          });
        }
      }
    }
  }, [reminders, soundEnabled]);

  const requestBrowserNotif = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setBrowserPerm(perm);
  };

  if (reminders.length === 0) return null;

  const primary = reminders[0];
  const isWarning = primary.urgency === 'missed_warning';

  return (
    <div
      className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
        isWarning
          ? 'bg-amber-50 border-amber-200 text-amber-950'
          : 'bg-emerald-50 border-emerald-200 text-emerald-950'
      }`}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div
          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
            isWarning ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
          }`}
        >
          <BellRing className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold">
            <span>{primary.title}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{primary.schedule_time}</span>
            {reminders.length > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span>+{reminders.length - 1} pengingat lain</span>
              </>
            )}
          </div>
          <p className="text-xs opacity-90 mt-0.5">{primary.message}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setSoundEnabled((v) => !v)}
          title={soundEnabled ? 'Matikan suara pengingat' : 'Aktifkan suara pengingat'}
          className="h-9 w-9 rounded-lg border border-black/10 bg-white/70 hover:bg-white flex items-center justify-center text-slate-700 cursor-pointer"
        >
          {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>
        {browserPerm === 'default' && (
          <button
            type="button"
            onClick={requestBrowserNotif}
            className="h-9 px-3 rounded-lg border border-black/10 bg-white/80 hover:bg-white text-xs font-medium text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Aktifkan Notif Browser
          </button>
        )}
        <button
          type="button"
          onClick={() => onAction(primary)}
          className={`h-9 px-3.5 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer ${
            isWarning
              ? 'bg-amber-700 hover:bg-amber-800'
              : 'bg-emerald-700 hover:bg-emerald-800'
          }`}
        >
          Isi Absen Sekarang
        </button>
        {reminders.length > 1 && (
          <button
            type="button"
            onClick={onOpenDrawer}
            className="h-9 px-3 rounded-lg border border-black/10 bg-white/80 hover:bg-white text-xs font-medium text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Lihat Semua
          </button>
        )}
      </div>
    </div>
  );
};

export const ReminderDrawer: React.FC<ReminderDrawerProps> = ({
  open,
  onClose,
  reminders,
  upcomingSchedules,
  onGoToDaily,
  onGoToSchedule,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white h-full border-l border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-emerald-700" />
            <h2 className="text-base font-bold text-slate-900">
              Pengingat Jadwal Absensi
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengingat"
            className="w-9 h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-500">
              Pengingat Aktif Hari Ini ({reminders.length})
            </h3>
            {reminders.length === 0 ? (
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
                Semua jadwal absensi hari ini yang terbuka telah Anda catat atau belum memasuki jam pengingat.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                {reminders.map((r) => (
                  <div key={r.id} className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {r.title}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          r.urgency === 'missed_warning'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {r.urgency === 'missed_warning' ? 'Segera Absen' : 'Terjadwal'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{r.message}</p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-slate-500 font-mono tabular-nums inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {r.schedule_time}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          if (r.type === 'daily_in' || r.type === 'daily_out') {
                            onGoToDaily();
                          } else {
                            onGoToSchedule(r.type);
                          }
                        }}
                        className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                      >
                        Buka Halaman Absen
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-500">
              Agenda Kegiatan Mendatang
            </h3>
            {upcomingSchedules.length === 0 ? (
              <p className="text-xs text-slate-500">
                Belum ada agenda kegiatan terjadwal untuk hari berikutnya.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                {upcomingSchedules.map((sc) => (
                  <div key={sc.id} className="p-3.5 space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-emerald-700">
                        {CATEGORY_META[sc.category]?.shortLabel || sc.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatDateId(sc.event_date)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{sc.start_time} WIB</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900">{sc.title}</p>
                    <p className="text-xs text-slate-500 inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3" />
                      {sc.location_name} · Pengingat {sc.reminder_minutes} menit sebelumnya
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
