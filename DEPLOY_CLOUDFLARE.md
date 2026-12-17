# Panduan Deploy GitHub -> Cloudflare Workers + D1 (Tanpa Firebase & Tanpa R2)

Aplikasi **SIPRESENSI UPT Puskesmas Kebonagung Pacitan** siap dijalankan di **Cloudflare Workers + Assets** (`run_worker_first = true`) dan database **Cloudflare D1**.

## 1. Buat Database D1 di Cloudflare
Jalankan sekali dari terminal (atau buat lewat Dashboard Cloudflare -> **Storage & Databases -> D1 SQL Database**):

```bash
npx wrangler login
npx wrangler d1 create sipresensipkmkba
```

Salin `database_id` yang muncul, lalu tempelkan ke file `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "sipresensipkmkba"
database_id = "52657c63-9cbf-41a9-a0b7-e2f11d5f87ee"
migrations_dir = "migrations"
```

## 2. Hubungkan GitHub ke Cloudflare Workers
1. Push repository ini ke GitHub.
2. Buka **Cloudflare Dashboard -> Compute (Workers) -> Create -> Import a repository**.
3. Pilih repository GitHub aplikasi ini.
4. Atur **Build & Deploy Settings**:
   - **Build command**: `npm run build`
   - **Deploy command**:
     ```bash
     npx wrangler d1 migrations apply sipresensipkmkba --remote && npx wrangler deploy
     ```
5. *(Opsional)* Di menu **Settings -> Variables and Secrets**, tambahkan secret jika ingin mengunci login Admin lewat environment:
   - `SESSION_SECRET` (acak minimal 32 karakter; jika belum diisi, sistem otomatis membuat secret acak tersimpan aman di D1)
   - `ADMIN_NIP` dan `ADMIN_PASSCODE` (opsional; jika dikosongkan, Admin pertama dapat dibuat langsung dari layar awal aplikasi)

## 3. Pengujian Lokal Cloudflare (Opsional)
```bash
npm run cf:migrate:local
npm run cf:dev
```
