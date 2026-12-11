# Threat Model — Web Cek Nilai Praktikum 3 (SBD A)

Dokumen ini menjelaskan aset yang dilindungi, ancaman yang diperhitungkan, mekanisme mitigasi yang diterapkan, serta hal-hal yang secara sadar berada di luar cakupan sistem.

## 1. Gambaran Sistem & Prinsip Dasar

Sistem ini berjalan sepenuhnya sebagai situs statis di GitHub Pages tanpa server/backend. Seluruh kode sumber, skema tabel (`site/schema.sql`), dan berkas terenkripsi (`site/data/*.bin`) bersifat **publik** dan diasumsikan dapat diunduh oleh siapa saja.

Sesuai **Prinsip Kerckhoffs**, keamanan sistem tidak bergantung pada kerahasiaan kode atau algoritma, melainkan semata-mata pada kerahasiaan **token pribadi** masing-masing mahasiswa.

## 2. Aset yang Dilindungi

- Skor per soal (`penilaian`) milik setiap mahasiswa.
- Nilai akhir hasil agregasi per mahasiswa.
- Catatan evaluasi (`evaluasi`) milik setiap mahasiswa.
- Berkas sumber lokal di laptop asisten (`private/nilai.csv` dan `private/tokens.csv`).

## 3. Model Penyerang (*Threat Actors*)

1. **Mahasiswa lain / pihak luar pasif** yang mengunduh seluruh isi repositori publik dan mencoba membaca nilai mahasiswa lain.
2. **Penyerang *offline brute-force*** yang mencoba menebak token mahasiswa terhadap berkas `.bin` yang sudah diunduh.
3. **Penyerang aktif di sisi web/distribusi** yang mencoba memodifikasi berkas `.bin`, menyisipkan skrip (XSS), atau memanfaatkan kompromi CDN pihak ketiga.

## 4. Ringkasan Ancaman & Mitigasi

| Ancaman | Mitigasi yang Diterapkan |
|---|---|
| Membaca nilai mahasiswa lain dari berkas publik | Setiap mahasiswa dienkripsi terpisah dengan **AES-256-GCM** menggunakan kunci yang diturunkan dari kombinasi `NRP + token`. |
| *Offline brute-force* terhadap token | Token berupa 10 karakter **Crockford Base32** (~50 bit entropi) dibuat dengan CSPRNG (`crypto.getRandomValues`), dikombinasikan dengan **PBKDF2-HMAC-SHA256 sebanyak 600.000 iterasi** dan *salt* acak 16 byte per berkas. |
| Mengaitkan nama berkas `.bin` ke NRP tertentu | Nama berkas berupa `hex(SHA-256("file:" + nrp + ":" + token))` dengan *domain separation* (`"file:"` vs `"key:"`) agar tidak dapat dikaitkan ke NRP tanpa mengetahui token. |
| *Length leakage* (menebak isi atau panjang catatan dari ukuran berkas) | Plaintext SQL di-*pad* ke ukuran tetap **4.096 byte** sebelum enkripsi, sehingga setiap berkas `.bin` selalu berukuran tepat **4.141 byte**. |
| Modifikasi atau pemalsuan isi `.bin` | **AES-256-GCM** menyertakan *authentication tag* 128-bit dan byte versi (`0x01`) sebagai AAD. IV acak 12 byte dibuat baru setiap kali enkripsi. Perubahan 1 bit saja langsung menggagalkan dekripsi. |
| Enumerasi NRP yang terdaftar | Kegagalan `fetch` (404) maupun kegagalan dekripsi menampilkan pesan yang sama persis: `"NRP atau token salah."`. |
| XSS, injeksi skrip, dan eksfiltrasi data di browser | Rendering tabel dan PDM memakai `textContent` / DOM SVG (tanpa `innerHTML`), dilindungi **Content Security Policy (CSP)** ketat (`default-src 'none'`, `style-src 'self'`, `connect-src 'self' https://cdnjs.cloudflare.com`, `form-action 'none'`). |
| Kompromi skrip `sql.js` dari CDN | Tag `<script>` CDN dilengkapi **Subresource Integrity (SRI)** `sha512` dan `crossorigin="anonymous"`. |
| Data mentah (`nilai.csv` / `tokens.csv`) ter-commit ke Git | Diblokir berlapis oleh `.gitignore` (`private/`, `*.csv`) dan Git pre-commit hook (`.githooks/pre-commit`). |

## 5. Di Luar Cakupan (*Out of Scope*)

- **Mahasiswa membagikan tokennya sendiri:** Jika mahasiswa memberikan tokennya ke orang lain, hanya datanya sendiri yang dapat dibuka. Risiko tersebut menjadi tanggung jawab pemilik token.
- **Jumlah mahasiswa terlihat dari banyaknya berkas `.bin`:** Tidak dianggap sensitif karena jumlah peserta kelas sudah diketahui bersama.
- **Kompromi perangkat klien:** Malware atau ekstensi browser berbahaya pada perangkat mahasiswa berada di luar kendali situs statis.
- **Baris *decoy* pada `site/schema.sql`:** Seluruh baris berawalan `ENC-` adalah data fiktif untuk latihan `WHERE` dan tidak memuat data mahasiswa asli.

## 6. Risiko Operasional & Prosedur Aman (Asisten)

Kelemahan paling realistis pada sistem seperti ini bersifat operasional, bukan kriptografis:

1. **Aktifkan pre-commit hook** sebelum mulai bekerja:
   ```zsh
   chmod +x .githooks/pre-commit
   git config core.hooksPath .githooks
   ```
2. **Jangan pernah** menggunakan `git add -f` pada folder `private/` atau berkas `.csv`.
3. **Kirim token hanya lewat chat pribadi** ke masing-masing mahasiswa, bukan di grup kelas.
4. Saat melakukan pembaruan nilai, simpan tetap `private/tokens.csv` agar token lama dipakai ulang dan file `.bin` dienkripsi ulang dengan *salt* serta IV baru.
