# Cek Nilai Praktikum 3 — SBD A

Web statis terenkripsi untuk mengecek nilai Praktikum 3 Sistem Basis Data (SBD A) secara mandiri menggunakan query SQL di browser. Setiap mahasiswa hanya dapat mendekripsi dan men-query nilainya sendiri menggunakan NRP dan token pribadi, tanpa memerlukan server/backend.

## Uji Coba (Akun Dummy)

Untuk mencoba langsung di web tanpa nilai asli, gunakan akun dummy berikut:

- **NRP:** `5025271001`
- **Token:** `DTZCW-2X98W`

## Arsitektur Singkat

```text
private/nilai.csv  -->  generator/generate.ts (Deno, lokal)
                            |--> site/data/<hash>.bin   (publik, terenkripsi)
                            |--> private/tokens.csv     (privat, di laptop asisten)

Browser mahasiswa:
  NRP + Token --> fetch data/<hash>.bin --> dekripsi (WebCrypto)
              --> muat schema.sql + DML ke SQLite (sql.js in-memory)
              --> PDM interaktif + editor query SQL
```

## Fitur Utama

- **Enkripsi per mahasiswa (client-side):** AES-256-GCM + PBKDF2-HMAC-SHA256 (600.000 iterasi) + padding ukuran tetap 4.096 byte + nama berkas hash SHA-256. Detail keamanan tertulis di [THREAT_MODEL.md](./THREAT_MODEL.md).
- **Modul kriptografi bersama:** `generator/crypto.ts` murni memakai WebCrypto API standar sehingga identik antara generator (Deno) dan browser.
- **SQLite di browser (`sql.js`):** Mahasiswa menjalankan query SQL (`JOIN`, `WHERE`, `SUM`, `GROUP BY`, dll.) langsung di memori browser, lengkap dengan tombol **Reset DB**.
- **PDM interaktif:** Membaca skema langsung dari SQLite (`PRAGMA`), mendukung geser/zoom kotak tabel, sorotan relasi FK-PK, dan klik tabel/kolom untuk menyisipkan ke editor SQL.
- **Data *decoy* & Hint bertahap:** Menyertakan data umpan fiktif agar mahasiswa tetap menggunakan `WHERE`, serta dialog hint bertahap.

## Struktur Folder

```text
.
├── generator/
│   ├── crypto.ts          # Modul enkripsi/dekripsi bersama (WebCrypto)
│   ├── crypto_test.ts     # Unit test kriptografi
│   └── generate.ts        # Generator CSV -> site/data/*.bin + private/tokens.csv
├── site/                  # Berkas statis untuk GitHub Pages
│   ├── index.html         # Antarmuka web + CSP + SRI
│   ├── style.css          # Styling halaman & PDM
│   ├── app.ts / app.js    # Logika aplikasi & hasil bundle browser
│   ├── pdm.ts             # Renderer PDM dinamis (SVG)
│   ├── schema.sql         # DDL 5 tabel + data referensi & decoy fiktif
│   └── data/*.bin         # Data nilai terenkripsi per mahasiswa
├── private/               # Privat (diabaikan .gitignore & pre-commit hook)
│   ├── nilai.csv          # Sumber nilai mahasiswa
│   └── tokens.csv         # Daftar token per mahasiswa
├── .githooks/pre-commit   # Penjaga agar private/ dan *.csv tidak ter-commit
├── deno.json              # Konfigurasi Deno & daftar task
└── THREAT_MODEL.md        # Analisis ancaman & mitigasi keamanan
```

## Panduan Penggunaan (Asisten)

### 1. Setup awal (sekali saja)
Aktifkan pre-commit hook untuk mencegah berkas sensitif masuk ke Git:

```zsh
chmod +x .githooks/pre-commit
git config core.hooksPath .githooks
```

### 2. Menjalankan unit test kriptografi
```zsh
deno task test generator/crypto_test.ts
```

### 3. Mengenkripsi nilai dari `private/nilai.csv`
Isi `private/nilai.csv` dengan kolom `nrp,nama,kelas,s1..s10,penjelasan`, lalu jalankan:

```zsh
deno task generate
```

Token baru otomatis dibuat untuk NRP baru dan **token lama dipakai ulang** dari `private/tokens.csv` jika nilai diperbarui.

### 4. Build & preview lokal
```zsh
deno task build
deno task serve
```

Buka `http://localhost:8000` di browser untuk menguji dengan pasangan NRP dan token dari `private/tokens.csv`.

## Keamanan

Baca [THREAT_MODEL.md](./THREAT_MODEL.md) untuk penjelasan lengkap mengenai aset, ancaman, mitigasi, dan batasan sistem.
