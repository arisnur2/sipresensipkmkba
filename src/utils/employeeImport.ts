import type { EmployeeCategory, UserRole } from '../types';

export interface ParsedEmployeeRow {
  rowNumber: number;
  nip_nik: string;
  name: string;
  jabatan: string;
  unit_poli: string;
  status_pegawai: string;
  role: UserRole;
  jenis_karyawan: EmployeeCategory;
  lokasi_tugas: string;
  lokasi_lat: number | null;
  lokasi_lng: number | null;
  lokasi_radius_m: number | null;
  password: string;
  errors: string[];
  warnings?: string[];
}

export interface ParsedEmployeeFile {
  rows: ParsedEmployeeRow[];
  validCount: number;
  errorCount: number;
}

const HEADER_ALIASES: Record<string, keyof Omit<ParsedEmployeeRow, 'rowNumber' | 'errors' | 'warnings'>> = {
  nip_nik: 'nip_nik',
  nipnik: 'nip_nik',
  nip: 'nip_nik',
  nik: 'nip_nik',
  'nip/nik': 'nip_nik',
  user_id: 'nip_nik',
  userid: 'nip_nik',
  id_pegawai: 'nip_nik',
  id_user: 'nip_nik',
  no_pegawai: 'nip_nik',
  kode_pegawai: 'nip_nik',
  'user_id/nip': 'nip_nik',
  'user_id/nip/nik': 'nip_nik',
  'nip/nik/user_id': 'nip_nik',
  name: 'name',
  nama: 'name',
  nama_pegawai: 'name',
  nama_lengkap: 'name',
  nama_staf: 'name',
  pegawai: 'name',
  jabatan: 'jabatan',
  jabatan_pegawai: 'jabatan',
  posisi: 'jabatan',
  unit_poli: 'unit_poli',
  unit: 'unit_poli',
  unit_kerja: 'unit_poli',
  ruangan: 'unit_poli',
  bagian: 'unit_poli',
  tempat_tugas: 'unit_poli',
  poli: 'unit_poli',
  'unit/poli': 'unit_poli',
  status_pegawai: 'status_pegawai',
  status: 'status_pegawai',
  status_kepegawaian: 'status_pegawai',
  role: 'role',
  level_akses: 'role',
  hak_akses: 'role',
  jenis_karyawan: 'jenis_karyawan',
  jenis: 'jenis_karyawan',
  kategori: 'jenis_karyawan',
  kategori_karyawan: 'jenis_karyawan',
  lokasi_tugas: 'lokasi_tugas',
  lokasi: 'lokasi_tugas',
  gedung_tugas: 'lokasi_tugas',
  nama_pustu_polindes: 'lokasi_tugas',
  lokasi_lat: 'lokasi_lat',
  lat: 'lokasi_lat',
  latitude: 'lokasi_lat',
  lokasi_lng: 'lokasi_lng',
  lng: 'lokasi_lng',
  lon: 'lokasi_lng',
  long: 'lokasi_lng',
  longitude: 'lokasi_lng',
  lokasi_radius_m: 'lokasi_radius_m',
  radius: 'lokasi_radius_m',
  radius_m: 'lokasi_radius_m',
  radius_gps: 'lokasi_radius_m',
  password: 'password',
  kata_sandi: 'password',
};

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*/g, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/[\s\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function normalizeCategory(raw: string): EmployeeCategory {
  const s = raw.trim().toLowerCase();
  if (s.includes('pustu') || s.includes('polindes') || s.includes('desa')) {
    return 'pustu_polindes';
  }
  if (s.includes('rawat') || s.includes('inap') || s.includes('shift') || s.includes('ugd') || s.includes('igd')) {
    return 'rawat_inap';
  }
  return 'induk';
}

function normalizeRole(raw: string): UserRole {
  return raw.trim().toLowerCase() === 'admin' ? 'admin' : 'pegawai';
}

function parseFlexibleNumber(raw: string): number | null {
  const clean = raw.trim().replace(',', '.');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : NaN;
}

function normalizeCellString(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function buildValidatedRows(matrix: string[][]): ParsedEmployeeFile {
  const nonEmptyRows = matrix.filter((r) => r.some((cell) => normalizeCellString(cell) !== ''));
  if (nonEmptyRows.length === 0) {
    return { rows: [], validCount: 0, errorCount: 0 };
  }

  // Locate header row (first row containing user_id / nip_nik / nip / nik or nama)
  let headerIdx = 0;
  for (let i = 0; i < Math.min(nonEmptyRows.length, 15); i++) {
    const mapped = nonEmptyRows[i].map((c) => HEADER_ALIASES[normalizeHeaderKey(c)]);
    if (mapped.includes('nip_nik') || mapped.includes('name')) {
      headerIdx = i;
      break;
    }
  }

  const headerCells = nonEmptyRows[headerIdx];
  const colMap = new Map<number, keyof Omit<ParsedEmployeeRow, 'rowNumber' | 'errors' | 'warnings'>>();
  headerCells.forEach((h, idx) => {
    const key = HEADER_ALIASES[normalizeHeaderKey(h)];
    if (key) colMap.set(idx, key);
  });

  if (!Array.from(colMap.values()).includes('nip_nik') || !Array.from(colMap.values()).includes('name')) {
    throw new Error(
      'Header dokumen tidak dikenali. Pastikan menggunakan format template resmi dengan kolom user_id / nip_nik dan name.'
    );
  }

  const parsedRows: ParsedEmployeeRow[] = [];

  for (let i = headerIdx + 1; i < nonEmptyRows.length; i++) {
    const rawRow = nonEmptyRows[i];
    const rowObj: Record<string, string> = {};
    colMap.forEach((field, colIdx) => {
      rowObj[field] = normalizeCellString(rawRow[colIdx]);
    });

    const nip = rowObj.nip_nik || '';
    const name = rowObj.name || '';
    const rawJabatan = rowObj.jabatan || '';
    const rawUnitPoli = rowObj.unit_poli || '';
    const statusPeg = rowObj.status_pegawai || 'PNS';
    const role = normalizeRole(rowObj.role || 'pegawai');
    const jenis = normalizeCategory(rowObj.jenis_karyawan || 'induk');
    const password = rowObj.password || '';

    const errors: string[] = [];
    const warnings: string[] = [];
    if (nip.length < 3 || nip.length > 32) {
      errors.push('User ID harus 3–32 karakter');
    }
    if (/e\+/i.test(nip)) {
      errors.push('User ID terbaca notasi ilmiah (ubah format sel ke Text)');
    }
    if (name.length < 3) {
      errors.push('Nama minimal 3 karakter');
    }
    const jabatan = rawJabatan || 'Pegawai Puskesmas';
    if (!rawJabatan) {
      warnings.push('Jabatan diisi default');
    }
    if (password !== '' && password.length < 6) {
      errors.push('Password minimal 6 karakter');
    }

    let lokasiTugas = rowObj.lokasi_tugas || '';
    let unitPoli = rawUnitPoli;
    let lokasiLat: number | null = null;
    let lokasiLng: number | null = null;
    let lokasiRadius: number | null = null;

    if (jenis === 'pustu_polindes') {
      if (!lokasiTugas) lokasiTugas = unitPoli || 'Pustu / Polindes Desa';
      if (!unitPoli) {
        unitPoli = lokasiTugas;
        warnings.push('Unit diisi dari lokasi tugas');
      }
      const parsedLat = parseFlexibleNumber(rowObj.lokasi_lat || '');
      const parsedLng = parseFlexibleNumber(rowObj.lokasi_lng || '');
      if (
        parsedLat === null ||
        parsedLng === null ||
        Number.isNaN(parsedLat) ||
        Number.isNaN(parsedLng) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        parsedLng < -180 ||
        parsedLng > 180
      ) {
        errors.push('Pustu/Polindes wajib memiliki Latitude & Longitude valid');
      } else {
        lokasiLat = parsedLat;
        lokasiLng = parsedLng;
      }
      const parsedRad = parseFlexibleNumber(rowObj.lokasi_radius_m || '');
      lokasiRadius =
        parsedRad !== null && !Number.isNaN(parsedRad)
          ? Math.max(25, Math.min(10000, Math.round(parsedRad)))
          : 150;
    } else {
      lokasiTugas = 'UPT Puskesmas Kebonagung';
      if (!unitPoli) {
        unitPoli = 'UPT Puskesmas Kebonagung';
        warnings.push('Unit diisi default');
      }
    }

    parsedRows.push({
      rowNumber: i + 1,
      nip_nik: nip,
      name,
      jabatan,
      unit_poli: unitPoli,
      status_pegawai: statusPeg,
      role,
      jenis_karyawan: jenis,
      lokasi_tugas: lokasiTugas,
      lokasi_lat: lokasiLat,
      lokasi_lng: lokasiLng,
      lokasi_radius_m: lokasiRadius,
      password,
      errors,
      warnings,
    });
  }

  const validCount = parsedRows.filter((r) => r.errors.length === 0).length;
  return {
    rows: parsedRows,
    validCount,
    errorCount: parsedRows.length - validCount,
  };
}

function parseCsvMatrix(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const firstLine = cleanText.split(/\r?\n/, 1)[0] || '';
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter =
    tabCount > semiCount && tabCount > commaCount
      ? '\t'
      : semiCount > commaCount
        ? ';'
        : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Browser tidak mendukung pembacaan kompresi ZIP (.xlsx). Gunakan format CSV.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const readPromise = new Response(ds.readable).arrayBuffer();
  const writePromise = (async () => {
    const writer = ds.writable.getWriter();
    await writer.write(compressed as BufferSource);
    await writer.close();
  })();
  const [buf] = await Promise.all([readPromise, writePromise]);
  return new Uint8Array(buf);
}

async function unzipXlsxEntries(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8');

  // Locate End of Central Directory (0x06054b50) scanning backwards
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65558);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('File bukan arsip Excel (.xlsx) yang valid.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const files = new Map<string, string>();

  for (let i = 0; i < totalEntries; i++) {
    if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const fileName = decoder
      .decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen))
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    cdOffset += 46 + nameLen + extraLen + commentLen;

    const lowerName = fileName.toLowerCase();
    if (!lowerName.endsWith('.xml') && !lowerName.endsWith('.rels')) {
      continue;
    }

    if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }
    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    let inflated: Uint8Array;
    if (method === 0) {
      inflated = rawSlice;
    } else if (method === 8) {
      inflated = await inflateRawBytes(rawSlice);
    } else {
      continue;
    }

    files.set(fileName, decoder.decode(inflated));
  }

  return files;
}

function getZipEntry(files: Map<string, string>, path: string): string | undefined {
  const direct = files.get(path);
  if (direct !== undefined) return direct;
  const lowerTarget = path.toLowerCase();
  for (const [k, v] of files.entries()) {
    if (k.toLowerCase() === lowerTarget) return v;
  }
  return undefined;
}

function getElementsByLocalName(parent: Document | Element, localName: string): Element[] {
  if (typeof parent.getElementsByTagNameNS === 'function') {
    const nsNodes = parent.getElementsByTagNameNS('*', localName);
    if (nsNodes.length > 0) return Array.from(nsNodes);
  }
  return Array.from(parent.getElementsByTagName(localName));
}

function colLettersToZeroIndex(ref: string): number {
  const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function extractCleanText(parent: Element): string {
  const tList = getElementsByLocalName(parent, 't');
  return tList
    .filter((t) => {
      let cur: Element | null = t.parentElement;
      while (cur && cur !== parent) {
        if ((cur.localName || cur.tagName).toLowerCase() === 'rph') return false;
        cur = cur.parentElement;
      }
      return true;
    })
    .map((t) => t.textContent || '')
    .join('');
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const siList = getElementsByLocalName(doc, 'si');
  return siList.map((si) => extractCleanText(si));
}

function resolveFirstSheetPath(files: Map<string, string>): string {
  const workbookXml = getZipEntry(files, 'xl/workbook.xml');
  const relsXml = getZipEntry(files, 'xl/_rels/workbook.xml.rels');
  if (workbookXml && relsXml) {
    const wbDoc = new DOMParser().parseFromString(workbookXml, 'application/xml');
    const relDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
    const firstSheet = getElementsByLocalName(wbDoc, 'sheet')[0];
    const rId =
      firstSheet?.getAttribute('r:id') ||
      firstSheet?.getAttributeNS?.(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        'id'
      ) ||
      firstSheet?.getAttribute('id');
    if (rId) {
      const rels = getElementsByLocalName(relDoc, 'Relationship');
      const matched = rels.find((el) => el.getAttribute('Id') === rId);
      const target = matched?.getAttribute('Target');
      if (target) {
        const cleanTarget = target.replace(/\\/g, '/').replace(/^(\.\.\/|\/)+/, '');
        return cleanTarget.startsWith('xl/') ? cleanTarget : `xl/${cleanTarget}`;
      }
    }
  }
  if (getZipEntry(files, 'xl/worksheets/sheet1.xml')) {
    return 'xl/worksheets/sheet1.xml';
  }
  for (const key of files.keys()) {
    if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(key)) {
      return key;
    }
  }
  return 'xl/worksheets/sheet1.xml';
}

function parseWorksheetMatrix(sheetXml: string, sharedStrings: string[]): string[][] {
  const doc = new DOMParser().parseFromString(sheetXml, 'application/xml');
  const rowEls = getElementsByLocalName(doc, 'row');
  const matrix: string[][] = [];

  for (const rowEl of rowEls) {
    const rowArr: string[] = [];
    const cellEls = getElementsByLocalName(rowEl, 'c');
    let fallbackCol = 0;

    for (const c of cellEls) {
      const ref = c.getAttribute('r') || '';
      const colIdx = ref ? colLettersToZeroIndex(ref) : fallbackCol;
      fallbackCol = colIdx + 1;

      const type = c.getAttribute('t') || 'n';
      let value = '';

      if (type === 'inlineStr') {
        value = extractCleanText(c);
      } else {
        const vEl = getElementsByLocalName(c, 'v')[0];
        const rawVal = vEl?.textContent || '';
        if (type === 's') {
          const ssIdx = Number(rawVal);
          value = Number.isInteger(ssIdx) && sharedStrings[ssIdx] !== undefined ? sharedStrings[ssIdx] : rawVal;
        } else if (type === 'b') {
          value = rawVal === '1' ? 'TRUE' : 'FALSE';
        } else {
          value = rawVal;
        }
      }

      rowArr[colIdx] = value;
    }

    for (let k = 0; k < rowArr.length; k++) {
      if (rowArr[k] === undefined) rowArr[k] = '';
    }
    matrix.push(rowArr);
  }

  return matrix;
}

export async function parseEmployeeUploadFile(file: File): Promise<ParsedEmployeeFile> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    const text = await file.text();
    const matrix = parseCsvMatrix(text);
    return buildValidatedRows(matrix);
  }

  if (lower.endsWith('.xls')) {
    throw new Error(
      'Format Excel lama (.xls) tidak didukung. Buka file di Excel lalu pilih Save As → Excel Workbook (.xlsx) atau CSV (.csv).'
    );
  }

  if (lower.endsWith('.xlsx')) {
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 4));
    if (head.length === 4 && head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) {
      throw new Error(
        'Isi file berformat Excel lama (.xls). Buka file di Excel lalu simpan ulang sebagai .xlsx (Excel Workbook) atau .csv.'
      );
    }
    const entries = await unzipXlsxEntries(buf);
    const sharedStrings = parseSharedStrings(getZipEntry(entries, 'xl/sharedStrings.xml'));
    const primaryPath = resolveFirstSheetPath(entries);
    const allSheetPaths = Array.from(entries.keys())
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const candidatePaths = [
      primaryPath,
      ...allSheetPaths.filter((p) => p.toLowerCase() !== primaryPath.toLowerCase()),
    ];

    let lastHeaderError: Error | null = null;
    for (const path of candidatePaths) {
      const sheetXml = getZipEntry(entries, path);
      if (!sheetXml) continue;
      const matrix = parseWorksheetMatrix(sheetXml, sharedStrings);
      try {
        const parsed = buildValidatedRows(matrix);
        if (parsed.rows.length > 0 || candidatePaths.length === 1) {
          return parsed;
        }
      } catch (err) {
        lastHeaderError = err instanceof Error ? err : new Error(String(err));
      }
    }

    if (lastHeaderError) {
      throw lastHeaderError;
    }
    throw new Error('Sheet berisi data pegawai tidak ditemukan di dalam file Excel (.xlsx).');
  }

  throw new Error('Format file harus .xlsx (Excel), .csv, atau .tsv.');
}
