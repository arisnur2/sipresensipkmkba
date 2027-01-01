import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, FileSpreadsheet, Search, X } from 'lucide-react';
import { apiFetch, downloadExcelFile, formatDateId } from '../api';
import {
  EMPLOYEE_CATEGORY_LABELS,
  MONTH_NAMES_ID,
  type MonthlyRecapResponse,
  type SafeUser,
} from '../types';
import { AttendanceCharts } from './AttendanceCharts';

interface MonthlyRecapViewProps {
  user: SafeUser;
  initialYear: number;
  initialMonth: number;
  todayDate?: string;
}

export const MonthlyRecapView: React.FC<MonthlyRecapViewProps> = ({
  user,
  initialYear,
  initialMonth,
  todayDate,
}) => {
  const [year, setYear] = useState(initialYear);
  const [month, setMonth] = useState(initialMonth);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<'auto' | 'me'>(
    user.role === 'admin' ? 'auto' : 'me'
  );
  const [recap, setRecap] = useState<MonthlyRecapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRecap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const dateQuery = selectedDate ? `&date=${encodeURIComponent(selectedDate)}` : '';
      const data = await apiFetch<MonthlyRecapResponse>(
        `/api/reports/monthly?year=${year}&month=${month}&scope=${scope}${dateQuery}`
      );
      setRecap(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memuat rekapitulasi absensi.'
      );
    } finally {
      setLoading(false);
    }
  }, [year, month, scope, selectedDate]);

  useEffect(() => {
    loadRecap();
  }, [loadRecap]);

  const handleDateChange = (nextDate: string) => {
    setSelectedDate(nextDate);
    if (nextDate && /^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      setYear(Number(nextDate.slice(0, 4)));
      setMonth(Number(nextDate.slice(5, 7)));
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setError(null);
    try {
      await downloadExcelFile(year, month, scope, selectedDate || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh Excel.');
    } finally {
      setExporting(false);
    }
  };

  const filteredEmployees = useMemo(() => {
    if (!recap) return [];
    const q = search.trim().toLowerCase();
    if (!q) return recap.employees;
    return recap.employees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.nip_nik.toLowerCase().includes(q) ||
        e.unit_poli.toLowerCase().includes(q) ||
        e.lokasi_tugas.toLowerCase().includes(q)
    );
  }, [recap, search]);

  const yearOptions = [initialYear - 1, initialYear, initialYear + 1];

  return (
    <div className="space-y-6">
      {/* Cohesive Editorial Header & Filter Card */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0b261f] via-[#0e342a] to-[#0f4034] text-white p-6 space-y-4 border border-emerald-950/60">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs text-emerald-200/80">
              {selectedDate
                ? `Ringkasan harian · ${formatDateId(selectedDate)}`
                : `Ringkasan bulanan · ${MONTH_NAMES_ID[month - 1]} ${year}`}
            </p>
            <h2 className="text-2xl font-bold text-white tracking-tight font-display">
              Rekapitulasi &amp; Statistik Kehadiran
            </h2>
            <p className="text-sm text-emerald-100/80">
              Dihitung otomatis dari absensi harian, apel, rapat, PHBN, kerja bhakti, senam pagi, wisata, dan kegiatan lainnya.
            </p>
          </div>

          {user.role === 'admin' && (
            <div className="flex items-center p-1 bg-white/10 border border-white/15 rounded-xl shrink-0">
              <button
                type="button"
                onClick={() => setScope('auto')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  scope === 'auto'
                    ? 'bg-white text-[#0b261f]'
                    : 'text-emerald-100/85 hover:text-white'
                }`}
              >
                Semua Pegawai
              </button>
              <button
                type="button"
                onClick={() => setScope('me')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  scope === 'me'
                    ? 'bg-white text-[#0b261f]'
                    : 'text-emerald-100/85 hover:text-white'
                }`}
              >
                Rekap Saya
              </button>
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Pilih Bulan"
              value={month}
              onChange={(e) => {
                setSelectedDate('');
                setMonth(Number(e.target.value));
              }}
              className="h-10 px-3 rounded-lg border border-white/20 bg-white/10 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 [&>option]:text-slate-900"
            >
              {MONTH_NAMES_ID.map((mName, idx) => (
                <option key={mName} value={idx + 1}>
                  {mName}
                </option>
              ))}
            </select>

            <select
              aria-label="Pilih Tahun"
              value={year}
              onChange={(e) => {
                setSelectedDate('');
                setYear(Number(e.target.value));
              }}
              className="h-10 px-3 rounded-lg border border-white/20 bg-white/10 text-xs font-mono tabular-nums font-semibold text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 [&>option]:text-slate-900"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5">
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-emerald-200 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  aria-label="Filter Tanggal Spesifik"
                  value={selectedDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="h-10 pl-8 pr-2.5 rounded-lg border border-white/20 bg-white/10 text-xs font-mono tabular-nums font-semibold text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 [color-scheme:dark]"
                />
              </div>
              {todayDate && (
                <button
                  type="button"
                  onClick={() => handleDateChange(todayDate)}
                  className={`h-10 px-3 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    selectedDate === todayDate
                      ? 'bg-white text-[#0b261f] border-white'
                      : 'bg-white/10 border-white/20 text-white hover:bg-white/15'
                  }`}
                >
                  Hari Ini
                </button>
              )}
              {selectedDate && (
                <button
                  type="button"
                  onClick={() => setSelectedDate('')}
                  title="Kembali ke rekap 1 bulan penuh"
                  className="h-10 px-2.5 rounded-lg border border-white/20 bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>1 Bulan</span>
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || loading}
            className="h-10 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-[#072019] text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{exporting ? 'Menyiapkan Excel...' : 'Ekspor Excel (.xlsx)'}</span>
          </button>
        </div>
      </div>

      {selectedDate && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
          <span>
            Menampilkan rekap &amp; statistik khusus tanggal{' '}
            <strong className="font-mono tabular-nums">{formatDateId(selectedDate)}</strong>{' '}
            ({selectedDate}).
          </span>
          <button
            type="button"
            onClick={() => setSelectedDate('')}
            className="font-semibold text-emerald-800 hover:underline cursor-pointer"
          >
            Tampilkan 1 bulan penuh
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading || !recap ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Menghitung rekapitulasi absensi bulanan...
        </div>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
              <p className="text-xs text-slate-500">Rata-rata Kehadiran</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                {recap.totals.avg_attendance_pct}%
              </p>
              <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                  style={{ width: `${Math.min(100, recap.totals.avg_attendance_pct)}%` }}
                />
              </div>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {recap.selected_date
                  ? `Khusus tanggal ${recap.selected_date}`
                  : `${recap.working_days_elapsed}/${recap.total_working_days_in_month} hari kerja`}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Total Tepat Waktu</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {recap.totals.total_tepat_waktu}
              </p>
              <p className="text-xs text-slate-500">Catatan hadir sebelum batas</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Terlambat / Tugas Luar</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {recap.totals.total_terlambat} / {recap.totals.total_tugas_luar}
              </p>
              <p className="text-xs text-slate-500">
                Izin &amp; Sakit: {recap.totals.total_izin_sakit}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Presensi Kegiatan</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {recap.totals.total_activity_checkins}
              </p>
              <p className="text-xs text-slate-500">Apel, Rapat, PHBN &amp; Lainnya</p>
            </div>
          </div>

          {/* Interactive Statistics Charts */}
          <AttendanceCharts recap={recap} />

          {/* Recap Spreadsheet Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {recap.selected_date
                    ? `Tabel Rekapitulasi Tanggal ${formatDateId(recap.selected_date)}`
                    : `Tabel Rekapitulasi Bulanan (${MONTH_NAMES_ID[month - 1]} ${year})`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Menampilkan {filteredEmployees.length} pegawai · Termasuk rekap kegiatan Puskesmas.
                </p>
              </div>
              {recap.employees.length > 1 && (
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari nama, NIP, atau unit..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-3 px-4">Pegawai &amp; User ID</th>
                    <th className="py-3 px-3">Unit</th>
                    <th className="py-3 px-2.5 text-right">Hadir</th>
                    <th className="py-3 px-2.5 text-right">Tepat</th>
                    <th className="py-3 px-2.5 text-right">Telat</th>
                    <th className="py-3 px-2.5 text-right">DL</th>
                    <th className="py-3 px-2.5 text-right">Izin</th>
                    <th className="py-3 px-2.5 text-right">Jam</th>
                    <th className="py-3 px-2.5 text-right">Apel</th>
                    <th className="py-3 px-2.5 text-right">Rapat</th>
                    <th className="py-3 px-2.5 text-right">PHBN</th>
                    <th className="py-3 px-2.5 text-right">Bhakti</th>
                    <th className="py-3 px-2.5 text-right">Senam</th>
                    <th className="py-3 px-2.5 text-right">Wisata</th>
                    <th className="py-3 px-2.5 text-right">Lainnya</th>
                    <th className="py-3 px-4 text-right">% Hadir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredEmployees.map((emp) => (
                    <tr key={emp.user_id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4">
                        <p className="font-semibold text-slate-900 whitespace-nowrap">
                          {emp.name}
                        </p>
                        <p className="font-mono tabular-nums text-[11px] text-slate-500">
                          {emp.nip_nik}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                        <p className="font-medium">{emp.unit_poli}</p>
                        <p className="text-[11px] text-slate-500">
                          {EMPLOYEE_CATEGORY_LABELS[emp.jenis_karyawan]} · {emp.lokasi_tugas}
                        </p>
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right font-semibold text-slate-900">
                        {emp.hadir_harian}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-emerald-700">
                        {emp.tepat_waktu}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-amber-700">
                        {emp.terlambat}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-sky-700">
                        {emp.tugas_luar}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-slate-600">
                        {emp.izin_sakit}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-slate-700">
                        {emp.total_jam_kerja}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-slate-700">
                        {emp.apel_hadir}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-slate-700">
                        {emp.rapat_hadir}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-slate-700">
                        {emp.phbn_hadir}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-slate-700">
                        {emp.kerja_bhakti_hadir}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-slate-700">
                        {emp.senam_pagi_hadir}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-slate-700">
                        {emp.wisata_hadir}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-right text-slate-700">
                        {emp.lainnya_hadir}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right font-bold text-slate-900">
                        {emp.persentase_kehadiran}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
