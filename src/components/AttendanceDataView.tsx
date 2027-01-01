import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, RefreshCw, Search } from 'lucide-react';
import { apiFetch, formatDateId } from '../api';
import {
  CATEGORY_META,
  EMPLOYEE_CATEGORY_LABELS,
  SHIFT_LABELS,
  type AttendanceByDateResponse,
  type SafeUser,
} from '../types';

interface AttendanceDataViewProps {
  user: SafeUser;
  todayDate: string;
}

type StatusFilter =
  | 'all'
  | 'checked_in'
  | 'Tepat Waktu'
  | 'Terlambat'
  | 'Tugas Luar'
  | 'izin_sakit'
  | 'belum';

export const AttendanceDataView: React.FC<AttendanceDataViewProps> = ({
  user,
  todayDate,
}) => {
  const [followToday, setFollowToday] = useState(true);
  const [selectedDate, setSelectedDate] = useState(todayDate);
  const [data, setData] = useState<AttendanceByDateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [lastUpdated, setLastUpdated] = useState<string>('');

  const loadAttendance = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const query =
          !followToday && selectedDate
            ? `?date=${encodeURIComponent(selectedDate)}`
            : '';
        const res = await apiFetch<AttendanceByDateResponse>(
          `/api/attendance/by-date${query}`
        );
        setData(res);
        setLastUpdated(res.serverTime);
        if (followToday) {
          setSelectedDate(res.today);
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Gagal memuat data absensi.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [followToday, selectedDate]
  );

  useEffect(() => {
    loadAttendance(false);
  }, [loadAttendance]);

  // Auto-refresh every 30s so incoming check-ins and midnight date rollovers update automatically
  useEffect(() => {
    const interval = setInterval(() => {
      loadAttendance(true);
    }, 30000);
    return () => clearInterval(interval);
  }, [loadAttendance]);

  const handlePickDate = (nextDate: string) => {
    if (!nextDate) {
      setFollowToday(true);
      setSelectedDate(data?.today || todayDate);
      return;
    }
    if (data && nextDate === data.today) {
      setFollowToday(true);
      setSelectedDate(nextDate);
      return;
    }
    setFollowToday(false);
    setSelectedDate(nextDate);
  };

  const handleGoToday = () => {
    setFollowToday(true);
    if (data?.today) {
      setSelectedDate(data.today);
    }
  };

  const dailySummary = useMemo(() => {
    const rows = data?.dailyRows || [];
    const total = rows.length;
    const tepatWaktu = rows.filter((r) => r.check_in_status === 'Tepat Waktu').length;
    const terlambat = rows.filter((r) => r.check_in_status === 'Terlambat').length;
    const tugasLuar = rows.filter((r) => r.check_in_status === 'Tugas Luar').length;
    const izinSakit = rows.filter(
      (r) => r.check_in_status === 'Izin' || r.check_in_status === 'Sakit'
    ).length;
    const sudahAbsen = rows.filter((r) => Boolean(r.check_in_status)).length;
    const belumAbsen = total - sudahAbsen;
    return {
      total,
      tepatWaktu,
      terlambat,
      tugasLuar,
      izinSakit,
      sudahAbsen,
      belumAbsen,
    };
  }, [data]);

  const filteredDailyRows = useMemo(() => {
    const rows = data?.dailyRows || [];
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === 'checked_in' && !r.check_in_status) return false;
      if (statusFilter === 'belum' && r.check_in_status) return false;
      if (statusFilter === 'Tepat Waktu' && r.check_in_status !== 'Tepat Waktu')
        return false;
      if (statusFilter === 'Terlambat' && r.check_in_status !== 'Terlambat')
        return false;
      if (statusFilter === 'Tugas Luar' && r.check_in_status !== 'Tugas Luar')
        return false;
      if (
        statusFilter === 'izin_sakit' &&
        r.check_in_status !== 'Izin' &&
        r.check_in_status !== 'Sakit'
      )
        return false;

      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.nip_nik.toLowerCase().includes(q) ||
        r.unit_poli.toLowerCase().includes(q) ||
        (r.lokasi_tugas || '').toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter]);

  const filteredActivityRows = useMemo(() => {
    const rows = data?.activityRows || [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.nip_nik.toLowerCase().includes(q) ||
        r.unit_poli.toLowerCase().includes(q) ||
        r.schedule_title.toLowerCase().includes(q) ||
        CATEGORY_META[r.category].label.toLowerCase().includes(q)
    );
  }, [data, search]);

  const statusTextClass = (status: string | null) => {
    if (status === 'Tepat Waktu') return 'text-emerald-700 font-semibold';
    if (status === 'Terlambat') return 'text-amber-700 font-semibold';
    if (status === 'Tugas Luar') return 'text-sky-700 font-semibold';
    if (status === 'Izin' || status === 'Sakit') return 'text-slate-700 font-semibold';
    return 'text-slate-400 font-medium';
  };

  const activeDateStr = data?.date || selectedDate || todayDate;
  const isViewingToday = data ? data.date === data.today : followToday;

  const completionPct =
    dailySummary.total > 0
      ? Math.round((dailySummary.sudahAbsen / dailySummary.total) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Cohesive Forest-Emerald Header Card */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0b261f] via-[#0e342a] to-[#0f4034] text-white p-6 space-y-5 border border-emerald-950/60">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs text-emerald-200/80 font-mono tabular-nums">
              {followToday ? 'Mengikuti tanggal berjalan · ' : 'Mode arsip tanggal · '}
              Update {lastUpdated ? `${lastUpdated} WIB` : '--:--:--'}
            </p>
            <h2 className="text-2xl font-bold text-white tracking-tight font-display">
              Data Absensi {isViewingToday ? 'Hari Ini' : `Tanggal ${formatDateId(activeDateStr)}`}
            </h2>
            <p className="text-sm text-emerald-100/80">
              {user.role === 'admin'
                ? 'Seluruh data absensi harian dan kegiatan pegawai diperbarui otomatis setiap 30 detik.'
                : 'Data absensi harian dan kegiatan Anda diperbarui otomatis setiap 30 detik.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-emerald-200 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                aria-label="Pilih Tanggal Data Absensi"
                value={selectedDate || activeDateStr}
                onChange={(e) => handlePickDate(e.target.value)}
                className="h-10 pl-8 pr-2.5 rounded-lg border border-white/20 bg-white/10 text-xs font-mono tabular-nums font-semibold text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 [color-scheme:dark]"
              />
            </div>

            <button
              type="button"
              onClick={handleGoToday}
              className={`h-10 px-3.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isViewingToday && followToday
                  ? 'bg-white text-[#0b261f] border-white'
                  : 'bg-white/10 border-white/20 text-white hover:bg-white/15'
              }`}
            >
              Hari Ini
            </button>

            <button
              type="button"
              onClick={() => loadAttendance(true)}
              disabled={refreshing || loading}
              className="h-10 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-[#072019] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Memperbarui...' : 'Muat Ulang'}</span>
            </button>
          </div>
        </div>

        <div className="pt-4 border-t border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 text-xs text-emerald-100/85">
            <Clock className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
            <span>
              Tanggal aktif:{' '}
              <strong className="text-white">
                {activeDateStr ? formatDateId(activeDateStr) : '-'}
              </strong>{' '}
              <span className="font-mono tabular-nums text-emerald-200/75">
                ({activeDateStr})
              </span>
            </span>
          </span>
          <div className="flex items-center gap-3 min-w-[200px]">
            <div className="flex-1 h-2 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-emerald-400 rounded-full transition-all duration-300"
                style={{ width: `${completionPct}%` }}
              />
            </div>
            <span className="text-xs font-mono tabular-nums font-bold text-white whitespace-nowrap">
              {completionPct}% hadir
            </span>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500">
            {data?.isAdminView ? 'Sudah Absen' : 'Status Harian'}
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {dailySummary.sudahAbsen}
            {data?.isAdminView ? ` / ${dailySummary.total}` : ''}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            Tepat: {dailySummary.tepatWaktu} · Telat: {dailySummary.terlambat}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500">Tugas Luar</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {dailySummary.tugasLuar}
          </p>
          <p className="text-xs text-slate-500">
            Izin / Sakit: <span className="font-mono tabular-nums">{dailySummary.izinSakit}</span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500">Belum Absen</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {dailySummary.belumAbsen}
          </p>
          <p className="text-xs text-slate-500">
            {isViewingToday ? 'Menunggu presensi hari ini' : 'Tidak tercatat pada tanggal ini'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500">Presensi Kegiatan</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {data?.activityRows.length ?? 0}
          </p>
          <p className="text-xs text-slate-500">Apel, Rapat, PHBN &amp; Lainnya</p>
        </div>
      </div>

      {/* Daily Attendance Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Data Absensi Harian ({filteredDailyRows.length} baris)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Pegawai yang sudah absen ditampilkan paling atas sesuai jam masuk terbaru.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-none sm:w-60">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, User ID, unit..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <select
              aria-label="Filter Status Absensi"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="all">Semua Status</option>
              <option value="checked_in">Sudah Absen</option>
              <option value="Tepat Waktu">Tepat Waktu</option>
              <option value="Terlambat">Terlambat</option>
              <option value="Tugas Luar">Tugas Luar</option>
              <option value="izin_sakit">Izin / Sakit</option>
              <option value="belum">Belum Absen</option>
            </select>
          </div>
        </div>

        {loading && !data ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Memuat data absensi...
          </div>
        ) : filteredDailyRows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Tidak ada data absensi harian yang cocok dengan filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4 w-10 text-center">No</th>
                  <th className="py-3 px-4">Nama &amp; User ID</th>
                  <th className="py-3 px-3">Unit / Lokasi</th>
                  <th className="py-3 px-3">Shift</th>
                  <th className="py-3 px-3 text-right">Masuk</th>
                  <th className="py-3 px-3 text-right">Pulang</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredDailyRows.map((row, idx) => (
                  <tr key={row.user_id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-4 text-center font-mono tabular-nums text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-slate-900 whitespace-nowrap">
                        {row.name}
                      </p>
                      <p className="font-mono tabular-nums text-[11px] text-slate-500">
                        {row.nip_nik}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      <p className="font-medium">{row.unit_poli}</p>
                      <p className="text-[11px] text-slate-500">
                        {EMPLOYEE_CATEGORY_LABELS[row.jenis_karyawan]} · {row.lokasi_tugas}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      {row.shift_type ? SHIFT_LABELS[row.shift_type] : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {row.check_in_time || '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {row.check_out_time || '-'}
                    </td>
                    <td className={`py-2.5 px-3 whitespace-nowrap ${statusTextClass(row.check_in_status)}`}>
                      {row.check_in_status || 'Belum Absen'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 max-w-[220px] truncate" title={row.check_in_note || row.check_out_note || ''}>
                      {row.check_in_note || row.check_out_note || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Activity Attendance Table for Selected Date */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-900">
            Data Absensi Kegiatan ({filteredActivityRows.length} catatan)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Daftar presensi apel, rapat, PHBN, kerja bhakti, senam pagi, wisata, dan kegiatan lainnya pada tanggal ini.
          </p>
        </div>

        {filteredActivityRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada catatan absensi kegiatan pada tanggal ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4 w-10 text-center">No</th>
                  <th className="py-3 px-4">Waktu Presensi</th>
                  <th className="py-3 px-4">Nama &amp; User ID</th>
                  <th className="py-3 px-3">Agenda &amp; Kategori</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredActivityRows.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-4 text-center font-mono tabular-nums text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {item.checked_in_at}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-slate-900 whitespace-nowrap">
                        {item.name}
                      </p>
                      <p className="font-mono tabular-nums text-[11px] text-slate-500">
                        {item.nip_nik} · {item.unit_poli}
                      </p>
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-medium text-slate-900">{item.schedule_title}</p>
                      <p className="text-[11px] text-slate-500">
                        {CATEGORY_META[item.category].shortLabel} · {item.location_name}
                      </p>
                    </td>
                    <td
                      className={`py-2.5 px-3 whitespace-nowrap font-semibold ${
                        item.status === 'Hadir'
                          ? 'text-emerald-700'
                          : item.status === 'Tugas Luar'
                            ? 'text-sky-700'
                            : 'text-slate-700'
                      }`}
                    >
                      {item.status}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 max-w-[220px] truncate" title={item.note || ''}>
                      {item.note || '-'}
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
