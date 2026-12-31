let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `Permintaan gagal (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export async function downloadExcelFile(
  year: number,
  month: number,
  scope: 'auto' | 'me' = 'auto',
  date?: string
): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const dateParam = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `&date=${date}` : '';
  const res = await fetch(
    `/api/reports/export?year=${year}&month=${month}&scope=${scope}${dateParam}`,
    { headers }
  );
  if (!res.ok) {
    throw new Error('Gagal mengunduh file Excel rekapitulasi.');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = date
    ? `Rekap_Absensi_Puskesmas_Kebonagung_${date}.xlsx`
    : `Rekap_Absensi_Puskesmas_Kebonagung_${year}_${String(month).padStart(2, '0')}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export async function downloadEmployeeTemplateExcel(
  withExistingData = false
): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch(
    `/api/users/template${withExistingData ? '?with_data=1' : ''}`,
    { headers }
  );
  if (!res.ok) {
    throw new Error('Gagal mengunduh format dokumen pegawai.');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = withExistingData
    ? 'Data_Pegawai_Puskesmas_Kebonagung.xlsx'
    : 'Format_Data_Pegawai_Puskesmas_Kebonagung.xlsx';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export interface GpsPosition {
  lat: number;
  lng: number;
  accuracy: number;
}

export function getBrowserGps(): Promise<GpsPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Perangkat atau browser ini tidak mendukung GPS Geolocation.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error(
              'Izin akses lokasi GPS ditolak. Aktifkan izin lokasi browser untuk melanjutkan absensi.'
            )
          );
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('Waktu pencarian sinyal GPS habis. Coba muat ulang lokasi.'));
        } else {
          reject(new Error('Gagal mendapatkan koordinat GPS saat ini.'));
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 10000,
      }
    );
  });
}

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function formatDateId(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}
