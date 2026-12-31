import ExcelJS from 'exceljs';
import { db, getSettings, computeMonthlyRecap, type ActivityCategory } from './db.ts';

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const CATEGORY_NAMES: Record<ActivityCategory, string> = {
  apel: 'Apel',
  rapat: 'Rapat',
  phbn: 'PHBN',
  kerja_bhakti: 'Kerja Bhakti',
  senam_pagi: 'Senam Pagi',
  wisata: 'Wisata',
  lainnya: 'Kegiatan Lainnya',
};

const EMP_CATEGORY_NAMES: Record<string, string> = {
  induk: 'Puskesmas Induk',
  pustu_polindes: 'Pustu / Polindes',
  rawat_inap: 'Rawat Inap (3 Shift)',
};

const SHIFT_NAMES: Record<string, string> = {
  reguler: 'Reguler',
  pagi: 'Shift Pagi',
  sore: 'Shift Sore',
  malam: 'Shift Malam',
};

export async function generateMonthlyExcelBuffer(
  year: number,
  month: number,
  onlyUserId?: number,
  dateFilter?: string
): Promise<Buffer> {
  const settings = getSettings();
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const validDateFilter =
    dateFilter && /^\d{4}-\d{2}-\d{2}$/.test(dateFilter) && dateFilter.startsWith(monthPrefix)
      ? dateFilter
      : undefined;
  const datePattern = validDateFilter || `${monthPrefix}%`;
  const recap = computeMonthlyRecap(year, month, onlyUserId, validDateFilter);
  const monthLabel = validDateFilter
    ? validDateFilter
    : `${MONTH_NAMES_ID[month - 1] || month} ${year}`;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.puskesmas_name;
  workbook.created = new Date();

  // Sheet 1: Rekap Bulanan
  const ws1 = workbook.addWorksheet('Rekap Bulanan', {
    views: [{ state: 'frozen', ySplit: 6 }],
  });

  ws1.mergeCells('A1:V1');
  ws1.getCell('A1').value = 'PEMERINTAH KABUPATEN PACITAN - DINAS KESEHATAN';
  ws1.getCell('A1').font = { bold: true, size: 12 };
  ws1.getCell('A1').alignment = { horizontal: 'center' };

  ws1.mergeCells('A2:V2');
  ws1.getCell('A2').value = settings.puskesmas_name.toUpperCase();
  ws1.getCell('A2').font = { bold: true, size: 14, color: { argb: 'FF065F46' } };
  ws1.getCell('A2').alignment = { horizontal: 'center' };

  ws1.mergeCells('A3:V3');
  ws1.getCell('A3').value = validDateFilter
    ? `REKAPITULASI ABSENSI HARIAN PEGAWAI — TANGGAL ${validDateFilter}`
    : `REKAPITULASI ABSENSI BULANAN PEGAWAI — PERIODE ${monthLabel.toUpperCase()}`;
  ws1.getCell('A3').font = { bold: true, size: 11 };
  ws1.getCell('A3').alignment = { horizontal: 'center' };

  ws1.mergeCells('A4:V4');
  ws1.getCell('A4').value = `${settings.puskesmas_address} | Hari Kerja Berjalan: ${recap.working_days_elapsed} hari (Total Bulan: ${recap.total_working_days_in_month} hari)`;
  ws1.getCell('A4').font = { size: 9, italic: true, color: { argb: 'FF475569' } };
  ws1.getCell('A4').alignment = { horizontal: 'center' };

  const headers1 = [
    'No',
    'NIP / NIK',
    'Nama Pegawai',
    'Jabatan',
    'Unit / Poli',
    'Jenis Karyawan',
    'Lokasi Tugas / Gedung',
    'Status',
    'Hadir Harian',
    'Tepat Waktu',
    'Terlambat',
    'Tugas Luar',
    'Izin / Sakit',
    'Total Jam Kerja',
    'Apel',
    'Rapat',
    'PHBN',
    'Kerja Bhakti',
    'Senam Pagi',
    'Wisata',
    'Lainnya',
    'Kehadiran (%)',
  ];

  const headerRow1 = ws1.getRow(6);
  headerRow1.values = headers1;
  headerRow1.height = 26;
  headerRow1.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF065F46' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });

  recap.employees.forEach((emp, idx) => {
    const row = ws1.addRow([
      idx + 1,
      emp.nip_nik,
      emp.name,
      emp.jabatan,
      emp.unit_poli,
      EMP_CATEGORY_NAMES[emp.jenis_karyawan] || emp.jenis_karyawan,
      emp.lokasi_tugas,
      emp.status_pegawai,
      emp.hadir_harian,
      emp.tepat_waktu,
      emp.terlambat,
      emp.tugas_luar,
      emp.izin_sakit,
      emp.total_jam_kerja,
      emp.apel_hadir,
      emp.rapat_hadir,
      emp.phbn_hadir,
      emp.kerja_bhakti_hadir,
      emp.senam_pagi_hadir,
      emp.wisata_hadir,
      emp.lainnya_hadir,
      `${emp.persentase_kehadiran}%`,
    ]);
    row.height = 20;
    row.eachCell((cell, colNumber) => {
      cell.font = { size: 10 };
      cell.alignment = {
        horizontal: colNumber >= 9 || colNumber === 1 ? 'center' : 'left',
        vertical: 'middle',
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  });

  const colWidths1 = [5, 22, 28, 24, 18, 20, 26, 10, 12, 12, 10, 11, 11, 14, 8, 8, 8, 12, 11, 8, 10, 14];
  colWidths1.forEach((w, i) => {
    ws1.getColumn(i + 1).width = w;
  });

  // Sheet 2: Log Absensi Harian GPS
  const ws2 = workbook.addWorksheet('Log Harian GPS', {
    views: [{ state: 'frozen', ySplit: 2 }],
  });
  ws2.mergeCells('A1:L1');
  ws2.getCell('A1').value = `LOG ABSENSI HARIAN GPS — ${settings.puskesmas_name.toUpperCase()} (${monthLabel})`;
  ws2.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF065F46' } };

  const header2 = ws2.getRow(2);
  header2.values = [
    'Tanggal',
    'NIP / NIK',
    'Nama Pegawai',
    'Unit / Poli',
    'Shift',
    'Jam Masuk',
    'Jam Pulang',
    'Status',
    'Jarak GPS (m)',
    'Koordinat Masuk',
    'Koordinat Pulang',
    'Keterangan',
  ];
  header2.height = 24;
  header2.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const dailyRows = (
    onlyUserId
      ? db
          .prepare(
            `SELECT d.*, u.nip_nik, u.name, u.unit_poli
             FROM daily_attendance d
             JOIN users u ON u.id = d.user_id
             WHERE d.user_id = ? AND d.attendance_date LIKE ?
             ORDER BY d.attendance_date DESC, u.name ASC`
          )
          .all(onlyUserId, datePattern)
      : db
          .prepare(
            `SELECT d.*, u.nip_nik, u.name, u.unit_poli
             FROM daily_attendance d
             JOIN users u ON u.id = d.user_id
             WHERE d.attendance_date LIKE ?
             ORDER BY d.attendance_date DESC, u.name ASC`
          )
          .all(datePattern)
  ) as Array<Record<string, unknown>>;

  for (const r of dailyRows) {
    const sh = String(r.shift_type || 'reguler');
    ws2.addRow([
      r.attendance_date,
      r.nip_nik,
      r.name,
      r.unit_poli,
      SHIFT_NAMES[sh] || sh,
      r.check_in_time || '-',
      r.check_out_time || '-',
      r.check_in_status,
      r.check_in_distance_m !== null && r.check_in_distance_m !== undefined
        ? Number(r.check_in_distance_m)
        : '-',
      r.check_in_lat ? `${r.check_in_lat}, ${r.check_in_lng}` : '-',
      r.check_out_lat ? `${r.check_out_lat}, ${r.check_out_lng}` : '-',
      r.check_in_note || '-',
    ]);
  }
  [14, 22, 26, 18, 13, 12, 12, 14, 14, 22, 22, 30].forEach((w, i) => {
    ws2.getColumn(i + 1).width = w;
  });

  // Sheet 3: Log Apel, Rapat, PHBN, & Kegiatan
  const ws3 = workbook.addWorksheet('Log Kegiatan Puskesmas', {
    views: [{ state: 'frozen', ySplit: 2 }],
  });
  ws3.mergeCells('A1:I1');
  ws3.getCell('A1').value = `LOG ABSENSI APEL, RAPAT, PHBN & KEGIATAN — ${settings.puskesmas_name.toUpperCase()} (${monthLabel})`;
  ws3.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF065F46' } };

  const header3 = ws3.getRow(2);
  header3.values = [
    'Tanggal',
    'Kategori',
    'Nama Kegiatan / Agenda',
    'NIP / NIK',
    'Nama Pegawai',
    'Status',
    'Waktu Absen',
    'Jarak GPS (m)',
    'Catatan',
  ];
  header3.height = 24;
  header3.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const actRows = (
    onlyUserId
      ? db
          .prepare(
            `SELECT a.*, s.event_date, s.title, u.nip_nik, u.name
             FROM activity_attendance a
             JOIN schedules s ON s.id = a.schedule_id
             JOIN users u ON u.id = a.user_id
             WHERE a.user_id = ? AND s.event_date LIKE ?
             ORDER BY s.event_date DESC, a.checked_in_at DESC`
          )
          .all(onlyUserId, datePattern)
      : db
          .prepare(
            `SELECT a.*, s.event_date, s.title, u.nip_nik, u.name
             FROM activity_attendance a
             JOIN schedules s ON s.id = a.schedule_id
             JOIN users u ON u.id = a.user_id
             WHERE s.event_date LIKE ?
             ORDER BY s.event_date DESC, a.checked_in_at DESC`
          )
          .all(datePattern)
  ) as Array<Record<string, unknown>>;

  for (const r of actRows) {
    const cat = String(r.category) as ActivityCategory;
    ws3.addRow([
      r.event_date,
      CATEGORY_NAMES[cat] || cat,
      r.title,
      r.nip_nik,
      r.name,
      r.status,
      r.checked_in_at,
      r.distance_m !== null && r.distance_m !== undefined ? Number(r.distance_m) : '-',
      r.note || '-',
    ]);
  }
  [14, 16, 36, 22, 26, 14, 20, 14, 28].forEach((w, i) => {
    ws3.getColumn(i + 1).width = w;
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function generateEmployeeTemplateBuffer(withExistingData = false): Promise<Buffer> {
  const settings = getSettings();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.puskesmas_name;
  workbook.created = new Date();

  const ws1 = workbook.addWorksheet('Data Pegawai', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const headers = [
    'NO',
    'NAMA',
    'USER ID',
    'PASSWORD',
    'jabatan',
    'unit_poli',
    'status_pegawai',
    'role',
    'jenis_karyawan',
    'lokasi_tugas',
    'lokasi_lat',
    'lokasi_lng',
    'lokasi_radius_m',
  ];

  const headerRow = ws1.addRow(headers);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const sampleRows: Array<Array<string | number>> = [
    [
      1,
      'Contoh Pegawai Induk, S.Kep.Ns',
      'kebonagung123',
      'pkmkba1234',
      'Perawat Pertama',
      'Poli Umum',
      'PNS',
      'pegawai',
      'induk',
      settings.puskesmas_name,
      '',
      '',
      '',
    ],
    [
      2,
      'Contoh Bidan Pustu Desa, A.Md.Keb',
      'kebonagung124',
      'pkmkba1234',
      'Bidan Desa',
      'Pustu Desa Ploso',
      'PPPK',
      'pegawai',
      'pustu_polindes',
      'Pustu Desa Ploso',
      -8.2215,
      111.161,
      150,
    ],
    [
      3,
      'Contoh Perawat Rawat Inap, S.Kep',
      'kebonagung125',
      'pkmkba1234',
      'Perawat Jaga Shift',
      'Rawat Inap / UGD',
      'BLUD',
      'pegawai',
      'rawat_inap',
      settings.puskesmas_name,
      '',
      '',
      '',
    ],
  ];

  let dataRows: Array<Array<string | number>> = sampleRows;
  if (withExistingData) {
    const users = db
      .prepare('SELECT * FROM users ORDER BY role ASC, name COLLATE NOCASE ASC')
      .all() as Array<Record<string, unknown>>;
    if (users.length > 0) {
      dataRows = users.map((u, idx) => [
        idx + 1,
        String(u.name || ''),
        String(u.nip_nik || ''),
        '',
        String(u.jabatan || ''),
        String(u.unit_poli || ''),
        String(u.status_pegawai || 'PNS'),
        String(u.role || 'pegawai'),
        String(u.jenis_karyawan || 'induk'),
        String(u.lokasi_tugas || settings.puskesmas_name),
        u.lokasi_lat !== null && u.lokasi_lat !== undefined ? Number(u.lokasi_lat) : '',
        u.lokasi_lng !== null && u.lokasi_lng !== undefined ? Number(u.lokasi_lng) : '',
        u.lokasi_radius_m !== null && u.lokasi_radius_m !== undefined
          ? Number(u.lokasi_radius_m)
          : '',
      ]);
    }
  }

  for (const rowValues of dataRows) {
    const r = ws1.addRow(rowValues);
    r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    r.getCell(3).numFmt = '@';
    r.getCell(4).numFmt = '@';
  }

  [6, 34, 22, 18, 22, 22, 16, 12, 18, 28, 14, 14, 16].forEach((w, i) => {
    const col = ws1.getColumn(i + 1);
    col.width = w;
    if (i === 2 || i === 3) col.numFmt = '@';
  });

  // Sheet 2: Petunjuk Pengisian
  const ws2 = workbook.addWorksheet('Petunjuk Pengisian');
  const guideHeader = ws2.addRow(['Nama Kolom', 'Wajib?', 'Aturan & Nilai yang Diperbolehkan']);
  guideHeader.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  });

  const guideRows = [
    ['NO', 'Opsional', 'Nomor urut baris (diabaikan saat upload).'],
    ['NAMA', 'Wajib', 'Nama lengkap dan gelar pegawai (minimal 3 karakter).'],
    ['USER ID', 'Wajib', 'User ID login pegawai (contoh: kebonagung123, NIP, atau NIK; 3–32 karakter). Simpan sebagai teks.'],
    ['PASSWORD', 'Opsional', 'Password login (minimal 6 karakter). Kosongkan untuk memakai default pkmkba1234 (pegawai baru) atau mempertahankan password lama.'],
    ['jabatan', 'Opsional', 'Jabatan pegawai (jika kosong diisi otomatis: Pegawai Puskesmas).'],
    ['unit_poli', 'Opsional', 'Unit kerja / Poli / Pustu / Polindes (jika kosong diisi otomatis: UPT Puskesmas Kebonagung).'],
    ['status_pegawai', 'Opsional', 'Isi salah satu: PNS, PPPK, PPPK PW, BLUD, Honorer, atau Ponkesdes (default: PNS).'],
    ['role', 'Opsional', 'Isi pegawai atau admin (default: pegawai).'],
    ['jenis_karyawan', 'Opsional', 'Isi: induk (default), pustu_polindes (Gedung Desa), atau rawat_inap (3 Shift).'],
    ['lokasi_tugas', 'Opsional/Desa', 'Nama gedung Pustu/Polindes desa jika jenis_karyawan = pustu_polindes.'],
    ['lokasi_lat', 'Wajib jika Pustu', 'Koordinat Latitude gedung Pustu/Polindes (contoh: -8.2215). Kosongkan untuk induk/rawat_inap.'],
    ['lokasi_lng', 'Wajib jika Pustu', 'Koordinat Longitude gedung Pustu/Polindes (contoh: 111.1610). Kosongkan untuk induk/rawat_inap.'],
    ['lokasi_radius_m', 'Opsional', 'Batas radius GPS Pustu/Polindes dalam meter (25–10000, default 150).'],
  ];
  for (const gr of guideRows) {
    ws2.addRow(gr);
  }
  [20, 18, 86].forEach((w, i) => {
    ws2.getColumn(i + 1).width = w;
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

