PRAGMA foreign_keys = ON;

CREATE TABLE mahasiswa (
  nrp TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  kelas TEXT NOT NULL
);

CREATE TABLE asdos (
  id_asdos INTEGER PRIMARY KEY,
  kode_asdos TEXT UNIQUE NOT NULL,
  nama_asdos TEXT NOT NULL
);

CREATE TABLE soal (
  id_soal INTEGER PRIMARY KEY,
  nomor INTEGER NOT NULL UNIQUE,
  tipe TEXT NOT NULL CHECK (tipe IN ('easy', 'medium', 'hard')),
  bobot REAL NOT NULL CHECK (bobot > 0)
);

CREATE TABLE penilaian (
  id_penilaian INTEGER PRIMARY KEY AUTOINCREMENT,
  nrp TEXT NOT NULL REFERENCES mahasiswa(nrp),
  id_soal INTEGER NOT NULL REFERENCES soal(id_soal),
  skor REAL NOT NULL CHECK (skor >= 0 AND skor <= 100),
  UNIQUE (nrp, id_soal)
);

CREATE TABLE evaluasi (
  id_evaluasi INTEGER PRIMARY KEY AUTOINCREMENT,
  nrp TEXT NOT NULL UNIQUE REFERENCES mahasiswa(nrp),
  id_asdos INTEGER NOT NULL REFERENCES asdos(id_asdos),
  penjelasan TEXT NOT NULL
);

-- Data referensi (tidak rahasia)
INSERT INTO asdos (id_asdos, kode_asdos, nama_asdos) VALUES
  (1, 'SBDA02', '@AsdosTerbaikBernamaSurya');

INSERT INTO soal (id_soal, nomor, tipe, bobot) VALUES
  (1,  1,  'easy',   5),
  (2,  2,  'easy',   5),
  (3,  3,  'easy',   6),
  (4,  4,  'medium', 8),
  (5,  5,  'medium', 10),
  (6,  6,  'medium', 10),
  (7,  7,  'medium', 11),
  (8,  8,  'hard',   14),
  (9,  9,  'hard',   14),
  (10, 10, 'hard',   17);