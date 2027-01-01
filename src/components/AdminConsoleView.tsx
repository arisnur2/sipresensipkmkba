import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BedDouble,
  Briefcase,
  CalendarPlus,
  Compass,
  Download,
  FileSpreadsheet,
  FileText,
  HeartPulse,
  KeyRound,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import {
  apiFetch,
  downloadEmployeeTemplateExcel,
  formatDateId,
  getBrowserGps,
} from '../api';
import {
  parseEmployeeUploadFile,
  type ParsedEmployeeFile,
} from '../utils/employeeImport';
import {
  CATEGORY_META,
  EMPLOYEE_CATEGORY_LABELS,
  SHIFT_LABELS,
  type ActivityCategory,
  type EmployeeCategory,
  type PuskesmasSettings,
  type PustuLocation,
  type SafeUser,
  type ScheduleItem,
  type TodayMonitorRow,
} from '../types';

interface AdminConsoleViewProps {
  currentUser: SafeUser;
  settings: PuskesmasSettings;
  todayDate: string;
  initialSubTab?: 'monitor' | 'schedules' | 'users' | 'settings';
  onSettingsChanged: (next: PuskesmasSettings) => void;
  onDataChanged: () => void;
}

const AGENDA_PRESETS: Record<
  ActivityCategory,
  {
    titleHint: string;
    locationHint: string;
    startTime: string;
    endTime: string;
    requireGps: boolean;
    reminderMin: number;
  }
> = {
  apel: {
    titleHint: 'Apel Pagi Pegawai Puskesmas Kebonagung',
    locationHint: 'Halaman Depan UPT Puskesmas Kebonagung',
    startTime: '07:15',
    endTime: '07:45',
    requireGps: true,
    reminderMin: 15,
  },
  rapat: {
    titleHint: 'Rapat Koordinasi / Lokakarya Mini Bulanan',
    locationHint: 'Aula Pertemuan Lt. 2 Puskesmas Kebonagung',
    startTime: '13:00',
    endTime: '15:00',
    requireGps: true,
    reminderMin: 30,
  },
  phbn: {
    titleHint: 'Upacara Peringatan Hari Besar Nasional',
    locationHint: 'Halaman Kecamatan Kebonagung / Puskesmas',
    startTime: '07:00',
    endTime: '08:30',
    requireGps: true,
    reminderMin: 30,
  },
  kerja_bhakti: {
    titleHint: 'Kerja Bhakti Jumat Bersih & PSN 3M Plus',
    locationHint: 'Lingkungan UPT Puskesmas Kebonagung',
    startTime: '07:30',
    endTime: '09:00',
    requireGps: true,
    reminderMin: 15,
  },
  senam_pagi: {
    titleHint: 'Senam Pagi Sehat Bersama & Prolanis',
    locationHint: 'Lapangan Parkir Puskesmas Kebonagung',
    startTime: '06:45',
    endTime: '07:30',
    requireGps: true,
    reminderMin: 15,
  },
  wisata: {
    titleHint: 'Wisata Keluarga & Capacity Building Puskesmas',
    locationHint: 'Kawasan Wisata Pacitan',
    startTime: '07:00',
    endTime: '16:00',
    requireGps: false,
    reminderMin: 60,
  },
  lainnya: {
    titleHint: 'Kegiatan Khusus / Penyuluhan Lintas Program',
    locationHint: 'UPT Puskesmas Kebonagung / Wilayah Kerja',
    startTime: '08:00',
    endTime: '11:00',
    requireGps: false,
    reminderMin: 30,
  },
};

export const AdminConsoleView: React.FC<AdminConsoleViewProps> = ({
  currentUser,
  settings,
  todayDate,
  initialSubTab = 'monitor',
  onSettingsChanged,
  onDataChanged,
}) => {
  const [subTab, setSubTab] = useState<'monitor' | 'schedules' | 'users' | 'settings'>(
    initialSubTab
  );

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Monitor state
  const [monitorRows, setMonitorRows] = useState<TodayMonitorRow[]>([]);
  const [monitorDate, setMonitorDate] = useState(todayDate);
  const [loadingMonitor, setLoadingMonitor] = useState(false);
  const [monitorFilter, setMonitorFilter] = useState<
    | 'all'
    | 'rawat_inap'
    | 'tugas_luar'
    | 'izin'
    | 'sakit'
    | 'on_time'
    | 'late'
    | 'absent'
  >('all');

  // Schedules state
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [editingSchedId, setEditingSchedId] = useState<number | null>(null);
  const [schedCat, setSchedCat] = useState<ActivityCategory>('apel');
  const [schedTitle, setSchedTitle] = useState('');
  const [schedDesc, setSchedDesc] = useState('');
  const [schedDate, setSchedDate] = useState(todayDate);
  const [schedStart, setSchedStart] = useState('07:15');
  const [schedEnd, setSchedEnd] = useState('07:45');
  const [schedLocation, setSchedLocation] = useState(
    'Halaman Depan UPT Puskesmas Kebonagung'
  );
  const [schedRequireGps, setSchedRequireGps] = useState(true);
  const [schedRadius, setSchedRadius] = useState(settings.radius_meters);
  const [schedReminder, setSchedReminder] = useState(settings.reminder_minutes);
  const [schedMsg, setSchedMsg] = useState<string | null>(null);
  const [schedFilter, setSchedFilter] = useState<'all' | ActivityCategory>('all');

  // Users state
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [newNip, setNewNip] = useState('');
  const [newName, setNewName] = useState('');
  const [newJabatan, setNewJabatan] = useState('');
  const [newUnit, setNewUnit] = useState('Poli Umum');
  const [newStatusPeg, setNewStatusPeg] = useState('PNS');
  const [newRole, setNewRole] = useState<'pegawai' | 'admin'>('pegawai');
  const [newJenis, setNewJenis] = useState<EmployeeCategory>('induk');
  const [newLokasiTugas, setNewLokasiTugas] = useState('');
  const [newLokasiLat, setNewLokasiLat] = useState('');
  const [newLokasiLng, setNewLokasiLng] = useState('');
  const [newLokasiRadius, setNewLokasiRadius] = useState('100');
  const [newPassword, setNewPassword] = useState('');
  const [userMsg, setUserMsg] = useState<string | null>(null);

  // Reset password inline target
  const [resetTarget, setResetTarget] = useState<SafeUser | null>(null);
  const [resetPassValue, setResetPassValue] = useState('');

  // Edit biodata, category & location inline target
  const [editLocTarget, setEditLocTarget] = useState<SafeUser | null>(null);
  const [editNip, setEditNip] = useState('');
  const [editName, setEditName] = useState('');
  const [editJabatan, setEditJabatan] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editStatusPeg, setEditStatusPeg] = useState('PNS');
  const [editRole, setEditRole] = useState<'pegawai' | 'admin'>('pegawai');
  const [editJenis, setEditJenis] = useState<EmployeeCategory>('induk');
  const [editLokasiTugas, setEditLokasiTugas] = useState('');
  const [editLokasiLat, setEditLokasiLat] = useState('');
  const [editLokasiLng, setEditLokasiLng] = useState('');
  const [editLokasiRadius, setEditLokasiRadius] = useState('100');
  const [editSaving, setEditSaving] = useState(false);

  // Bulk Excel/CSV download & upload state
  const bulkInputRef = useRef<HTMLInputElement | null>(null);
  const bulkPreviewRef = useRef<HTMLDivElement | null>(null);
  const userTableRef = useRef<HTMLDivElement | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [recentUploadNips, setRecentUploadNips] = useState<Set<string>>(() => new Set());
  const [bulkFileName, setBulkFileName] = useState('');
  const [bulkParsed, setBulkParsed] = useState<ParsedEmployeeFile | null>(null);
  const [bulkMode, setBulkMode] = useState<'upsert' | 'skip_existing'>('upsert');
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [bulkReading, setBulkReading] = useState(false);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkMsg, setBulkMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const existingNipSet = useMemo(
    () => new Set(users.map((u) => u.nip_nik.replace(/\s+/g, '').toLowerCase())),
    [users]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.nip_nik.toLowerCase().includes(q) ||
        u.jabatan.toLowerCase().includes(q) ||
        u.unit_poli.toLowerCase().includes(q) ||
        u.lokasi_tugas.toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const bulkPreview = useMemo(() => {
    if (!bulkParsed) return null;
    const seen = new Set<string>();
    let newCount = 0;
    let existingCount = 0;
    let duplicateInFile = 0;
    const rowStatuses = bulkParsed.rows.map((r) => {
      if (r.errors.length > 0) return 'error' as const;
      const normKey = r.nip_nik.replace(/\s+/g, '').toLowerCase();
      if (seen.has(normKey)) {
        duplicateInFile++;
        return 'duplicate' as const;
      }
      seen.add(normKey);
      if (existingNipSet.has(normKey)) {
        existingCount++;
        return 'existing' as const;
      }
      newCount++;
      return 'new' as const;
    });
    return { newCount, existingCount, duplicateInFile, rowStatuses };
  }, [bulkParsed, existingNipSet]);

  // Settings form
  const [formSettings, setFormSettings] = useState<PuskesmasSettings>(settings);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Pustu / Polindes GPS registry state
  const [pustuLocations, setPustuLocations] = useState<PustuLocation[]>([]);
  const [loadingPustu, setLoadingPustu] = useState(false);
  const [editingPustuId, setEditingPustuId] = useState<number | null>(null);
  const [pustuName, setPustuName] = useState('');
  const [pustuLat, setPustuLat] = useState('');
  const [pustuLng, setPustuLng] = useState('');
  const [pustuRadius, setPustuRadius] = useState('150');
  const [pustuSyncEmployees, setPustuSyncEmployees] = useState(true);
  const [savingPustu, setSavingPustu] = useState(false);
  const [pustuMsg, setPustuMsg] = useState<string | null>(null);
  const [pustuError, setPustuError] = useState<string | null>(null);
  const [confirmDeletePustuId, setConfirmDeletePustuId] = useState<number | null>(null);

  useEffect(() => {
    setFormSettings(settings);
  }, [settings]);

  const loadMonitor = useCallback(async () => {
    setLoadingMonitor(true);
    try {
      const res = await apiFetch<{ date: string; rows: TodayMonitorRow[] }>(
        '/api/attendance/today-all'
      );
      setMonitorRows(res.rows);
      setMonitorDate(res.date);
    } finally {
      setLoadingMonitor(false);
    }
  }, []);

  const loadSchedules = useCallback(async () => {
    const res = await apiFetch<{ schedules: ScheduleItem[] }>('/api/schedules');
    setSchedules(res.schedules);
  }, []);

  const loadUsers = useCallback(async () => {
    const res = await apiFetch<{ users: SafeUser[] }>('/api/users');
    setUsers(res.users);
  }, []);

  const loadPustuLocations = useCallback(async () => {
    setLoadingPustu(true);
    try {
      const res = await apiFetch<{ locations: PustuLocation[] }>('/api/pustu-locations');
      setPustuLocations(res.locations);
    } catch {
      // Keep current list on transient failure
    } finally {
      setLoadingPustu(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'monitor') loadMonitor();
    else if (subTab === 'schedules') loadSchedules();
    else if (subTab === 'users') {
      loadUsers();
      loadPustuLocations();
    } else if (subTab === 'settings') {
      loadPustuLocations();
    }
  }, [subTab, loadMonitor, loadSchedules, loadUsers, loadPustuLocations]);

  const resetPustuForm = () => {
    setEditingPustuId(null);
    setPustuName('');
    setPustuLat('');
    setPustuLng('');
    setPustuRadius('150');
    setPustuSyncEmployees(true);
  };

  const handleUseCurrentGpsForPustu = async () => {
    setPustuError(null);
    setPustuMsg(null);
    try {
      const pos = await getBrowserGps();
      setPustuLat(pos.lat.toFixed(6));
      setPustuLng(pos.lng.toFixed(6));
      setPustuMsg(
        `Koordinat GPS perangkat berhasil disalin (akurasi ±${Math.round(pos.accuracy)} m).`
      );
    } catch (err) {
      setPustuError(
        err instanceof Error ? err.message : 'Gagal mengambil koordinat GPS perangkat.'
      );
    }
  };

  const handleEditPustuLocation = (loc: PustuLocation) => {
    setEditingPustuId(loc.id);
    setPustuName(loc.name);
    setPustuLat(String(loc.lat));
    setPustuLng(String(loc.lng));
    setPustuRadius(String(loc.radius_meters));
    setPustuSyncEmployees(true);
    setPustuMsg(null);
    setPustuError(null);
    setConfirmDeletePustuId(null);
  };

  const handleSavePustuLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPustu(true);
    setPustuMsg(null);
    setPustuError(null);
    try {
      const payload = {
        name: pustuName.trim(),
        lat: Number(pustuLat),
        lng: Number(pustuLng),
        radius_meters: Math.max(25, Math.min(10000, Math.round(Number(pustuRadius) || 150))),
        sync_employees: pustuSyncEmployees,
      };
      if (editingPustuId !== null) {
        const res = await apiFetch<{ location: PustuLocation; synced_count: number }>(
          `/api/pustu-locations/${editingPustuId}`,
          { method: 'PUT', body: JSON.stringify(payload) }
        );
        setPustuMsg(
          `Lokasi "${res.location.name}" berhasil diperbarui` +
            (res.synced_count > 0
              ? ` dan disinkronkan ke ${res.synced_count} pegawai.`
              : '.')
        );
      } else {
        const res = await apiFetch<{ location: PustuLocation; synced_count: number }>(
          '/api/pustu-locations',
          { method: 'POST', body: JSON.stringify(payload) }
        );
        setPustuMsg(
          `Lokasi "${res.location.name}" berhasil ditambahkan` +
            (res.synced_count > 0
              ? ` dan disinkronkan ke ${res.synced_count} pegawai.`
              : '.')
        );
      }
      resetPustuForm();
      await loadPustuLocations();
      if (pustuSyncEmployees) {
        onDataChanged();
      }
    } catch (err) {
      setPustuError(
        err instanceof Error ? err.message : 'Gagal menyimpan lokasi Pustu / Polindes.'
      );
    } finally {
      setSavingPustu(false);
    }
  };

  const handleDeletePustuLocation = async (id: number) => {
    setPustuMsg(null);
    setPustuError(null);
    try {
      await apiFetch(`/api/pustu-locations/${id}`, { method: 'DELETE' });
      if (editingPustuId === id) resetPustuForm();
      setConfirmDeletePustuId(null);
      setPustuMsg('Lokasi Pustu / Polindes berhasil dihapus dari daftar.');
      await loadPustuLocations();
    } catch (err) {
      setPustuError(
        err instanceof Error ? err.message : 'Gagal menghapus lokasi Pustu / Polindes.'
      );
    }
  };

  const applyCategoryPreset = (cat: ActivityCategory) => {
    setSchedCat(cat);
    if (editingSchedId === null) {
      const preset = AGENDA_PRESETS[cat];
      setSchedStart(preset.startTime);
      setSchedEnd(preset.endTime);
      setSchedLocation(preset.locationHint);
      setSchedRequireGps(preset.requireGps);
      setSchedReminder(preset.reminderMin);
    }
  };

  const startEditSchedule = (sc: ScheduleItem) => {
    setEditingSchedId(sc.id);
    setSchedCat(sc.category);
    setSchedTitle(sc.title);
    setSchedDesc(sc.description || '');
    setSchedDate(sc.event_date);
    setSchedStart(sc.start_time);
    setSchedEnd(sc.end_time);
    setSchedLocation(sc.location_name);
    setSchedRequireGps(sc.require_gps === 1);
    setSchedRadius(sc.radius_meters);
    setSchedReminder(sc.reminder_minutes);
    setSchedMsg(null);
  };

  const cancelEditSchedule = () => {
    setEditingSchedId(null);
    setSchedTitle('');
    setSchedDesc('');
    setSchedDate(todayDate);
    applyCategoryPreset(schedCat);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSchedMsg(null);
    try {
      const payload = {
        category: schedCat,
        title: schedTitle,
        description: schedDesc,
        event_date: schedDate,
        start_time: schedStart,
        end_time: schedEnd,
        location_name: schedLocation,
        require_gps: schedRequireGps,
        radius_meters: schedRadius,
        reminder_minutes: schedReminder,
      };

      if (editingSchedId !== null) {
        await apiFetch(`/api/schedules/${editingSchedId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setSchedMsg('Perubahan agenda kegiatan berhasil disimpan.');
        setEditingSchedId(null);
      } else {
        await apiFetch('/api/schedules', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSchedMsg(
          'Agenda kegiatan baru dan pengingat otomatis berhasil ditambahkan. Pegawai dapat langsung absen melalui beranda maupun dashboard.'
        );
      }

      setSchedTitle('');
      setSchedDesc('');
      await loadSchedules();
      onDataChanged();
    } catch (err) {
      setSchedMsg(err instanceof Error ? err.message : 'Gagal menyimpan jadwal.');
    }
  };

  const handleDeleteSchedule = async (id: number) => {
    await apiFetch(`/api/schedules/${id}`, { method: 'DELETE' });
    if (editingSchedId === id) {
      cancelEditSchedule();
    }
    await loadSchedules();
    onDataChanged();
  };

  const filteredSchedules = useMemo(() => {
    if (schedFilter === 'all') return schedules;
    return schedules.filter((s) => s.category === schedFilter);
  }, [schedules, schedFilter]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserMsg(null);
    try {
      const payload: Record<string, unknown> = {
        nip_nik: newNip,
        name: newName,
        jabatan: newJabatan,
        unit_poli: newUnit,
        status_pegawai: newStatusPeg,
        role: newRole,
        jenis_karyawan: newJenis,
        password: newPassword,
      };
      if (newJenis === 'pustu_polindes') {
        payload.lokasi_tugas = newLokasiTugas.trim();
        payload.lokasi_lat = newLokasiLat === '' ? null : Number(newLokasiLat);
        payload.lokasi_lng = newLokasiLng === '' ? null : Number(newLokasiLng);
        payload.lokasi_radius_m = newLokasiRadius === '' ? 100 : Number(newLokasiRadius);
      }

      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setNewNip('');
      setNewName('');
      setNewJabatan('');
      setNewPassword('');
      setNewJenis('induk');
      setNewLokasiTugas('');
      setNewLokasiLat('');
      setNewLokasiLng('');
      setNewLokasiRadius('100');
      setUserMsg('Akun pegawai baru berhasil dibuat dan siap digunakan absen.');
      await loadUsers();
      onDataChanged();
    } catch (err) {
      setUserMsg(err instanceof Error ? err.message : 'Gagal menambah pegawai.');
    }
  };

  const handleUseCurrentGpsForNewUser = async () => {
    setUserMsg(null);
    try {
      const pos = await getBrowserGps();
      setNewLokasiLat(pos.lat.toFixed(6));
      setNewLokasiLng(pos.lng.toFixed(6));
      setUserMsg('Koordinat GPS saat ini berhasil disalin ke form pegawai baru.');
    } catch (err) {
      setUserMsg(err instanceof Error ? err.message : 'Gagal membaca GPS.');
    }
  };

  const openEditBiodata = (u: SafeUser) => {
    setResetTarget(null);
    setEditLocTarget(u);
    setEditNip(u.nip_nik);
    setEditName(u.name);
    setEditJabatan(u.jabatan);
    setEditUnit(u.unit_poli);
    setEditStatusPeg(u.status_pegawai || 'PNS');
    setEditRole(u.role);
    setEditJenis(u.jenis_karyawan);
    setEditLokasiTugas(
      u.jenis_karyawan === 'pustu_polindes'
        ? u.lokasi_tugas
        : ''
    );
    setEditLokasiLat(u.lokasi_lat !== null ? String(u.lokasi_lat) : '');
    setEditLokasiLng(u.lokasi_lng !== null ? String(u.lokasi_lng) : '');
    setEditLokasiRadius(u.lokasi_radius_m ? String(u.lokasi_radius_m) : '150');
    setUserMsg(null);
  };

  const handleUseCurrentGpsForEditUser = async () => {
    setUserMsg(null);
    try {
      const pos = await getBrowserGps();
      setEditLokasiLat(pos.lat.toFixed(6));
      setEditLokasiLng(pos.lng.toFixed(6));
      setUserMsg('Koordinat GPS saat ini berhasil disalin ke lokasi Pustu/Polindes.');
    } catch (err) {
      setUserMsg(err instanceof Error ? err.message : 'Gagal membaca GPS.');
    }
  };

  const handleSaveUserBiodata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editLocTarget) return;
    setUserMsg(null);
    setEditSaving(true);
    try {
      const payload: Record<string, unknown> = {
        nip_nik: editNip.trim(),
        name: editName.trim(),
        jabatan: editJabatan.trim(),
        unit_poli: editUnit.trim(),
        status_pegawai: editStatusPeg.trim() || 'PNS',
        role: editLocTarget.id === currentUser.id ? editLocTarget.role : editRole,
        jenis_karyawan: editJenis,
      };
      if (editJenis === 'pustu_polindes') {
        payload.lokasi_tugas = editLokasiTugas.trim();
        payload.lokasi_lat = editLokasiLat === '' ? null : Number(editLokasiLat);
        payload.lokasi_lng = editLokasiLng === '' ? null : Number(editLokasiLng);
        payload.lokasi_radius_m =
          editLokasiRadius === '' ? 150 : Number(editLokasiRadius);
      } else {
        payload.lokasi_tugas = settings.puskesmas_name;
        payload.lokasi_lat = null;
        payload.lokasi_lng = null;
        payload.lokasi_radius_m = null;
      }

      await apiFetch(`/api/users/${editLocTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setUserMsg(
        `Biodata dan lokasi tugas untuk ${editName.trim() || editLocTarget.name} berhasil diperbarui.`
      );
      setEditLocTarget(null);
      await loadUsers();
      onDataChanged();
    } catch (err) {
      setUserMsg(
        err instanceof Error ? err.message : 'Gagal memperbarui biodata pegawai.'
      );
    } finally {
      setEditSaving(false);
    }
  };

  const handleDownloadEmployeeFormat = async (withData: boolean) => {
    setBulkMsg(null);
    setBulkDownloading(true);
    try {
      await downloadEmployeeTemplateExcel(withData);
      setBulkMsg({
        type: 'success',
        text: withData
          ? 'File data seluruh pegawai (.xlsx) berhasil diunduh.'
          : 'Format template dokumen pegawai (.xlsx) berhasil diunduh.',
      });
    } catch (err) {
      setBulkMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunduh format dokumen.',
      });
    } finally {
      setBulkDownloading(false);
    }
  };

  const handleBulkFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setBulkMsg(null);
    if (!file) return;
    setBulkReading(true);
    try {
      const parsed = await parseEmployeeUploadFile(file);
      if (parsed.rows.length === 0) {
        setBulkParsed(null);
        setBulkFileName('');
        setBulkMsg({
          type: 'error',
          text: 'Dokumen kosong atau tidak berisi baris data pegawai.',
        });
        return;
      }
      setBulkFileName(file.name);
      setBulkParsed(parsed);
      setTimeout(() => {
        bulkPreviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    } catch (err) {
      setBulkParsed(null);
      setBulkFileName('');
      setBulkMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membaca file dokumen.',
      });
    } finally {
      setBulkReading(false);
      if (bulkInputRef.current) {
        bulkInputRef.current.value = '';
      }
    }
  };

  const handleClearBulk = () => {
    setBulkFileName('');
    setBulkParsed(null);
    setBulkMsg(null);
    if (bulkInputRef.current) {
      bulkInputRef.current.value = '';
    }
  };

  const handleBulkUploadSubmit = async () => {
    if (!bulkParsed) return;
    const validRows = bulkParsed.rows.filter((r) => r.errors.length === 0);
    if (validRows.length === 0) {
      setBulkMsg({
        type: 'error',
        text: 'Tidak ada baris valid untuk diunggah. Periksa kembali kolom wajib.',
      });
      return;
    }

    setBulkUploading(true);
    setBulkMsg(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        inserted: number;
        updated: number;
        skipped: number;
        failed: Array<{ rowNumber: number; nip_nik: string; error: string }>;
        message: string;
      }>('/api/users/bulk', {
        method: 'POST',
        body: JSON.stringify({
          mode: bulkMode,
          rows: validRows.map((r) => ({
            rowNumber: r.rowNumber,
            nip_nik: r.nip_nik,
            name: r.name,
            jabatan: r.jabatan,
            unit_poli: r.unit_poli,
            status_pegawai: r.status_pegawai,
            role: r.role,
            jenis_karyawan: r.jenis_karyawan,
            lokasi_tugas: r.lokasi_tugas,
            lokasi_lat: r.lokasi_lat,
            lokasi_lng: r.lokasi_lng,
            lokasi_radius_m: r.lokasi_radius_m,
            password: r.password,
          })),
        }),
      });
      const detail =
        res.failed.length > 0
          ? ` (${res.failed.slice(0, 3).map((f) => `Baris ${f.rowNumber}: ${f.error}`).join('; ')})`
          : '';
      setBulkMsg({
        type: res.failed.length > 0 && res.inserted === 0 && res.updated === 0 ? 'error' : 'success',
        text: `${res.message}${detail}`,
      });
      if (res.inserted > 0 || res.updated > 0) {
        const failedSet = new Set(res.failed.map((f) => f.nip_nik));
        setRecentUploadNips(
          new Set(validRows.map((r) => r.nip_nik).filter((n) => !failedSet.has(n)))
        );
        setUserSearch('');
      }
      setBulkParsed(null);
      setBulkFileName('');
      await loadUsers();
      onDataChanged();
      if (res.inserted > 0 || res.updated > 0) {
        setTimeout(() => {
          userTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    } catch (err) {
      setBulkMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunggah data pegawai.',
      });
    } finally {
      setBulkUploading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setUserMsg(null);
    try {
      await apiFetch(`/api/users/${resetTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ new_password: resetPassValue }),
      });
      setUserMsg(`Password untuk ${resetTarget.name} berhasil diatur.`);
      setResetTarget(null);
      setResetPassValue('');
      await loadUsers();
    } catch (err) {
      setUserMsg(err instanceof Error ? err.message : 'Gagal mengatur password.');
    }
  };

  const handleSetDefaultPasswordsAll = async () => {
    setUserMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        '/api/users/set-default-password',
        { method: 'POST' }
      );
      setUserMsg(res.message);
      await loadUsers();
    } catch (err) {
      setUserMsg(err instanceof Error ? err.message : 'Gagal menerapkan password default.');
    }
  };

  const handleToggleRole = async (target: SafeUser) => {
    const nextRole = target.role === 'admin' ? 'pegawai' : 'admin';
    try {
      await apiFetch(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      await loadUsers();
    } catch (err) {
      setUserMsg(err instanceof Error ? err.message : 'Gagal mengubah level akses.');
    }
  };

  const handleToggleActive = async (target: SafeUser) => {
    try {
      await apiFetch(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !target.is_active }),
      });
      await loadUsers();
    } catch (err) {
      setUserMsg(err instanceof Error ? err.message : 'Gagal mengubah status aktif.');
    }
  };

  const handleUseCurrentGpsForPuskesmas = async () => {
    setSettingsMsg(null);
    try {
      const pos = await getBrowserGps();
      setFormSettings((prev) => ({ ...prev, lat: pos.lat, lng: pos.lng }));
      setSettingsMsg('Koordinat GPS saat ini berhasil disalin ke formulir.');
    } catch (err) {
      setSettingsMsg(err instanceof Error ? err.message : 'Gagal mengambil GPS.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      const res = await apiFetch<{ settings: PuskesmasSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(formSettings),
      });
      onSettingsChanged(res.settings);
      setSettingsMsg('Pengaturan lokasi GPS dan jadwal harian berhasil disimpan.');
      onDataChanged();
    } catch (err) {
      setSettingsMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSavingSettings(false);
    }
  };

  const presentCount = monitorRows.filter((r) => Boolean(r.check_in_time)).length;
  const onTimeCount = monitorRows.filter((r) => r.check_in_status === 'Tepat Waktu').length;
  const lateCount = monitorRows.filter((r) => r.check_in_status === 'Terlambat').length;
  const tugasLuarRows = monitorRows.filter((r) => r.check_in_status === 'Tugas Luar');
  const izinRows = monitorRows.filter((r) => r.check_in_status === 'Izin');
  const sakitRows = monitorRows.filter((r) => r.check_in_status === 'Sakit');

  const isRawatInapRow = (r: TodayMonitorRow) =>
    r.jenis_karyawan === 'rawat_inap' ||
    r.shift_type === 'pagi' ||
    r.shift_type === 'sore' ||
    r.shift_type === 'malam';

  const shiftOrder: Record<string, number> = { pagi: 1, sore: 2, malam: 3, reguler: 4 };
  const rawatInapAllRows = monitorRows.filter(isRawatInapRow);
  const rawatInapPiketRows = rawatInapAllRows
    .filter(
      (r) =>
        Boolean(r.check_in_time) &&
        r.check_in_status !== 'Tugas Luar' &&
        r.check_in_status !== 'Izin' &&
        r.check_in_status !== 'Sakit'
    )
    .sort((a, b) => {
      const sa = a.shift_type ? shiftOrder[a.shift_type] ?? 9 : 9;
      const sb = b.shift_type ? shiftOrder[b.shift_type] ?? 9 : 9;
      if (sa !== sb) return sa - sb;
      return a.name.localeCompare(b.name, 'id');
    });
  const rawatInapShiftCounts = {
    pagi: rawatInapPiketRows.filter((r) => r.shift_type === 'pagi').length,
    sore: rawatInapPiketRows.filter((r) => r.shift_type === 'sore').length,
    malam: rawatInapPiketRows.filter((r) => r.shift_type === 'malam').length,
  };

  const absentCount = Math.max(0, monitorRows.length - presentCount);
  const attendancePct =
    monitorRows.length > 0 ? Math.round((presentCount / monitorRows.length) * 100) : 0;

  const filteredMonitorRows = monitorRows.filter((r) => {
    switch (monitorFilter) {
      case 'rawat_inap':
        return isRawatInapRow(r);
      case 'tugas_luar':
        return r.check_in_status === 'Tugas Luar';
      case 'izin':
        return r.check_in_status === 'Izin';
      case 'sakit':
        return r.check_in_status === 'Sakit';
      case 'on_time':
        return r.check_in_status === 'Tepat Waktu';
      case 'late':
        return r.check_in_status === 'Terlambat';
      case 'absent':
        return !r.check_in_time;
      default:
        return true;
    }
  });

  const allCategories = Object.keys(CATEGORY_META) as ActivityCategory[];

  return (
    <div className="space-y-6">
      {/* Executive Architectural Hero Header */}
      <div className="relative rounded-2xl overflow-hidden bg-[#0b261f] text-white border border-emerald-950/60">
        <img
          src="/src/assets/images/puskesmas_kebonagung_building_1797329422828.jpg"
          alt="Gedung UPT Puskesmas Kebonagung"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#09211b]/95 via-[#0b2d24]/88 to-[#0b2d24]/70"
          aria-hidden="true"
        />

        <div className="relative p-6 sm:p-7 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <p className="text-xs font-medium text-emerald-200/85">
                {settings.puskesmas_name} · {formatDateId(monitorDate || todayDate)}
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-display [text-wrap:balance]">
                {subTab === 'schedules'
                  ? 'Kelola Agenda & Kegiatan Puskesmas'
                  : 'Panel Administrasi Kepegawaian'}
              </h2>
              <p className="text-sm text-emerald-100/80 leading-relaxed">
                {subTab === 'schedules'
                  ? 'Jadwalkan Apel, Rapat, PHBN, Kerja Bhakti, Senam Pagi, Wisata, dan kegiatan lainnya lengkap dengan pengingat otomatis.'
                  : 'Pantau presensi harian secara langsung, kelola akun pegawai dan import Excel, serta atur lokasi GPS dan jam kerja.'}
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-white/10 backdrop-blur-xs border border-white/15 rounded-xl overflow-x-auto shrink-0">
              {(
                [
                  { id: 'monitor', label: 'Monitor Hari Ini' },
                  { id: 'schedules', label: 'Buat Agenda' },
                  { id: 'users', label: 'Data Pegawai' },
                  { id: 'settings', label: 'GPS & Jam Kerja' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    subTab === t.id
                      ? 'bg-white text-[#0b261f]'
                      : 'text-emerald-100/85 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/15">
            <div>
              <p className="text-[11px] text-emerald-200/75">Total Pegawai Aktif</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-white mt-0.5">
                {monitorRows.length}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-emerald-200/75">Sudah Absen Hari Ini</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-300 mt-0.5">
                {presentCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-emerald-200/75">Belum Absen</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                {absentCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-emerald-200/75">Capaian Kehadiran</p>
              <div className="flex items-baseline gap-2 mt-0.5">
                <p className="text-2xl font-bold font-mono tabular-nums text-white">
                  {attendancePct}%
                </p>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-emerald-400 rounded-full transition-all duration-300"
                  style={{ width: `${attendancePct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {subTab === 'monitor' && (
        <div className="space-y-5">
          {/* Sorotan Khusus Hari Ini: Piket Rawat Inap, Tugas Luar, Izin, Sakit */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* Piket Rawat Inap */}
            <div className="bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                    <BedDouble className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      Piket Rawat Inap
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500">
                      P:{rawatInapShiftCounts.pagi} · S:{rawatInapShiftCounts.sore} · M:
                      {rawatInapShiftCounts.malam}
                    </p>
                  </div>
                </div>
                <span className="text-xl font-bold font-mono tabular-nums text-emerald-700 shrink-0">
                  {rawatInapPiketRows.length}
                </span>
              </div>
              <div className="flex-1 max-h-56 overflow-y-auto divide-y divide-slate-100">
                {loadingMonitor ? (
                  <p className="p-4 text-xs text-slate-400">Memuat data...</p>
                ) : rawatInapPiketRows.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500">
                    Belum ada piket Rawat Inap tercatat hari ini.
                  </p>
                ) : (
                  rawatInapPiketRows.map((row) => (
                    <div key={row.user_id} className="px-4 py-2.5 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {row.name}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {row.shift_type ? SHIFT_LABELS[row.shift_type] : 'Rawat Inap'}
                          {row.check_out_time ? ' · Sudah Pulang' : ' · Sedang Bertugas'}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap shrink-0">
                        {row.check_in_time || '-'}
                      </span>
                    </div>
                  ))
                )}
              </div>
              <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {rawatInapAllRows.length} terdaftar
                </span>
                <button
                  type="button"
                  onClick={() => setMonitorFilter('rawat_inap')}
                  className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                >
                  Lihat di tabel →
                </button>
              </div>
            </div>

            {/* Tugas Luar */}
            <div className="bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                    <Briefcase className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">Tugas Luar</p>
                    <p className="text-[11px] text-slate-500 truncate">Dinas luar gedung</p>
                  </div>
                </div>
                <span className="text-xl font-bold font-mono tabular-nums text-sky-700 shrink-0">
                  {tugasLuarRows.length}
                </span>
              </div>
              <div className="flex-1 max-h-56 overflow-y-auto divide-y divide-slate-100">
                {loadingMonitor ? (
                  <p className="p-4 text-xs text-slate-400">Memuat data...</p>
                ) : tugasLuarRows.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500">
                    Tidak ada pegawai Tugas Luar hari ini.
                  </p>
                ) : (
                  tugasLuarRows.map((row) => (
                    <div key={row.user_id} className="px-4 py-2.5 space-y-0.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {row.name}
                        </p>
                        <span className="text-[11px] font-mono tabular-nums text-sky-700 whitespace-nowrap shrink-0">
                          {row.check_in_time || '-'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {row.check_in_note || row.unit_poli}
                      </p>
                    </div>
                  ))
                )}
              </div>
              <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {tugasLuarRows.length} pegawai
                </span>
                <button
                  type="button"
                  onClick={() => setMonitorFilter('tugas_luar')}
                  className="text-[11px] font-semibold text-sky-700 hover:underline cursor-pointer"
                >
                  Lihat di tabel →
                </button>
              </div>
            </div>

            {/* Izin */}
            <div className="bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">Izin</p>
                    <p className="text-[11px] text-slate-500 truncate">Izin tidak hadir</p>
                  </div>
                </div>
                <span className="text-xl font-bold font-mono tabular-nums text-amber-700 shrink-0">
                  {izinRows.length}
                </span>
              </div>
              <div className="flex-1 max-h-56 overflow-y-auto divide-y divide-slate-100">
                {loadingMonitor ? (
                  <p className="p-4 text-xs text-slate-400">Memuat data...</p>
                ) : izinRows.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500">
                    Tidak ada pegawai Izin hari ini.
                  </p>
                ) : (
                  izinRows.map((row) => (
                    <div key={row.user_id} className="px-4 py-2.5 space-y-0.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {row.name}
                        </p>
                        <span className="text-[11px] font-mono tabular-nums text-amber-700 whitespace-nowrap shrink-0">
                          {row.check_in_time || '-'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {row.check_in_note || row.unit_poli}
                      </p>
                    </div>
                  ))
                )}
              </div>
              <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {izinRows.length} pegawai
                </span>
                <button
                  type="button"
                  onClick={() => setMonitorFilter('izin')}
                  className="text-[11px] font-semibold text-amber-700 hover:underline cursor-pointer"
                >
                  Lihat di tabel →
                </button>
              </div>
            </div>

            {/* Sakit */}
            <div className="bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
                    <HeartPulse className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">Sakit</p>
                    <p className="text-[11px] text-slate-500 truncate">Keterangan sakit</p>
                  </div>
                </div>
                <span className="text-xl font-bold font-mono tabular-nums text-rose-700 shrink-0">
                  {sakitRows.length}
                </span>
              </div>
              <div className="flex-1 max-h-56 overflow-y-auto divide-y divide-slate-100">
                {loadingMonitor ? (
                  <p className="p-4 text-xs text-slate-400">Memuat data...</p>
                ) : sakitRows.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500">
                    Tidak ada pegawai Sakit hari ini.
                  </p>
                ) : (
                  sakitRows.map((row) => (
                    <div key={row.user_id} className="px-4 py-2.5 space-y-0.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {row.name}
                        </p>
                        <span className="text-[11px] font-mono tabular-nums text-rose-700 whitespace-nowrap shrink-0">
                          {row.check_in_time || '-'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {row.check_in_note || row.unit_poli}
                      </p>
                    </div>
                  ))
                )}
              </div>
              <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {sakitRows.length} pegawai
                </span>
                <button
                  type="button"
                  onClick={() => setMonitorFilter('sakit')}
                  className="text-[11px] font-semibold text-rose-700 hover:underline cursor-pointer"
                >
                  Lihat di tabel →
                </button>
              </div>
            </div>
          </div>

          {/* Ringkasan Cepat + Tabel Monitoring Lengkap */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Monitoring Presensi Hari Ini ({formatDateId(monitorDate)})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  {presentCount}/{monitorRows.length} tercatat · Tepat Waktu {onTimeCount} ·
                  Terlambat {lateCount} · GPS:{' '}
                  <button
                    type="button"
                    onClick={() => setSubTab('settings')}
                    className={`font-semibold hover:underline cursor-pointer ${
                      settings.gps_verification_enabled ? 'text-emerald-700' : 'text-slate-600'
                    }`}
                  >
                    {settings.gps_verification_enabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                </p>
              </div>
              <button
                type="button"
                onClick={loadMonitor}
                className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-800 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
              >
                Segarkan Data
              </button>
            </div>

            {/* Filter Bar */}
            <div className="px-6 py-3 border-b border-slate-100 bg-slate-50/60 flex items-center gap-1.5 overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'Semua', count: monitorRows.length },
                  { id: 'rawat_inap', label: 'Piket Rawat Inap', count: rawatInapAllRows.length },
                  { id: 'tugas_luar', label: 'Tugas Luar', count: tugasLuarRows.length },
                  { id: 'izin', label: 'Izin', count: izinRows.length },
                  { id: 'sakit', label: 'Sakit', count: sakitRows.length },
                  { id: 'on_time', label: 'Tepat Waktu', count: onTimeCount },
                  { id: 'late', label: 'Terlambat', count: lateCount },
                  { id: 'absent', label: 'Belum Absen', count: absentCount },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMonitorFilter(f.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    monitorFilter === f.id
                      ? 'bg-[#0b261f] text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:border-emerald-300 hover:text-emerald-800'
                  }`}
                >
                  {f.label}{' '}
                  <span
                    className={`font-mono tabular-nums ml-1 ${
                      monitorFilter === f.id ? 'text-emerald-300' : 'text-slate-400'
                    }`}
                  >
                    {f.count}
                  </span>
                </button>
              ))}
            </div>

            {loadingMonitor ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Memuat monitoring presensi...
              </div>
            ) : monitorRows.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-800">
                  Belum ada data pegawai terdaftar
                </p>
                <p className="text-xs text-slate-500">
                  Tambahkan pegawai satuan atau unggah file Excel melalui tab Data Pegawai.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('users')}
                  className="mt-2 h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Buka Data Pegawai
                </button>
              </div>
            ) : filteredMonitorRows.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-800">
                  Tidak ada data untuk filter ini
                </p>
                <button
                  type="button"
                  onClick={() => setMonitorFilter('all')}
                  className="mt-1 h-8 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Tampilkan Semua Pegawai
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold text-slate-600">
                      <th className="py-3 px-4">Nama Pegawai</th>
                      <th className="py-3 px-4">Unit / Lokasi Tugas</th>
                      <th className="py-3 px-4">Shift</th>
                      <th className="py-3 px-4 text-right">Masuk</th>
                      <th className="py-3 px-4 text-right">Pulang</th>
                      <th className="py-3 px-4 text-right">Jarak GPS</th>
                      <th className="py-3 px-4">Status &amp; Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredMonitorRows.map((row) => (
                      <tr key={row.user_id} className="hover:bg-emerald-50/35 transition-colors">
                        <td className="py-2.5 px-4">
                          <p className="font-semibold text-slate-900">{row.name}</p>
                          <p className="font-mono tabular-nums text-[11px] text-slate-500">
                            {row.nip_nik} · {row.jabatan}
                          </p>
                        </td>
                        <td className="py-2.5 px-4">
                          <p className="font-medium text-slate-800">{row.unit_poli}</p>
                          <p className="text-[11px] text-slate-500">
                            {EMPLOYEE_CATEGORY_LABELS[row.jenis_karyawan]} · {row.lokasi_tugas}
                          </p>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                          {row.shift_type ? SHIFT_LABELS[row.shift_type] : '-'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {row.check_in_time || '-'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {row.check_out_time || '-'}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                          {row.check_in_distance_m !== null
                            ? `${row.check_in_distance_m} m`
                            : '-'}
                        </td>
                        <td className="py-2.5 px-4">
                          {row.check_in_status ? (
                            <div className="space-y-0.5">
                              <span
                                className={`font-semibold whitespace-nowrap ${
                                  row.check_in_status === 'Tepat Waktu'
                                    ? 'text-emerald-700'
                                    : row.check_in_status === 'Terlambat' ||
                                        row.check_in_status === 'Izin'
                                      ? 'text-amber-700'
                                      : row.check_in_status === 'Sakit'
                                        ? 'text-rose-700'
                                        : 'text-sky-700'
                                }`}
                              >
                                {row.check_in_status}
                              </span>
                              {row.check_in_note && (
                                <p className="text-[11px] text-slate-500 max-w-xs truncate" title={row.check_in_note}>
                                  {row.check_in_note}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400 font-normal whitespace-nowrap">
                              Belum Absen
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'schedules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveSchedule}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarPlus className="w-4 h-4 text-emerald-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  {editingSchedId !== null
                    ? 'Ubah Agenda Kegiatan'
                    : 'Buat Agenda Kegiatan Baru'}
                </h3>
              </div>
              {editingSchedId !== null && (
                <button
                  type="button"
                  onClick={cancelEditSchedule}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Batal Ubah
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Pilih Jenis Agenda Kegiatan
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-1.5">
                {allCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => applyCategoryPreset(cat)}
                    className={`h-9 px-3 rounded-lg border text-xs font-semibold text-left truncate transition-all cursor-pointer ${
                      schedCat === cat
                        ? 'bg-emerald-700 border-emerald-700 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    } ${cat === 'lainnya' ? 'col-span-2 sm:col-span-1 lg:col-span-2' : ''}`}
                  >
                    {CATEGORY_META[cat].shortLabel}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Judul Agenda / Kegiatan
              </label>
              <input
                type="text"
                required
                value={schedTitle}
                onChange={(e) => setSchedTitle(e.target.value)}
                placeholder={AGENDA_PRESETS[schedCat].titleHint}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Deskripsi / Keterangan Singkat
              </label>
              <textarea
                rows={2}
                value={schedDesc}
                onChange={(e) => setSchedDesc(e.target.value)}
                placeholder="Catatan agenda, pakaian dinas, atau perlengkapan peserta"
                className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tanggal
                </label>
                <input
                  type="date"
                  required
                  value={schedDate}
                  onChange={(e) => setSchedDate(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Mulai (WIB)
                </label>
                <input
                  type="time"
                  required
                  value={schedStart}
                  onChange={(e) => setSchedStart(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Selesai
                </label>
                <input
                  type="time"
                  required
                  value={schedEnd}
                  onChange={(e) => setSchedEnd(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Lokasi Pelaksanaan
              </label>
              <input
                type="text"
                required
                value={schedLocation}
                onChange={(e) => setSchedLocation(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Pengingat Otomatis
                </label>
                <select
                  value={schedReminder}
                  onChange={(e) => setSchedReminder(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value={15}>15 menit sebelum</option>
                  <option value={30}>30 menit sebelum</option>
                  <option value={60}>60 menit sebelum</option>
                  <option value={120}>2 jam sebelum</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Radius GPS (meter)
                </label>
                <input
                  type="number"
                  min={25}
                  max={10000}
                  disabled={!schedRequireGps}
                  value={schedRadius}
                  onChange={(e) => setSchedRadius(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs font-mono disabled:bg-slate-50 disabled:text-slate-400"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={schedRequireGps}
                onChange={(e) => setSchedRequireGps(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-600"
              />
              <span>Wajibkan verifikasi GPS dalam radius saat absen hadir</span>
            </label>

            {schedMsg && (
              <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
                {schedMsg}
              </p>
            )}

            <button
              type="submit"
              className="w-full h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>
                {editingSchedId !== null
                  ? 'Simpan Perubahan Agenda'
                  : 'Terbitkan Agenda Kegiatan'}
              </span>
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Daftar Agenda Terdaftar ({filteredSchedules.length})
                </h3>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setSchedFilter('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    schedFilter === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Semua
                </button>
                {allCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSchedFilter(cat)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      schedFilter === cat
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {CATEGORY_META[cat].shortLabel}
                  </button>
                ))}
              </div>
            </div>

            {filteredSchedules.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada agenda pada kategori ini. Gunakan formulir di samping untuk membuat agenda baru.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
                {filteredSchedules.map((sc) => (
                  <div
                    key={sc.id}
                    className={`p-4 flex items-start justify-between gap-4 hover:bg-slate-50/70 ${
                      editingSchedId === sc.id ? 'bg-emerald-50/60' : ''
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-emerald-700">
                          {CATEGORY_META[sc.category]?.shortLabel}
                        </span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">
                          {formatDateId(sc.event_date)} · {sc.start_time}–{sc.end_time} WIB
                        </span>
                        <span>·</span>
                        <span>Pengingat {sc.reminder_minutes}m</span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900">{sc.title}</p>
                      {sc.description && (
                        <p className="text-xs text-slate-600 line-clamp-2">
                          {sc.description}
                        </p>
                      )}
                      <p className="text-xs text-slate-500">
                        {sc.location_name} ·{' '}
                        {sc.require_gps === 1
                          ? `GPS maks ${sc.radius_meters}m`
                          : 'Tanpa batas jarak'}{' '}
                        · {sc.attendee_count} hadir
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditSchedule(sc)}
                        aria-label="Ubah agenda"
                        title="Ubah agenda"
                        className="w-8 h-8 rounded-lg text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 flex items-center justify-center cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSchedule(sc.id)}
                        aria-label="Hapus jadwal"
                        title="Hapus jadwal"
                        className="w-8 h-8 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'users' && (
        <div className="space-y-6">
          {/* Bulk Format Download & Batch Upload Panel */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Unduh Format Dokumen &amp; Upload Pegawai Bersama-sama
                  </h3>
                </div>
                <p className="text-xs text-slate-500">
                  Unduh format Excel (.xlsx) berisi kolom <strong>NO, NAMA, USER ID, PASSWORD</strong> (serta kolom opsional unit/lokasi Pustu atau Rawat Inap), lalu unggah kembali sekaligus.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={bulkDownloading}
                  onClick={() => handleDownloadEmployeeFormat(false)}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Unduh Format (.xlsx)</span>
                </button>
                <button
                  type="button"
                  disabled={bulkDownloading}
                  onClick={() => handleDownloadEmployeeFormat(true)}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                  <span>Unduh Data Pegawai (.xlsx)</span>
                </button>
                <input
                  ref={bulkInputRef}
                  type="file"
                  accept=".xlsx,.csv,.tsv,.txt"
                  onChange={handleBulkFileSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={bulkReading || bulkUploading}
                  onClick={() => bulkInputRef.current?.click()}
                  className="h-9 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{bulkReading ? 'Membaca file...' : 'Upload File (.xlsx / .csv)'}</span>
                </button>
              </div>
            </div>

            {bulkMsg && (
              <p
                className={`text-xs font-medium rounded-lg p-3 border ${
                  bulkMsg.type === 'success'
                    ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                    : 'text-red-700 bg-red-50 border-red-200'
                }`}
              >
                {bulkMsg.text}
              </p>
            )}

            {bulkParsed && bulkPreview && (
              <div ref={bulkPreviewRef} className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
                  <div className="text-xs text-emerald-900">
                    <p className="font-bold">
                      Langkah 2 dari 2: Konfirmasi Simpan ke Daftar Pegawai
                    </p>
                    <p className="mt-0.5 text-emerald-800">
                      {bulkParsed.validCount === 0
                        ? 'Tidak ada baris valid. Perbaiki kolom bertanda merah di file Excel Anda lalu unggah ulang.'
                        : 'Data masih di pratinjau. Tekan tombol hijau di samping untuk langsung menyimpan ke database.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleClearBulk}
                      className="h-10 px-3.5 rounded-lg border border-emerald-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={
                        bulkUploading ||
                        bulkParsed.validCount === 0 ||
                        (bulkMode === 'skip_existing' && bulkPreview.newCount === 0)
                      }
                      onClick={handleBulkUploadSubmit}
                      className="h-10 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-55 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {bulkUploading
                        ? 'Menyimpan Massal...'
                        : bulkMode === 'skip_existing'
                          ? `Simpan & Tambah ${bulkPreview.newCount} Pegawai Baru`
                          : bulkPreview.newCount > 0 && bulkPreview.existingCount > 0
                            ? `Simpan (${bulkPreview.newCount} Baru, ${bulkPreview.existingCount} Perbarui)`
                            : bulkPreview.newCount > 0
                              ? `Simpan & Tambah ${bulkPreview.newCount} Pegawai Baru`
                              : `Simpan & Perbarui ${bulkPreview.existingCount} Pegawai`}
                    </button>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold text-slate-900">{bulkFileName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {bulkParsed.rows.length} baris terbaca
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-emerald-700 font-mono tabular-nums">
                      {bulkPreview.newCount} baru akan ditambah
                    </span>
                    {bulkPreview.existingCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-amber-700 font-mono tabular-nums">
                          {bulkPreview.existingCount}{' '}
                          {bulkMode === 'upsert' ? 'sudah ada (diperbarui)' : 'sudah ada (dilewati)'}
                        </span>
                      </>
                    )}
                    {bulkParsed.errorCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-red-700 font-mono tabular-nums">
                          {bulkParsed.errorCount} perlu diperbaiki
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={bulkMode}
                      onChange={(e) =>
                        setBulkMode(e.target.value as 'upsert' | 'skip_existing')
                      }
                      className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-700"
                    >
                      <option value="upsert">
                        Tambah baru &amp; perbarui jika User ID sudah ada
                      </option>
                      <option value="skip_existing">
                        Hanya tambah pegawai baru (lewati yang sudah ada)
                      </option>
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-72 overflow-y-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3">No</th>
                        <th className="py-2.5 px-3">Nama</th>
                        <th className="py-2.5 px-3">User ID</th>
                        <th className="py-2.5 px-3">Password</th>
                        <th className="py-2.5 px-3">Unit / Status</th>
                        <th className="py-2.5 px-3">Kategori &amp; Lokasi GPS</th>
                        <th className="py-2.5 px-3">Status Unggah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {bulkParsed.rows.map((r, i) => {
                        const rowStatus = bulkPreview.rowStatuses[i];
                        return (
                          <tr
                            key={`${r.rowNumber}-${i}`}
                            className={rowStatus === 'error' ? 'bg-red-50/40' : ''}
                          >
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-500">
                              {i + 1}
                            </td>
                            <td className="py-2 px-3">
                              <p className="font-semibold text-slate-900">{r.name || '-'}</p>
                              <p className="text-[11px] text-slate-500">{r.jabatan || '-'}</p>
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-900">
                              {r.nip_nik || '-'}
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                              {r.password
                                ? r.password === 'pkmkba1234'
                                  ? 'pkmkba1234'
                                  : `Diatur (${r.password.length} kar.)`
                                : 'pkmkba1234 (default)'}
                            </td>
                            <td className="py-2 px-3 text-slate-600">
                              {r.unit_poli || '-'} · {r.status_pegawai}
                            </td>
                            <td className="py-2 px-3 text-slate-700">
                              <p className="font-medium">
                                {EMPLOYEE_CATEGORY_LABELS[r.jenis_karyawan]}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {r.lokasi_tugas}
                                {r.jenis_karyawan === 'pustu_polindes' &&
                                  r.lokasi_lat !== null &&
                                  r.lokasi_lng !== null && (
                                    <span className="font-mono tabular-nums ml-1">
                                      ({r.lokasi_lat.toFixed(4)}, {r.lokasi_lng.toFixed(4)})
                                    </span>
                                  )}
                              </p>
                            </td>
                            <td className="py-2 px-3">
                              {rowStatus === 'error' && (
                                <span className="font-medium text-red-700">
                                  {r.errors.join('; ')}
                                </span>
                              )}
                              {rowStatus === 'new' && (
                                <div className="space-y-0.5">
                                  <span className="block font-semibold text-emerald-700">
                                    Valid · Tambah Baru
                                  </span>
                                  {r.warnings && r.warnings.length > 0 && (
                                    <span className="block text-[11px] text-amber-700">
                                      {r.warnings.join(', ')}
                                    </span>
                                  )}
                                </div>
                              )}
                              {rowStatus === 'existing' && (
                                <div className="space-y-0.5">
                                  <span
                                    className={
                                      bulkMode === 'upsert'
                                        ? 'block font-semibold text-amber-700'
                                        : 'block font-medium text-slate-500'
                                    }
                                  >
                                    {bulkMode === 'upsert'
                                      ? 'Sudah ada · Perbarui'
                                      : 'Sudah ada · Lewati'}
                                  </span>
                                  {bulkMode === 'upsert' && r.warnings && r.warnings.length > 0 && (
                                    <span className="block text-[11px] text-amber-700">
                                      {r.warnings.join(', ')}
                                    </span>
                                  )}
                                </div>
                              )}
                              {rowStatus === 'duplicate' && (
                                <span className="font-medium text-amber-700">
                                  {bulkMode === 'upsert'
                                    ? 'Duplikat di file · Perbarui'
                                    : 'Duplikat di file · Lewati'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateUser}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 space-y-3.5"
          >
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-emerald-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Tambah Akun Pegawai
              </h3>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Lengkap &amp; Gelar
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nama pegawai"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                User ID
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={32}
                value={newNip}
                onChange={(e) => setNewNip(e.target.value)}
                placeholder="Contoh: kebonagung123"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Jabatan
                </label>
                <input
                  type="text"
                  required
                  value={newJabatan}
                  onChange={(e) => setNewJabatan(e.target.value)}
                  placeholder="Perawat / Bidan"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Unit / Poli
                </label>
                <input
                  type="text"
                  required
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Status Kepegawaian
                </label>
                <select
                  value={newStatusPeg}
                  onChange={(e) => setNewStatusPeg(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="PNS">PNS</option>
                  <option value="PPPK">PPPK</option>
                  <option value="PPPK PW">PPPK PW</option>
                  <option value="BLUD">BLUD</option>
                  <option value="Honorer">Honorer</option>
                  <option value="Ponkesdes">Ponkesdes</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Level Akses
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'pegawai' | 'admin')}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="pegawai">Pegawai Biasa</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jenis Karyawan &amp; Aturan GPS
              </label>
              <select
                value={newJenis}
                onChange={(e) => setNewJenis(e.target.value as EmployeeCategory)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="induk">
                  Puskesmas Induk (GPS Gedung Puskesmas Kebonagung)
                </option>
                <option value="pustu_polindes">
                  Pustu / Polindes Desa (GPS Gedung Desa Masing-masing)
                </option>
                <option value="rawat_inap">
                  Rawat Inap (3 Shift Pagi/Sore/Malam · GPS Puskesmas)
                </option>
              </select>
            </div>

            {newJenis === 'pustu_polindes' && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Lokasi Gedung Pustu / Polindes
                  </span>
                  <button
                    type="button"
                    onClick={handleUseCurrentGpsForNewUser}
                    className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Compass className="w-3 h-3" />
                    <span>Salin GPS Sekarang</span>
                  </button>
                </div>
                {pustuLocations.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const picked = pustuLocations.find((l) => String(l.id) === e.target.value);
                      if (picked) {
                        setNewLokasiTugas(picked.name);
                        setNewLokasiLat(String(picked.lat));
                        setNewLokasiLng(String(picked.lng));
                        setNewLokasiRadius(String(picked.radius_meters));
                      }
                      e.target.value = '';
                    }}
                    className="w-full h-9 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50/60 text-xs font-medium text-emerald-900"
                  >
                    <option value="">-- Isi cepat dari Daftar GPS Pustu / Polindes --</option>
                    {pustuLocations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.lat.toFixed(5)}, {loc.lng.toFixed(5)} · {loc.radius_meters}m)
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="text"
                  required
                  value={newLokasiTugas}
                  onChange={(e) => setNewLokasiTugas(e.target.value)}
                  placeholder="Contoh: Pustu Desa Ploso / Polindes Kebonagung"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white"
                />
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                      Latitude
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={newLokasiLat}
                      onChange={(e) => setNewLokasiLat(e.target.value)}
                      placeholder="-8.210..."
                      className="w-full h-9 px-2 rounded-lg border border-slate-300 text-xs font-mono tabular-nums bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                      Longitude
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={newLokasiLng}
                      onChange={(e) => setNewLokasiLng(e.target.value)}
                      placeholder="111.14..."
                      className="w-full h-9 px-2 rounded-lg border border-slate-300 text-xs font-mono tabular-nums bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                      Radius (m)
                    </label>
                    <input
                      type="number"
                      min={25}
                      max={2000}
                      value={newLokasiRadius}
                      onChange={(e) => setNewLokasiRadius(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg border border-slate-300 text-xs font-mono tabular-nums bg-white"
                    />
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Password Awal (opsional)
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Kosongkan = default pkmkba1234"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            {userMsg && (
              <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
                {userMsg}
              </p>
            )}

            <button
              type="submit"
              className="w-full h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
            >
              Simpan Akun Pegawai
            </button>
          </form>

          <div
            ref={userTableRef}
            className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Daftar Pegawai, Lokasi Tugas &amp; Hak Akses ({users.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Password default karyawan: <span className="font-mono font-semibold text-slate-700">pkmkba1234</span>. Klik &quot;Edit Biodata&quot; untuk mengubah identitas, kategori Pustu/Polindes, atau Rawat Inap.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Cari nama / User ID / unit..."
                  className="h-9 w-52 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={handleSetDefaultPasswordsAll}
                  className="h-9 px-3.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Reset Semua Karyawan: pkmkba1234
                </button>
              </div>
            </div>

            {resetTarget && (
              <form
                onSubmit={handleResetPassword}
                className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2.5"
              >
                <span className="text-xs font-semibold text-slate-800">
                  Atur password untuk {resetTarget.name} ({resetTarget.nip_nik}):
                </span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={resetPassValue}
                  onChange={(e) => setResetPassValue(e.target.value)}
                  placeholder="Password baru (min 6 karakter)"
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs flex-1 min-w-[180px]"
                />
                <button
                  type="submit"
                  className="h-9 px-3.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Simpan
                </button>
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
              </form>
            )}

            {editLocTarget && (
              <form
                onSubmit={handleSaveUserBiodata}
                className="p-5 bg-emerald-50/40 border-b border-emerald-200 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Edit Biodata Pegawai
                    </h4>
                    <p className="text-xs text-slate-600">
                      Perbarui identitas, jabatan, unit kerja, status kepegawaian, serta kategori &amp; lokasi GPS tugas.
                    </p>
                  </div>
                  {editJenis === 'pustu_polindes' && (
                    <button
                      type="button"
                      onClick={handleUseCurrentGpsForEditUser}
                      className="h-9 px-3 rounded-lg border border-emerald-200 bg-white hover:bg-emerald-50 text-xs font-semibold text-emerald-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>Salin GPS Saat Ini</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="edit-user-nip"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      User ID
                    </label>
                    <input
                      id="edit-user-nip"
                      type="text"
                      required
                      minLength={3}
                      maxLength={32}
                      value={editNip}
                      onChange={(e) => setEditNip(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-mono tabular-nums bg-white"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label
                      htmlFor="edit-user-name"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Nama Lengkap &amp; Gelar
                    </label>
                    <input
                      id="edit-user-name"
                      type="text"
                      required
                      minLength={3}
                      maxLength={120}
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-user-jabatan"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Jabatan
                    </label>
                    <input
                      id="edit-user-jabatan"
                      type="text"
                      required
                      maxLength={120}
                      value={editJabatan}
                      onChange={(e) => setEditJabatan(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-user-unit"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Unit / Poli
                    </label>
                    <input
                      id="edit-user-unit"
                      type="text"
                      required
                      maxLength={120}
                      value={editUnit}
                      onChange={(e) => setEditUnit(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="edit-user-status"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Status
                      </label>
                      <select
                        id="edit-user-status"
                        value={editStatusPeg}
                        onChange={(e) => setEditStatusPeg(e.target.value)}
                        className="w-full h-9 px-2 rounded-lg border border-slate-300 text-xs bg-white"
                      >
                        <option value="PNS">PNS</option>
                        <option value="PPPK">PPPK</option>
                        <option value="PPPK PW">PPPK PW</option>
                        <option value="BLUD">BLUD</option>
                        <option value="Honorer">Honorer</option>
                        <option value="Ponkesdes">Ponkesdes</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="edit-user-role"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Level Akses
                      </label>
                      <select
                        id="edit-user-role"
                        disabled={editLocTarget.id === currentUser.id}
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value as 'pegawai' | 'admin')}
                        className="w-full h-9 px-2 rounded-lg border border-slate-300 text-xs bg-white disabled:opacity-60"
                      >
                        <option value="pegawai">Pegawai</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-emerald-200/70 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="edit-user-jenis"
                      className="block text-[11px] font-semibold text-slate-700 mb-1"
                    >
                      Jenis Karyawan
                    </label>
                    <select
                      id="edit-user-jenis"
                      value={editJenis}
                      onChange={(e) => setEditJenis(e.target.value as EmployeeCategory)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                    >
                      <option value="induk">Puskesmas Induk</option>
                      <option value="pustu_polindes">Pustu / Polindes Desa</option>
                      <option value="rawat_inap">Rawat Inap (3 Shift)</option>
                    </select>
                  </div>
                  {editJenis === 'pustu_polindes' ? (
                    <div>
                      <label
                        htmlFor="edit-user-lokasi-nama"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Nama Pustu / Polindes Desa
                      </label>
                      <input
                        id="edit-user-lokasi-nama"
                        type="text"
                        required
                        value={editLokasiTugas}
                        onChange={(e) => setEditLokasiTugas(e.target.value)}
                        placeholder="Pustu Desa Ploso / Polindes Kebonagung"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                      />
                    </div>
                  ) : (
                    <div className="flex items-end text-xs text-slate-600 pb-2">
                      Titik GPS mengikuti gedung {settings.puskesmas_name}.
                    </div>
                  )}
                </div>

                {editJenis === 'pustu_polindes' && (
                  <div className="space-y-2.5">
                    {pustuLocations.length > 0 && (
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const picked = pustuLocations.find(
                            (l) => String(l.id) === e.target.value
                          );
                          if (picked) {
                            setEditLokasiTugas(picked.name);
                            setEditLokasiLat(String(picked.lat));
                            setEditLokasiLng(String(picked.lng));
                            setEditLokasiRadius(String(picked.radius_meters));
                          }
                          e.target.value = '';
                        }}
                        className="w-full h-9 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50/60 text-xs font-medium text-emerald-900"
                      >
                        <option value="">-- Isi cepat dari Daftar GPS Pustu / Polindes --</option>
                        {pustuLocations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name} ({loc.lat.toFixed(5)}, {loc.lng.toFixed(5)} · {loc.radius_meters}m)
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label
                        htmlFor="edit-user-lat"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Latitude Gedung Desa
                      </label>
                      <input
                        id="edit-user-lat"
                        type="number"
                        step="any"
                        required
                        value={editLokasiLat}
                        onChange={(e) => setEditLokasiLat(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-mono tabular-nums bg-white"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="edit-user-lng"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Longitude Gedung Desa
                      </label>
                      <input
                        id="edit-user-lng"
                        type="number"
                        step="any"
                        required
                        value={editLokasiLng}
                        onChange={(e) => setEditLokasiLng(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-mono tabular-nums bg-white"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="edit-user-radius"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Radius GPS (meter)
                      </label>
                      <input
                        id="edit-user-radius"
                        type="number"
                        min={25}
                        max={2000}
                        value={editLokasiRadius}
                        onChange={(e) => setEditLokasiRadius(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-mono tabular-nums bg-white"
                      />
                    </div>
                  </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditLocTarget(null)}
                    className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={editSaving}
                    className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {editSaving ? 'Menyimpan...' : 'Simpan Biodata'}
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-3">No</th>
                    <th className="py-3 px-3">Nama</th>
                    <th className="py-3 px-3">User ID</th>
                    <th className="py-3 px-3">Password</th>
                    <th className="py-3 px-3">Kategori &amp; Lokasi GPS</th>
                    <th className="py-3 px-3">Level Akses</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 px-4 text-center text-slate-500">
                        Tidak ada pegawai yang cocok dengan pencarian &quot;{userSearch}&quot;.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u, idx) => {
                      const isRecent = recentUploadNips.has(u.nip_nik);
                      return (
                        <tr
                          key={u.id}
                          className={`${!u.is_active ? 'opacity-55' : ''} ${
                            isRecent ? 'bg-emerald-50/45' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-slate-900">
                              {u.name}
                              {isRecent && (
                                <span className="ml-2 text-[11px] font-bold text-emerald-700">
                                  · Baru
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {u.jabatan} · {u.unit_poli} ({u.status_pegawai})
                            </p>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                            {u.nip_nik}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={
                                u.has_password
                                  ? 'text-emerald-700 font-medium'
                                  : 'text-amber-700 font-medium'
                              }
                            >
                              {u.has_password ? 'Aktif' : 'Belum Diatur'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">
                            <p className="font-semibold text-slate-800">
                              {EMPLOYEE_CATEGORY_LABELS[u.jenis_karyawan]}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {u.lokasi_tugas}
                              {u.jenis_karyawan === 'pustu_polindes' &&
                                u.lokasi_lat !== null &&
                                u.lokasi_lng !== null && (
                                  <span className="font-mono tabular-nums ml-1">
                                    ({u.lokasi_lat.toFixed(4)}, {u.lokasi_lng.toFixed(4)} ·{' '}
                                    {u.lokasi_radius_m || 100}m)
                                  </span>
                                )}
                            </p>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`font-semibold ${
                                u.role === 'admin' ? 'text-emerald-700' : 'text-slate-700'
                              }`}
                            >
                              {u.role === 'admin' ? 'Admin' : 'Pegawai'}
                            </span>
                          </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => openEditBiodata(u)}
                          className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-sky-800 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit Biodata</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditLocTarget(null);
                            setResetTarget(u);
                            setResetPassValue('');
                          }}
                          className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Atur Password</span>
                        </button>
                        {u.id !== currentUser.id && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleRole(u)}
                              className="font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              {u.role === 'admin' ? 'Jadikan Pegawai' : 'Jadikan Admin'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(u)}
                              className="font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </>
                        )}
                      </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        </div>
      )}

      {subTab === 'settings' && (
        <div className="space-y-6 max-w-4xl">
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Konfigurasi Titik Koordinat GPS &amp; Jam Kerja Puskesmas
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Menentukan batas radius absensi harian dan pengingat otomatis WIB.
              </p>
            </div>
            <button
              type="button"
              onClick={handleUseCurrentGpsForPuskesmas}
              className="h-9 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-emerald-700" />
              <span>Gunakan GPS Saya Saat Ini</span>
            </button>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900">
                Verifikasi Sensor GPS Perangkat (Geolocation)
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                {formSettings.gps_verification_enabled
                  ? 'Aktif — Absensi memverifikasi koordinat GPS dan batas radius Puskesmas / Pustu / kegiatan.'
                  : 'Nonaktif sementara — Pegawai dapat absen masuk, pulang, dan kegiatan tanpa sensor GPS maupun batas radius.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={formSettings.gps_verification_enabled}
              onClick={() =>
                setFormSettings({
                  ...formSettings,
                  gps_verification_enabled: !formSettings.gps_verification_enabled,
                })
              }
              className={`h-9 px-3.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                formSettings.gps_verification_enabled
                  ? 'bg-emerald-700 border-emerald-700 text-white hover:bg-emerald-800'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {formSettings.gps_verification_enabled ? 'GPS: Aktif' : 'GPS: Nonaktif'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Instansi
              </label>
              <input
                type="text"
                value={formSettings.puskesmas_name}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, puskesmas_name: e.target.value })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Alamat Lengkap
              </label>
              <input
                type="text"
                value={formSettings.puskesmas_address}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, puskesmas_address: e.target.value })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Latitude Puskesmas
              </label>
              <input
                type="number"
                step="any"
                value={formSettings.lat}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, lat: Number(e.target.value) })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Longitude Puskesmas
              </label>
              <input
                type="number"
                step="any"
                value={formSettings.lng}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, lng: Number(e.target.value) })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Radius Geofence (meter)
              </label>
              <input
                type="number"
                min={25}
                max={10000}
                value={formSettings.radius_meters}
                onChange={(e) =>
                  setFormSettings({
                    ...formSettings,
                    radius_meters: Number(e.target.value),
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Buka Absen Masuk
              </label>
              <input
                type="time"
                value={formSettings.checkin_start}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, checkin_start: e.target.value })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Batas Tepat Waktu
              </label>
              <input
                type="time"
                value={formSettings.checkin_deadline}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, checkin_deadline: e.target.value })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jam Absen Pulang
              </label>
              <input
                type="time"
                value={formSettings.checkout_start}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, checkout_start: e.target.value })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Pengingat (menit)
              </label>
              <input
                type="number"
                min={5}
                max={180}
                value={formSettings.reminder_minutes}
                onChange={(e) =>
                  setFormSettings({
                    ...formSettings,
                    reminder_minutes: Number(e.target.value),
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                Jadwal 3 Shift Karyawan Rawat Inap (24 Jam)
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Berlaku khusus karyawan kategori Rawat Inap dengan verifikasi GPS Gedung Puskesmas Kebonagung.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-xs font-bold text-slate-800">Shift Pagi</p>
                <div className="grid grid-cols-3 gap-1.5">
                  <div>
                    <label className="block text-[10px] text-slate-600 mb-0.5">Masuk</label>
                    <input
                      type="time"
                      value={formSettings.shift_pagi_start}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, shift_pagi_start: e.target.value })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-300 text-xs font-mono bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 mb-0.5">Batas</label>
                    <input
                      type="time"
                      value={formSettings.shift_pagi_deadline}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, shift_pagi_deadline: e.target.value })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-300 text-xs font-mono bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 mb-0.5">Pulang</label>
                    <input
                      type="time"
                      value={formSettings.shift_pagi_end}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, shift_pagi_end: e.target.value })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-300 text-xs font-mono bg-white"
                    />
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-xs font-bold text-slate-800">Shift Sore</p>
                <div className="grid grid-cols-3 gap-1.5">
                  <div>
                    <label className="block text-[10px] text-slate-600 mb-0.5">Masuk</label>
                    <input
                      type="time"
                      value={formSettings.shift_sore_start}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, shift_sore_start: e.target.value })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-300 text-xs font-mono bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 mb-0.5">Batas</label>
                    <input
                      type="time"
                      value={formSettings.shift_sore_deadline}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, shift_sore_deadline: e.target.value })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-300 text-xs font-mono bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 mb-0.5">Pulang</label>
                    <input
                      type="time"
                      value={formSettings.shift_sore_end}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, shift_sore_end: e.target.value })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-300 text-xs font-mono bg-white"
                    />
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="text-xs font-bold text-slate-800">Shift Malam (Lintas Hari)</p>
                <div className="grid grid-cols-3 gap-1.5">
                  <div>
                    <label className="block text-[10px] text-slate-600 mb-0.5">Masuk</label>
                    <input
                      type="time"
                      value={formSettings.shift_malam_start}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, shift_malam_start: e.target.value })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-300 text-xs font-mono bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 mb-0.5">Batas</label>
                    <input
                      type="time"
                      value={formSettings.shift_malam_deadline}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, shift_malam_deadline: e.target.value })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-300 text-xs font-mono bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 mb-0.5">Pulang</label>
                    <input
                      type="time"
                      value={formSettings.shift_malam_end}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, shift_malam_end: e.target.value })
                      }
                      className="w-full h-8 px-1.5 rounded border border-slate-300 text-xs font-mono bg-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {settingsMsg && (
            <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
              {settingsMsg}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="h-10 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
            >
              {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </div>
        </form>

        {/* Master Data GPS Pustu / Polindes Desa */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                <MapPin className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Data Titik Koordinat GPS Pustu / Polindes
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Kelola lokasi GPS dan radius absensi tiap Pustu/Polindes desa. Koordinat dapat disinkronkan otomatis ke pegawai yang bertugas di lokasi tersebut.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleUseCurrentGpsForPustu}
              className="h-9 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-emerald-700" />
              <span>Gunakan GPS Saya Saat Ini</span>
            </button>
          </div>

          <form
            onSubmit={handleSavePustuLocation}
            className="p-6 border-b border-slate-100 bg-slate-50/60 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800">
                {editingPustuId !== null
                  ? 'Ubah Lokasi GPS Pustu / Polindes'
                  : 'Tambah Lokasi GPS Pustu / Polindes Baru'}
              </p>
              {editingPustuId !== null && (
                <button
                  type="button"
                  onClick={resetPustuForm}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Batal Ubah
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Pustu / Polindes
                </label>
                <input
                  type="text"
                  required
                  value={pustuName}
                  onChange={(e) => setPustuName(e.target.value)}
                  placeholder="Contoh: Pustu Desa Ketanggung"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Latitude
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={pustuLat}
                  onChange={(e) => setPustuLat(e.target.value)}
                  placeholder="-8.2155"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Longitude
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={pustuLng}
                  onChange={(e) => setPustuLng(e.target.value)}
                  placeholder="111.1421"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Radius (meter)
                </label>
                <input
                  type="number"
                  min={25}
                  max={10000}
                  required
                  value={pustuRadius}
                  onChange={(e) => setPustuRadius(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={pustuSyncEmployees}
                  onChange={(e) => setPustuSyncEmployees(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-emerald-700"
                />
                <span>
                  Sinkronkan koordinat ke pegawai Pustu/Polindes dengan nama lokasi yang sama
                </span>
              </label>

              <button
                type="submit"
                disabled={savingPustu}
                className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {savingPustu
                    ? 'Menyimpan...'
                    : editingPustuId !== null
                      ? 'Perbarui Lokasi'
                      : 'Simpan Lokasi'}
                </span>
              </button>
            </div>

            {pustuMsg && (
              <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                {pustuMsg}
              </p>
            )}
            {pustuError && (
              <p className="text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-3">
                {pustuError}
              </p>
            )}
          </form>

          {loadingPustu && pustuLocations.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Memuat daftar lokasi GPS Pustu / Polindes...
            </div>
          ) : pustuLocations.length === 0 ? (
            <div className="p-8 text-center space-y-1">
              <p className="text-sm font-semibold text-slate-800">
                Belum ada titik GPS Pustu / Polindes tersimpan
              </p>
              <p className="text-xs text-slate-500">
                Tambahkan nama Pustu atau Polindes desa beserta koordinat Latitude, Longitude, dan radius di formulir atas.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold text-slate-600">
                    <th className="py-3 px-4">Nama Pustu / Polindes</th>
                    <th className="py-3 px-4">Koordinat GPS</th>
                    <th className="py-3 px-4 text-right">Radius</th>
                    <th className="py-3 px-4 text-right">Pegawai</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {pustuLocations.map((loc) => (
                    <tr key={loc.id} className="hover:bg-emerald-50/35 transition-colors">
                      <td className="py-2.5 px-4 font-semibold text-slate-900">
                        {loc.name}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {loc.lat.toFixed(6)}, {loc.lng.toFixed(6)}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {loc.radius_meters} m
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700 whitespace-nowrap">
                        {loc.employee_count ?? 0} pegawai
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleEditPustuLocation(loc)}
                            className="h-7 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Ubah</span>
                          </button>
                          {confirmDeletePustuId === loc.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeletePustuLocation(loc.id)}
                                className="h-7 px-2.5 rounded-md bg-rose-600 hover:bg-rose-700 text-[11px] font-semibold text-white cursor-pointer"
                              >
                                Hapus?
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePustuId(null)}
                                className="h-7 px-2 rounded-md border border-slate-200 text-[11px] text-slate-600 hover:bg-slate-50 cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePustuId(loc.id)}
                              className="h-7 px-2 rounded-md border border-rose-200 bg-white hover:bg-rose-50 text-[11px] font-semibold text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                              title="Hapus lokasi"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        </div>
      )}
    </div>
  );
};
