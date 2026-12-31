import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Users,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatDateId,
  getBrowserGps,
  haversineMeters,
} from '../api';
import {
  CATEGORY_META,
  type ActivityCategory,
  type PuskesmasSettings,
  type SafeUser,
  type ScheduleItem,
} from '../types';

interface ActivityAttendanceViewProps {
  user: SafeUser;
  settings: PuskesmasSettings;
  initialCategory?: string;
  onAttendanceUpdated: () => void;
}

interface AttendeeRow {
  id: number;
  nip_nik: string;
  name: string;
  jabatan: string;
  unit_poli: string;
  status: string;
  checked_in_at: string;
  distance_m: number | null;
  note: string | null;
}

const CATEGORY_IMAGES: Record<ActivityCategory, string> = {
  apel: '/src/assets/images/kegiatan_apel_upacara_1797430743977.jpg',
  phbn: '/src/assets/images/kegiatan_apel_upacara_1797430743977.jpg',
  senam_pagi: '/src/assets/images/kegiatan_senam_pagi_1797430744257.jpg',
  kerja_bhakti: '/src/assets/images/kegiatan_kerja_bhakti_1797430744833.jpg',
  wisata: '/src/assets/images/kegiatan_wisata_pacitan_1797430745257.jpg',
  rapat: '/src/assets/images/puskesmas_kebonagung_building_1797329422828.jpg',
  lainnya: '/src/assets/images/puskesmas_kebonagung_building_1797329422828.jpg',
};

export const ActivityAttendanceView: React.FC<ActivityAttendanceViewProps> = ({
  user,
  settings,
  initialCategory = 'all',
  onAttendanceUpdated,
}) => {
  const [filterCat, setFilterCat] = useState<string>(initialCategory);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  // Check-in modal state
  const [activeSchedule, setActiveSchedule] = useState<ScheduleItem | null>(null);
  const [statusChoice, setStatusChoice] = useState<'Hadir' | 'Tugas Luar' | 'Izin'>('Hadir');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);

  // Admin attendee viewer modal
  const [inspectSchedule, setInspectSchedule] = useState<ScheduleItem | null>(null);
  const [attendees, setAttendees] = useState<AttendeeRow[]>([]);
  const [loadingAttendees, setLoadingAttendees] = useState(false);

  useEffect(() => {
    setFilterCat(initialCategory);
  }, [initialCategory]);

  const loadSchedules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = filterCat !== 'all' ? `?category=${filterCat}` : '';
      const res = await apiFetch<{ schedules: ScheduleItem[] }>(`/api/schedules${qs}`);
      setSchedules(res.schedules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar kegiatan.');
    } finally {
      setLoading(false);
    }
  }, [filterCat]);

  useEffect(() => {
    loadSchedules();
  }, [loadSchedules]);

  const openCheckIn = (item: ScheduleItem) => {
    setActiveSchedule(item);
    setStatusChoice('Hadir');
    setNote('');
    setSubmitErr(null);
  };

  const handleSubmitActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchedule) return;
    setSubmitErr(null);
    setSubmitting(true);

    try {
      let lat: number | null = null;
      let lng: number | null = null;
      let accuracy: number | null = null;

      if (settings.gps_verification_enabled) {
        if (activeSchedule.require_gps === 1 && statusChoice === 'Hadir') {
          const pos = await getBrowserGps();
          lat = pos.lat;
          lng = pos.lng;
          accuracy = pos.accuracy;
          const dist = haversineMeters(lat, lng, settings.lat, settings.lng);
          if (dist > activeSchedule.radius_meters) {
            throw new Error(
              `Lokasi Anda berjarak ${dist} m dari lokasi kegiatan (maksimal ${activeSchedule.radius_meters} m). Pilih status "Tugas Luar" jika sedang bertugas di lapangan.`
            );
          }
        } else {
          try {
            const pos = await getBrowserGps();
            lat = pos.lat;
            lng = pos.lng;
            accuracy = pos.accuracy;
          } catch {
            // optional when GPS not strictly required
          }
        }
      }

      await apiFetch('/api/attendance/activity', {
        method: 'POST',
        body: JSON.stringify({
          schedule_id: activeSchedule.id,
          status: statusChoice,
          lat,
          lng,
          accuracy,
          note: note.trim(),
        }),
      });

      setActiveSchedule(null);
      await loadSchedules();
      onAttendanceUpdated();
    } catch (err) {
      setSubmitErr(err instanceof Error ? err.message : 'Gagal menyimpan presensi kegiatan.');
    } finally {
      setSubmitting(false);
    }
  };

  const openAttendees = async (item: ScheduleItem) => {
    setInspectSchedule(item);
    setLoadingAttendees(true);
    try {
      const res = await apiFetch<{ attendees: AttendeeRow[] }>(
        `/api/schedules/${item.id}/attendees`
      );
      setAttendees(res.attendees);
    } catch {
      setAttendees([]);
    } finally {
      setLoadingAttendees(false);
    }
  };

  const categories: Array<{ id: string; label: string }> = [
    { id: 'all', label: 'Semua Agenda' },
    { id: 'apel', label: 'Apel' },
    { id: 'rapat', label: 'Rapat' },
    { id: 'phbn', label: 'PHBN' },
    { id: 'kerja_bhakti', label: 'Kerja Bhakti' },
    { id: 'senam_pagi', label: 'Senam Pagi' },
    { id: 'wisata', label: 'Wisata' },
    { id: 'lainnya', label: 'Kegiatan Lain' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Absensi Apel, Rapat, PHBN &amp; Kegiatan Puskesmas
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Presensi kegiatan resmi UPT Puskesmas Kebonagung beserta verifikasi lokasi dan pengingat otomatis.
          </p>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto p-1 bg-slate-100 rounded-xl w-full sm:w-fit">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setFilterCat(cat.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              filterCat === cat.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-72 rounded-2xl bg-white border border-slate-200 animate-pulse"
            />
          ))}
        </div>
      ) : schedules.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-900">
            Belum ada agenda terjadwal untuk kategori ini
          </p>
          <p className="text-xs text-slate-500">
            Jadwal Apel, Rapat, PHBN, Kerja Bhakti, Senam Pagi, Wisata, atau Kegiatan Lainnya dapat ditambahkan oleh Admin melalui menu Buat Agenda.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {schedules.map((item) => {
            const meta = CATEGORY_META[item.category as ActivityCategory];
            const attended = Boolean(item.my_attendance_id);
            const coverImg = CATEGORY_IMAGES[item.category as ActivityCategory];

            return (
              <motion.article
                key={item.id}
                whileHover={{ y: -2 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between shadow-2xs"
              >
                <div>
                  {/* Photographic 16:9 Header with Scrim */}
                  <div className="relative h-36 bg-slate-900 overflow-hidden">
                    {!failedImages[item.id] ? (
                      <img
                        src={coverImg}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-emerald-900 to-slate-900" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" />
                    <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between gap-2 text-xs text-white">
                      <span className="font-semibold text-emerald-300">
                        {meta?.shortLabel || item.category}
                      </span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {formatDateId(item.event_date)} · {item.start_time} WIB
                      </span>
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="p-5 space-y-2.5">
                    <h3 className="text-base font-bold text-slate-900 leading-snug">
                      {item.title}
                    </h3>

                    {item.description && (
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {item.description}
                      </p>
                    )}

                    <div className="pt-1 space-y-1 text-xs text-slate-500">
                      <p className="inline-flex items-center gap-1.5 font-mono tabular-nums mr-4">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {item.start_time} – {item.end_time} WIB
                      </p>
                      <p className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>
                          {item.location_name}{' '}
                          {!settings.gps_verification_enabled
                            ? '(Verifikasi GPS nonaktif)'
                            : item.require_gps === 1
                              ? `(GPS maks ${item.radius_meters}m)`
                              : '(Tanpa batas jarak)'}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>

                <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Users className="w-3.5 h-3.5" />
                      {item.attendee_count} hadir
                    </span>
                    {user.role === 'admin' && (
                      <button
                        type="button"
                        onClick={() => openAttendees(item)}
                        className="font-semibold text-slate-700 hover:text-emerald-700 cursor-pointer"
                      >
                        Daftar Hadir
                      </button>
                    )}
                  </div>

                  {attended ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Tercatat: {item.my_status}</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openCheckIn(item)}
                      className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Isi Absen
                    </button>
                  )}
                </div>
              </motion.article>
            );
          })}
        </div>
      )}

      {/* Activity Check-In Modal */}
      {activeSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-xs">
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-lg"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-emerald-700">
                  {CATEGORY_META[activeSchedule.category]?.label}
                </p>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                  {activeSchedule.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSchedule(null)}
                aria-label="Tutup modal"
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
              <p className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Calendar className="w-3.5 h-3.5" />
                {formatDateId(activeSchedule.event_date)} · {activeSchedule.start_time}–
                {activeSchedule.end_time} WIB
              </p>
              <p className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                {activeSchedule.location_name}
              </p>
            </div>

            <form onSubmit={handleSubmitActivity} className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Status Kehadiran
                </p>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
                  {(['Hadir', 'Tugas Luar', 'Izin'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusChoice(st)}
                      className={`h-9 rounded-md text-xs font-semibold cursor-pointer ${
                        statusChoice === st
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="act-note"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {statusChoice === 'Hadir'
                    ? 'Catatan (Opsional)'
                    : `Keterangan ${statusChoice} (Wajib)`}
                </label>
                <input
                  id="act-note"
                  type="text"
                  required={statusChoice !== 'Hadir'}
                  minLength={statusChoice !== 'Hadir' ? 4 : undefined}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={
                    statusChoice === 'Hadir'
                      ? 'Opsional: catatan kehadiran'
                      : 'Jelaskan lokasi tugas luar atau alasan izin'
                  }
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {submitErr && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                  {submitErr}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveSchedule(null)}
                  className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : settings.gps_verification_enabled &&
                        activeSchedule.require_gps === 1 &&
                        statusChoice === 'Hadir'
                      ? 'Verifikasi GPS & Simpan'
                      : 'Simpan Kehadiran'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Admin Attendees Inspector Modal */}
      {inspectSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-xs">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Daftar Hadir: {inspectSchedule.title}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {formatDateId(inspectSchedule.event_date)} · {attendees.length} pegawai tercatat
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectSchedule(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1">
              {loadingAttendees ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Memuat daftar hadir...
                </div>
              ) : attendees.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Belum ada pegawai yang mencatat kehadiran pada kegiatan ini.
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Pegawai</th>
                      <th className="py-2.5 px-4">Unit / Poli</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Waktu</th>
                      <th className="py-2.5 px-4 text-right">Jarak GPS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {attendees.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2.5 px-4">
                          <p className="font-semibold text-slate-900">{a.name}</p>
                          <p className="font-mono tabular-nums text-slate-500">{a.nip_nik}</p>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">{a.unit_poli}</td>
                        <td className="py-2.5 px-4 font-semibold text-emerald-700">
                          {a.status}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                          {a.checked_in_at.slice(11)}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 text-right">
                          {a.distance_m !== null ? `${a.distance_m} m` : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
