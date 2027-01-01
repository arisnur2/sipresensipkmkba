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

export interface ServerClock {
  dateStr: string;
  timeStr: string;
  hmStr: string;
  year: number;
  month: number;
  day: number;
  weekday: number;
}

export interface DailyAttendance {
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
}

export interface ScheduleItem {
  id: number;
  category: ActivityCategory;
  title: string;
  description: string;
  event_date: string;
  start_time: string;
  end_time: string;
  location_name: string;
  require_gps: number;
  radius_meters: number;
  reminder_minutes: number;
  my_attendance_id: number | null;
  my_status: 'Hadir' | 'Izin' | 'Tugas Luar' | null;
  my_checked_in_at: string | null;
  my_distance_m: number | null;
  attendee_count: number;
}

export interface ReminderItem {
  id: string;
  type: 'daily_in' | 'daily_out' | ActivityCategory;
  title: string;
  schedule_time: string;
  location: string;
  urgency: 'active' | 'upcoming' | 'missed_warning';
  minutes_delta: number;
  completed: boolean;
  schedule_id?: number;
  message: string;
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

export interface TodayMonitorRow {
  user_id: number;
  nip_nik: string;
  name: string;
  jabatan: string;
  unit_poli: string;
  status_pegawai: string;
  jenis_karyawan: EmployeeCategory;
  lokasi_tugas: string;
  shift_type: ShiftType | null;
  check_in_time: string | null;
  check_out_time: string | null;
  check_in_status: DailyStatus | null;
  check_in_distance_m: number | null;
  check_in_note: string | null;
  check_out_note?: string | null;
}

export interface AttendanceActivityLogItem {
  id: number;
  schedule_id: number;
  schedule_title: string;
  category: ActivityCategory;
  location_name: string;
  user_id: number;
  nip_nik: string;
  name: string;
  unit_poli: string;
  status: 'Hadir' | 'Izin' | 'Tugas Luar';
  checked_in_at: string;
  distance_m: number | null;
  note: string | null;
}

export interface AttendanceByDateResponse {
  date: string;
  today: string;
  serverTime: string;
  isAdminView: boolean;
  dailyRows: TodayMonitorRow[];
  activityRows: AttendanceActivityLogItem[];
}

export const EMPLOYEE_CATEGORY_LABELS: Record<EmployeeCategory, string> = {
  induk: 'Puskesmas Induk',
  pustu_polindes: 'Pustu / Polindes Desa',
  rawat_inap: 'Rawat Inap (3 Shift)',
};

export const SHIFT_LABELS: Record<ShiftType, string> = {
  reguler: 'Reguler',
  pagi: 'Shift Pagi',
  sore: 'Shift Sore',
  malam: 'Shift Malam',
};

export const CATEGORY_META: Record<
  ActivityCategory,
  { label: string; shortLabel: string; description: string }
> = {
  apel: {
    label: 'Apel Pagi & Kesadaran',
    shortLabel: 'Apel',
    description: 'Apel pagi harian dan apel kesadaran nasional pegawai.',
  },
  rapat: {
    label: 'Rapat Koordinasi & Lokmin',
    shortLabel: 'Rapat',
    description: 'Lokakarya mini bulanan, rapat mutu, dan koordinasi program.',
  },
  phbn: {
    label: 'Peringatan Hari Besar Nasional',
    shortLabel: 'PHBN',
    description: 'Upacara Hari Kesehatan Nasional, HUT RI, dan hari nasional.',
  },
  kerja_bhakti: {
    label: 'Kerja Bhakti & PSN',
    shortLabel: 'Kerja Bhakti',
    description: 'Jumat bersih, penataan lingkungan, dan PSN 3M Plus.',
  },
  senam_pagi: {
    label: 'Senam Pagi Bersama',
    shortLabel: 'Senam Pagi',
    description: 'Senam kebugaran pegawai dan kelompok Prolanis.',
  },
  wisata: {
    label: 'Wisata & Kebersamaan',
    shortLabel: 'Wisata',
    description: 'Wisata keluarga, gathering, dan capacity building staf.',
  },
  lainnya: {
    label: 'Kegiatan Lainnya',
    shortLabel: 'Kegiatan Lain',
    description: 'Kegiatan khusus Puskesmas, penyuluhan, posyandu terpadu, atau acara lintas sektor.',
  },
};

export const MONTH_NAMES_ID = [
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
