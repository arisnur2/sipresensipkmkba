export interface D1Meta {
  changes: number;
  last_row_id: number;
  duration?: number;
}

export interface D1Result<T = unknown> {
  results: T[];
  success: boolean;
  meta: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  all<T = unknown>(): Promise<D1Result<T>>;
  run<T = unknown>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<Array<D1Result<T>>>;
}

export interface AssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  DB: D1Database;
  ASSETS: AssetsBinding;
  ADMIN_PASSCODE?: string;
  ADMIN_NIP?: string;
  SESSION_SECRET?: string;
}

export type UserRole = 'admin' | 'pegawai';

export type EmployeeCategory = 'induk' | 'pustu_polindes' | 'rawat_inap';

export type ShiftType = 'reguler' | 'pagi' | 'sore' | 'malam';

export type ActivityCategory =
  | 'apel'
  | 'rapat'
  | 'phbn'
  | 'kerja_bhakti'
  | 'senam_pagi'
  | 'wisata'
  | 'lainnya';

export type DailyStatus =
  | 'Tepat Waktu'
  | 'Terlambat'
  | 'Tugas Luar'
  | 'Izin'
  | 'Sakit';

export interface UserRow {
  id: number;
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
  password_hash: string | null;
  is_active: number;
  created_at: string;
}

export interface SafeUser {
  id: number;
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
  has_password: boolean;
  is_active: boolean;
  created_at: string;
}

export interface PuskesmasSettings {
  puskesmas_name: string;
  puskesmas_address: string;
  lat: number;
  lng: number;
  radius_meters: number;
  gps_verification_enabled: boolean;
  checkin_start: string;
  checkin_deadline: string;
  checkout_start: string;
  shift_pagi_start: string;
  shift_pagi_deadline: string;
  shift_pagi_end: string;
  shift_sore_start: string;
  shift_sore_deadline: string;
  shift_sore_end: string;
  shift_malam_start: string;
  shift_malam_deadline: string;
  shift_malam_end: string;
  reminder_minutes: number;
  workdays: number[];
}

export interface PustuLocation {
  id: number;
  name: string;
  lat: number;
  lng: number;
  radius_meters: number;
  employee_count?: number;
  created_at: string;
}

export interface ScheduleRow {
  id: number;
  category: ActivityCategory;
  title: string;
  description: string;
  event_date: string;
  start_time: string;
  end_time: string;
  location_name: string;
  require_gps: number;
  custom_lat: number | null;
  custom_lng: number | null;
  radius_meters: number;
  reminder_minutes: number;
  created_by: number | null;
  created_at: string;
}

export interface DailyAttendanceRow {
  id: number;
  user_id: number;
  attendance_date: string;
  shift_type: ShiftType;
  check_in_time: string | null;
  check_in_lat: number | null;
  check_in_lng: number | null;
  check_in_distance_m: number | null;
  check_in_accuracy_m: number | null;
  check_in_status: DailyStatus;
  check_in_note: string | null;
  check_out_time: string | null;
  check_out_lat: number | null;
  check_out_lng: number | null;
  check_out_distance_m: number | null;
  check_out_note: string | null;
  created_at: string;
}

export interface ActivityAttendanceRow {
  id: number;
  schedule_id: number;
  user_id: number;
  category: ActivityCategory;
  status: 'Hadir' | 'Izin' | 'Tugas Luar';
  checked_in_at: string;
  lat: number | null;
  lng: number | null;
  distance_m: number | null;
  accuracy_m: number | null;
  note: string | null;
}

export interface EmployeeMonthlyRecap {
  user_id: number;
  nip_nik: string;
  name: string;
  jabatan: string;
  unit_poli: string;
  status_pegawai: string;
  role: UserRole;
  jenis_karyawan: EmployeeCategory;
  lokasi_tugas: string;
  hari_kerja: number;
  hadir_harian: number;
  tepat_waktu: number;
  terlambat: number;
  tugas_luar: number;
  izin_sakit: number;
  total_jam_kerja: number;
  apel_hadir: number;
  rapat_hadir: number;
  phbn_hadir: number;
  kerja_bhakti_hadir: number;
  senam_pagi_hadir: number;
  wisata_hadir: number;
  lainnya_hadir: number;
  total_kegiatan_hadir: number;
  persentase_kehadiran: number;
}

export interface MonthlyRecapResponse {
  year: number;
  month: number;
  selected_date?: string | null;
  working_days_elapsed: number;
  total_working_days_in_month: number;
  employees: EmployeeMonthlyRecap[];
  daily_trend: Array<{
    date: string;
    day: number;
    tepat_waktu: number;
    terlambat: number;
    tugas_luar: number;
    izin_sakit: number;
  }>;
  category_breakdown: Array<{
    category: ActivityCategory;
    label: string;
    scheduled_count: number;
    attended_count: number;
  }>;
  totals: {
    total_employees: number;
    avg_attendance_pct: number;
    total_tepat_waktu: number;
    total_terlambat: number;
    total_izin_sakit: number;
    total_tugas_luar: number;
    total_activity_checkins: number;
  };
}

export interface TokenPayload {
  uid: number;
  nip: string;
  role: UserRole;
  exp: number;
}
