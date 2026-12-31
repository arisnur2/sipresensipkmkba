import React, { useMemo, useState } from 'react';
import { MONTH_NAMES_ID, type MonthlyRecapResponse } from '../types';

interface AttendanceChartsProps {
  recap: MonthlyRecapResponse;
}

export const AttendanceCharts: React.FC<AttendanceChartsProps> = ({ recap }) => {
  const [hoveredDay, setHoveredDay] = useState<
    MonthlyRecapResponse['daily_trend'][number] | null
  >(null);

  const maxDailyTotal = Math.max(
    1,
    ...recap.daily_trend.map(
      (d) => d.tepat_waktu + d.terlambat + d.tugas_luar + d.izin_sakit
    )
  );

  const totalStatuses = Math.max(
    1,
    recap.totals.total_tepat_waktu +
      recap.totals.total_terlambat +
      recap.totals.total_tugas_luar +
      recap.totals.total_izin_sakit
  );

  const segments = [
    {
      label: 'Tepat Waktu',
      count: recap.totals.total_tepat_waktu,
      color: '#059669',
    },
    {
      label: 'Terlambat',
      count: recap.totals.total_terlambat,
      color: '#D97706',
    },
    {
      label: 'Tugas Luar',
      count: recap.totals.total_tugas_luar,
      color: '#0284C7',
    },
    {
      label: 'Izin / Sakit',
      count: recap.totals.total_izin_sakit,
      color: '#94A3B8',
    },
  ];

  // SVG Donut calculation
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let offsetAccum = 0;

  const maxActivityCount = Math.max(
    1,
    ...recap.category_breakdown.map((c) => c.attended_count)
  );

  // Unit / Poli summary aggregation
  const unitStats = useMemo(() => {
    const map = new Map<string, { count: number; sumPct: number }>();
    for (const emp of recap.employees) {
      const cur = map.get(emp.unit_poli) || { count: 0, sumPct: 0 };
      cur.count += 1;
      cur.sumPct += emp.persentase_kehadiran;
      map.set(emp.unit_poli, cur);
    }
    return Array.from(map.entries())
      .map(([unit, v]) => ({
        unit,
        staffCount: v.count,
        avgPct: Math.round((v.sumPct / v.count) * 10) / 10,
      }))
      .sort((a, b) => b.avgPct - a.avgPct);
  }, [recap.employees]);

  const monthTitle = recap.selected_date
    ? `${recap.selected_date} (${MONTH_NAMES_ID[recap.month - 1]} ${recap.year})`
    : `${MONTH_NAMES_ID[recap.month - 1]} ${recap.year}`;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Daily Stacked Bar Chart */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Grafik Kehadiran ({monthTitle})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Arahkan kursor pada batang tanggal untuk melihat rincian status presensi.
              </p>
            </div>
            {hoveredDay ? (
              <div className="text-xs font-mono tabular-nums text-slate-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                Tgl {hoveredDay.day}: {hoveredDay.tepat_waktu} Tepat ·{' '}
                {hoveredDay.terlambat} Telat · {hoveredDay.tugas_luar} DL ·{' '}
                {hoveredDay.izin_sakit} Izin
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
                  Tepat Waktu
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-600" />
                  Terlambat
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-sky-600" />
                  Tugas Luar
                </span>
              </div>
            )}
          </div>

          <div className="w-full pt-2">
            <svg
              viewBox="0 0 620 195"
              className="w-full h-52 overflow-visible"
              role="img"
              aria-label={`Grafik kehadiran harian bulan ${monthTitle}`}
            >
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = 160 - ratio * 138;
                const val = Math.round(maxDailyTotal * ratio);
                return (
                  <g key={ratio}>
                    <line
                      x1="28"
                      x2="612"
                      y1={y}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeDasharray={ratio === 0 ? undefined : '3 3'}
                    />
                    <text
                      x="22"
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-400 text-[9px] font-mono tabular-nums"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {recap.daily_trend.map((d, idx) => {
                const slotW = (612 - 34) / Math.max(1, recap.daily_trend.length);
                const barW = Math.max(6, slotW - 4);
                const x = 34 + idx * slotW;
                const scale = 138 / maxDailyTotal;

                const hTepat = d.tepat_waktu * scale;
                const hTelat = d.terlambat * scale;
                const hTugas = d.tugas_luar * scale;
                const hIzin = d.izin_sakit * scale;

                const yIzin = 160 - hIzin;
                const yTugas = yIzin - hTugas;
                const yTelat = yTugas - hTelat;
                const yTepat = yTelat - hTepat;
                const isHovered = hoveredDay?.date === d.date;

                return (
                  <g
                    key={d.date}
                    onMouseEnter={() => setHoveredDay(d)}
                    onMouseLeave={() => setHoveredDay(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={x - 1}
                      y={15}
                      width={barW + 2}
                      height={148}
                      fill={isHovered ? '#ECFDF5' : 'transparent'}
                      rx="3"
                    />
                    {hTepat > 0 && (
                      <rect
                        x={x}
                        y={yTepat}
                        width={barW}
                        height={hTepat}
                        fill={isHovered ? '#047857' : '#059669'}
                        rx="1.5"
                      />
                    )}
                    {hTelat > 0 && (
                      <rect
                        x={x}
                        y={yTelat}
                        width={barW}
                        height={hTelat}
                        fill="#D97706"
                        rx="1"
                      />
                    )}
                    {hTugas > 0 && (
                      <rect
                        x={x}
                        y={yTugas}
                        width={barW}
                        height={hTugas}
                        fill="#0284C7"
                        rx="1"
                      />
                    )}
                    {hIzin > 0 && (
                      <rect
                        x={x}
                        y={yIzin}
                        width={barW}
                        height={hIzin}
                        fill="#94A3B8"
                        rx="1"
                      />
                    )}
                    {(d.day === 1 || d.day % 5 === 0 || d.day === recap.daily_trend.length) && (
                      <text
                        x={x + barW / 2}
                        y={178}
                        textAnchor="middle"
                        className={`text-[9px] font-mono tabular-nums ${
                          isHovered ? 'fill-emerald-700 font-bold' : 'fill-slate-500'
                        }`}
                      >
                        {d.day}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Right Column: Status Donut + Activity Participation */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              Statistik Kedisiplinan &amp; Kegiatan
            </h3>
            <div className="flex items-center gap-5">
              <div className="relative w-28 h-28 shrink-0">
                <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                  <circle
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke="#F1F5F9"
                    strokeWidth="12"
                  />
                  {segments.map((seg) => {
                    const len = (seg.count / totalStatuses) * circumference;
                    const dashOffset = -offsetAccum;
                    offsetAccum += len;
                    if (seg.count === 0) return null;
                    return (
                      <circle
                        key={seg.label}
                        cx="60"
                        cy="60"
                        r={radius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="12"
                        strokeDasharray={`${len} ${circumference}`}
                        strokeDashoffset={dashOffset}
                      />
                    );
                  })}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                    {recap.totals.avg_attendance_pct}%
                  </span>
                  <span className="text-[10px] text-slate-500">Hadir</span>
                </div>
              </div>

              <div className="flex-1 space-y-1.5 text-xs">
                {segments.map((seg) => (
                  <div key={seg.label} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-slate-600">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: seg.color }}
                      />
                      {seg.label}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {seg.count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">
              Partisipasi Apel, Rapat, PHBN &amp; Kegiatan Lain
            </p>
            <div className="space-y-2">
              {recap.category_breakdown.map((cat) => {
                const pct = Math.round((cat.attended_count / maxActivityCount) * 100);
                return (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 truncate pr-2">{cat.label}</span>
                      <span className="font-mono tabular-nums text-slate-600 shrink-0">
                        {cat.attended_count} hadir ({cat.scheduled_count} agenda)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(cat.attended_count > 0 ? 4 : 0, pct)}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Unit / Poli Attendance Breakdown Strip */}
      {unitStats.length > 1 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Capaian Kehadiran per Unit / Poli ({monthTitle})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan rata-rata persentase kehadiran harian antar unit pelayanan Puskesmas.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-3">
            {unitStats.map((u) => (
              <div key={u.unit} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 truncate pr-2">
                    {u.unit} ({u.staffCount} org)
                  </span>
                  <span className="font-mono tabular-nums font-bold text-emerald-700">
                    {u.avgPct}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full"
                    style={{ width: `${Math.min(100, u.avgPct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
