import { computeMonthlyRecap, getSettings } from './db.ts';
import type { ActivityCategory, D1Database } from './types.ts';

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

type CellValue = string | number;

interface SheetRow {
  cells: Array<{ value: CellValue; style?: number }>;
}

interface SheetSpec {
  name: string;
  colWidths: number[];
  frozenRows: number;
  merges: string[];
  rows: SheetRow[];
}

function escapeXml(input: string): string {
  // Strip invalid XML 1.0 control characters before escaping
  const cleaned = input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(colIdxZeroBased: number): string {
  let n = colIdxZeroBased + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function buildWorksheetXml(sheet: SheetSpec): string {
  const colsXml = sheet.colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
    )
    .join('');

  const rowsXml = sheet.rows
    .map((row, rowIdx) => {
      const rNum = rowIdx + 1;
      const cellsXml = row.cells
        .map((cell, colIdx) => {
          const ref = `${colIndexToLetter(colIdx)}${rNum}`;
          const styleAttr = cell.style !== undefined ? ` s="${cell.style}"` : '';
          if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
            return `<c r="${ref}"${styleAttr} t="n"><v>${cell.value}</v></c>`;
          }
          const txt = escapeXml(String(cell.value ?? ''));
          return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t xml:space="preserve">${txt}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellsXml}</row>`;
    })
    .join('');

  const freezePane =
    sheet.frozenRows > 0
      ? `<pane ySplit="${sheet.frozenRows}" topLeftCell="A${sheet.frozenRows + 1}" activePane="bottomLeft" state="frozen"/>`
      : '';

  const mergesXml =
    sheet.merges.length > 0
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges
          .map((m) => `<mergeCell ref="${m}"/>`)
          .join('')}</mergeCells>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">${freezePane}</sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
  ${mergesXml}
</worksheet>`;
}

function buildStylesXml(): string {
  // Style IDs:
  // 0: default cell (10pt)
  // 1: title bold centered (12pt)
  // 2: emerald title bold centered (14pt, #065F46)
  // 3: italic subtitle centered (9pt, #475569)
  // 4: emerald header row (bold white on #065F46, centered, thin border)
  // 5: slate header row (bold white on #0F172A, centered, thin border)
  // 6: data left with thin border
  // 7: data center with thin border
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="5">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="12"/><name val="Calibri"/></font>
    <font><b/><sz val="14"/><color rgb="FF065F46"/><name val="Calibri"/></font>
    <font><i/><sz val="9"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF065F46"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="middle"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="middle"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="middle"/></xf>
    <xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="middle" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="middle" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="middle"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="middle"/></xf>
  </cellXfs>
</styleSheet>`;
}

// CRC32 table for valid PKZIP archive creation
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function deflateRaw(input: Uint8Array): Promise<{ data: Uint8Array; method: number }> {
  if (typeof CompressionStream === 'function') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      await writer.write(input as BufferSource);
      await writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return { data: new Uint8Array(buf), method: 8 };
    } catch {
      // Fallback to STORE if deflate-raw is unsupported
    }
  }
  return { data: input, method: 0 };
}

async function buildZipArchive(
  entries: Array<{ path: string; content: string }>
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path);
    const rawBytes = encoder.encode(entry.content);
    const crc = crc32(rawBytes);
    const { data: compBytes, method } = await deflateRaw(rawBytes);

    // Local File Header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, compBytes.length, true);
    lv.setUint32(22, rawBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, compBytes);

    // Central Directory Header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compBytes.length, true);
    cv.setUint32(24, rawBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralChunks.push(centralHeader);
    offset += localHeader.length + compBytes.length;
  }

  const centralSize = centralChunks.reduce((sum, c) => sum + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalSize);
  let cursor = 0;
  for (const chunk of localChunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  for (const chunk of centralChunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  output.set(eocd, cursor);
  return output;
}

export async function generateMonthlyExcelBytes(
  db: D1Database,
  year: number,
  month: number,
  onlyUserId?: number,
  dateFilter?: string
): Promise<Uint8Array> {
  const settings = await getSettings(db);
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const validDateFilter =
    dateFilter && /^\d{4}-\d{2}-\d{2}$/.test(dateFilter) && dateFilter.startsWith(monthPrefix)
      ? dateFilter
      : undefined;
  const datePattern = validDateFilter || `${monthPrefix}%`;
  const recap = await computeMonthlyRecap(db, year, month, onlyUserId, validDateFilter);
  const monthLabel = validDateFilter
    ? validDateFilter
    : `${MONTH_NAMES_ID[month - 1] || month} ${year}`;

  const [dailyRowsRes, actRowsRes] = await Promise.all([
    onlyUserId
      ? db
          .prepare(
            `SELECT d.*, u.nip_nik, u.name, u.unit_poli
             FROM daily_attendance d
             JOIN users u ON u.id = d.user_id
             WHERE d.user_id = ? AND d.attendance_date LIKE ?
             ORDER BY d.attendance_date DESC, u.name ASC`
          )
          .bind(onlyUserId, datePattern)
          .all<Record<string, unknown>>()
      : db
          .prepare(
            `SELECT d.*, u.nip_nik, u.name, u.unit_poli
             FROM daily_attendance d
             JOIN users u ON u.id = d.user_id
             WHERE d.attendance_date LIKE ?
             ORDER BY d.attendance_date DESC, u.name ASC`
          )
          .bind(datePattern)
          .all<Record<string, unknown>>(),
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
          .bind(onlyUserId, datePattern)
          .all<Record<string, unknown>>()
      : db
          .prepare(
            `SELECT a.*, s.event_date, s.title, u.nip_nik, u.name
             FROM activity_attendance a
             JOIN schedules s ON s.id = a.schedule_id
             JOIN users u ON u.id = a.user_id
             WHERE s.event_date LIKE ?
             ORDER BY s.event_date DESC, a.checked_in_at DESC`
          )
          .bind(datePattern)
          .all<Record<string, unknown>>(),
  ]);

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

  const sheet1: SheetSpec = {
    name: 'Rekap Bulanan',
    colWidths: [5, 22, 28, 24, 18, 20, 26, 10, 12, 12, 10, 11, 11, 14, 8, 8, 8, 12, 11, 8, 10, 14],
    frozenRows: 6,
    merges: ['A1:V1', 'A2:V2', 'A3:V3', 'A4:V4'],
    rows: [
      { cells: [{ value: 'PEMERINTAH KABUPATEN PACITAN - DINAS KESEHATAN', style: 1 }] },
      { cells: [{ value: settings.puskesmas_name.toUpperCase(), style: 2 }] },
      {
        cells: [
          {
            value: validDateFilter
              ? `REKAPITULASI ABSENSI HARIAN PEGAWAI — TANGGAL ${validDateFilter}`
              : `REKAPITULASI ABSENSI BULANAN PEGAWAI — PERIODE ${monthLabel.toUpperCase()}`,
            style: 1,
          },
        ],
      },
      {
        cells: [
          {
            value: `${settings.puskesmas_address} | Hari Kerja Berjalan: ${recap.working_days_elapsed} hari (Total Bulan: ${recap.total_working_days_in_month} hari)`,
            style: 3,
          },
        ],
      },
      { cells: [] },
      { cells: headers1.map((h) => ({ value: h, style: 4 })) },
      ...recap.employees.map((emp, idx) => ({
        cells: [
          { value: idx + 1, style: 7 },
          { value: emp.nip_nik, style: 6 },
          { value: emp.name, style: 6 },
          { value: emp.jabatan, style: 6 },
          { value: emp.unit_poli, style: 6 },
          { value: EMP_CATEGORY_NAMES[emp.jenis_karyawan] || emp.jenis_karyawan, style: 6 },
          { value: emp.lokasi_tugas, style: 6 },
          { value: emp.status_pegawai, style: 6 },
          { value: emp.hadir_harian, style: 7 },
          { value: emp.tepat_waktu, style: 7 },
          { value: emp.terlambat, style: 7 },
          { value: emp.tugas_luar, style: 7 },
          { value: emp.izin_sakit, style: 7 },
          { value: emp.total_jam_kerja, style: 7 },
          { value: emp.apel_hadir, style: 7 },
          { value: emp.rapat_hadir, style: 7 },
          { value: emp.phbn_hadir, style: 7 },
          { value: emp.kerja_bhakti_hadir, style: 7 },
          { value: emp.senam_pagi_hadir, style: 7 },
          { value: emp.wisata_hadir, style: 7 },
          { value: emp.lainnya_hadir, style: 7 },
          { value: `${emp.persentase_kehadiran}%`, style: 7 },
        ],
      })),
    ],
  };

  const headers2 = [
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

  const sheet2: SheetSpec = {
    name: 'Log Harian GPS',
    colWidths: [14, 22, 26, 18, 13, 12, 12, 14, 14, 22, 22, 30],
    frozenRows: 2,
    merges: ['A1:L1'],
    rows: [
      {
        cells: [
          {
            value: `LOG ABSENSI HARIAN GPS — ${settings.puskesmas_name.toUpperCase()} (${monthLabel})`,
            style: 2,
          },
        ],
      },
      { cells: headers2.map((h) => ({ value: h, style: 5 })) },
      ...dailyRowsRes.results.map((r) => {
        const sh = String(r.shift_type || 'reguler');
        return {
          cells: [
            { value: String(r.attendance_date || '-'), style: 7 },
            { value: String(r.nip_nik || '-'), style: 6 },
            { value: String(r.name || '-'), style: 6 },
            { value: String(r.unit_poli || '-'), style: 6 },
            { value: SHIFT_NAMES[sh] || sh, style: 7 },
            { value: String(r.check_in_time || '-'), style: 7 },
            { value: String(r.check_out_time || '-'), style: 7 },
            { value: String(r.check_in_status || '-'), style: 7 },
            {
              value:
                r.check_in_distance_m !== null && r.check_in_distance_m !== undefined
                  ? Number(r.check_in_distance_m)
                  : '-',
              style: 7,
            },
            { value: r.check_in_lat ? `${r.check_in_lat}, ${r.check_in_lng}` : '-', style: 6 },
            { value: r.check_out_lat ? `${r.check_out_lat}, ${r.check_out_lng}` : '-', style: 6 },
            { value: String(r.check_in_note || '-'), style: 6 },
          ],
        };
      }),
    ],
  };

  const headers3 = [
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

  const sheet3: SheetSpec = {
    name: 'Log Kegiatan Puskesmas',
    colWidths: [14, 16, 36, 22, 26, 14, 20, 14, 28],
    frozenRows: 2,
    merges: ['A1:I1'],
    rows: [
      {
        cells: [
          {
            value: `LOG ABSENSI APEL, RAPAT, PHBN & KEGIATAN — ${settings.puskesmas_name.toUpperCase()} (${monthLabel})`,
            style: 2,
          },
        ],
      },
      { cells: headers3.map((h) => ({ value: h, style: 4 })) },
      ...actRowsRes.results.map((r) => {
        const cat = String(r.category) as ActivityCategory;
        return {
          cells: [
            { value: String(r.event_date || '-'), style: 7 },
            { value: CATEGORY_NAMES[cat] || cat, style: 6 },
            { value: String(r.title || '-'), style: 6 },
            { value: String(r.nip_nik || '-'), style: 6 },
            { value: String(r.name || '-'), style: 6 },
            { value: String(r.status || '-'), style: 7 },
            { value: String(r.checked_in_at || '-'), style: 7 },
            {
              value:
                r.distance_m !== null && r.distance_m !== undefined
                  ? Number(r.distance_m)
                  : '-',
              style: 7,
            },
            { value: String(r.note || '-'), style: 6 },
          ],
        };
      }),
    ],
  };

  const sheets = [sheet1, sheet2, sheet3];

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n  ')}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets
      .map(
        (s, i) =>
          `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
      )
      .join('\n    ')}
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('\n  ')}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const zipEntries = [
    { path: '[Content_Types].xml', content: contentTypesXml },
    { path: '_rels/.rels', content: rootRelsXml },
    { path: 'xl/workbook.xml', content: workbookXml },
    { path: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { path: 'xl/styles.xml', content: buildStylesXml() },
    ...sheets.map((s, i) => ({
      path: `xl/worksheets/sheet${i + 1}.xml`,
      content: buildWorksheetXml(s),
    })),
  ];

  return buildZipArchive(zipEntries);
}

export async function generateEmployeeTemplateBytes(
  db: D1Database,
  withExistingData = false
): Promise<Uint8Array> {
  const settings = await getSettings(db);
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

  const sampleRows: Array<Array<CellValue>> = [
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

  let dataRows = sampleRows;
  if (withExistingData) {
    const usersRes = await db
      .prepare('SELECT * FROM users ORDER BY role ASC, name COLLATE NOCASE ASC')
      .all<Record<string, unknown>>();
    if (usersRes.results.length > 0) {
      dataRows = usersRes.results.map((u, idx) => [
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

  const sheet1: SheetSpec = {
    name: 'Data Pegawai',
    colWidths: [6, 34, 22, 18, 22, 22, 16, 12, 18, 28, 14, 14, 16],
    frozenRows: 1,
    merges: [],
    rows: [
      { cells: headers.map((h) => ({ value: h, style: 4 })) },
      ...dataRows.map((row) => ({
        cells: row.map((v, idx) => ({
          value: v,
          style: idx === 0 || (idx >= 10 && idx <= 12) ? 7 : 6,
        })),
      })),
    ],
  };

  const guideRows: Array<[string, string, string]> = [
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

  const sheet2: SheetSpec = {
    name: 'Petunjuk Pengisian',
    colWidths: [20, 18, 86],
    frozenRows: 1,
    merges: [],
    rows: [
      {
        cells: ['Nama Kolom', 'Wajib?', 'Aturan & Nilai yang Diperbolehkan'].map((h) => ({
          value: h,
          style: 5,
        })),
      },
      ...guideRows.map((gr) => ({
        cells: gr.map((v) => ({ value: v, style: 6 })),
      })),
    ],
  };

  const sheets = [sheet1, sheet2];

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n  ')}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets
      .map(
        (s, i) =>
          `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
      )
      .join('\n    ')}
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('\n  ')}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const zipEntries = [
    { path: '[Content_Types].xml', content: contentTypesXml },
    { path: '_rels/.rels', content: rootRelsXml },
    { path: 'xl/workbook.xml', content: workbookXml },
    { path: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { path: 'xl/styles.xml', content: buildStylesXml() },
    ...sheets.map((s, i) => ({
      path: `xl/worksheets/sheet${i + 1}.xml`,
      content: buildWorksheetXml(s),
    })),
  ];

  return buildZipArchive(zipEntries);
}

