# Cek Nilai Praktikum 3 — SBD A

Web statis terenkripsi untuk mengecek nilai Praktikum 3 Sistem Basis Data (SBD A) secara mandiri menggunakan query SQL di browser. Data nilai setiap mahasiswa dienkripsi secara terpisah menggunakan kunci yang diturunkan dari NRP dan token pribadi, lalu didekripsi di sisi klien sebelum dimuat ke SQLite (`sql.js`).