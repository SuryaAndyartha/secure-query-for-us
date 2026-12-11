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
  (2, 'SBDA02', '@AsdosTerbaikBernamaSurya');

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

-- Data decoy fiktif (15 noise terenkripsi dengan skor acak agar mahasiswa memfilter dengan WHERE)
INSERT INTO mahasiswa (nrp, nama, kelas) VALUES
  ('ENC-7F3A19', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-2B9C04', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-91D4E2', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-4E8A77', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-C305B8', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-8A12F6', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-5D64C1', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-E07B39', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-19FA82', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-6C4E50', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-B829D3', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-3F70A5', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-D418E9', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-0A95C7', '[TERENKRIPSI]', 'SBD A'),
  ('ENC-F631B4', '[TERENKRIPSI]', 'SBD A');

INSERT INTO penilaian (nrp, id_soal, skor) VALUES
  ('ENC-7F3A19', 1, 95),  ('ENC-7F3A19', 2, 100), ('ENC-7F3A19', 3, 85),  ('ENC-7F3A19', 4, 80),  ('ENC-7F3A19', 5, 75),
  ('ENC-7F3A19', 6, 90),  ('ENC-7F3A19', 7, 70),  ('ENC-7F3A19', 8, 65),  ('ENC-7F3A19', 9, 60),  ('ENC-7F3A19', 10, 55),
  ('ENC-2B9C04', 1, 100), ('ENC-2B9C04', 2, 90),  ('ENC-2B9C04', 3, 100), ('ENC-2B9C04', 4, 85),  ('ENC-2B9C04', 5, 80),
  ('ENC-2B9C04', 6, 75),  ('ENC-2B9C04', 7, 85),  ('ENC-2B9C04', 8, 70),  ('ENC-2B9C04', 9, 50),  ('ENC-2B9C04', 10, 60),
  ('ENC-91D4E2', 1, 80),  ('ENC-91D4E2', 2, 85),  ('ENC-91D4E2', 3, 75),  ('ENC-91D4E2', 4, 70),  ('ENC-91D4E2', 5, 65),
  ('ENC-91D4E2', 6, 60),  ('ENC-91D4E2', 7, 55),  ('ENC-91D4E2', 8, 50),  ('ENC-91D4E2', 9, 45),  ('ENC-91D4E2', 10, 40),
  ('ENC-4E8A77', 1, 100), ('ENC-4E8A77', 2, 100), ('ENC-4E8A77', 3, 95),  ('ENC-4E8A77', 4, 90),  ('ENC-4E8A77', 5, 95),
  ('ENC-4E8A77', 6, 85),  ('ENC-4E8A77', 7, 90),  ('ENC-4E8A77', 8, 80),  ('ENC-4E8A77', 9, 85),  ('ENC-4E8A77', 10, 75),
  ('ENC-C305B8', 1, 90),  ('ENC-C305B8', 2, 80),  ('ENC-C305B8', 3, 85),  ('ENC-C305B8', 4, 75),  ('ENC-C305B8', 5, 70),
  ('ENC-C305B8', 6, 80),  ('ENC-C305B8', 7, 65),  ('ENC-C305B8', 8, 60),  ('ENC-C305B8', 9, 55),  ('ENC-C305B8', 10, 50),
  ('ENC-8A12F6', 1, 100), ('ENC-8A12F6', 2, 95),  ('ENC-8A12F6', 3, 90),  ('ENC-8A12F6', 4, 100), ('ENC-8A12F6', 5, 85),
  ('ENC-8A12F6', 6, 90),  ('ENC-8A12F6', 7, 80),  ('ENC-8A12F6', 8, 75),  ('ENC-8A12F6', 9, 70),  ('ENC-8A12F6', 10, 85),
  ('ENC-5D64C1', 1, 85),  ('ENC-5D64C1', 2, 90),  ('ENC-5D64C1', 3, 80),  ('ENC-5D64C1', 4, 70),  ('ENC-5D64C1', 5, 75),
  ('ENC-5D64C1', 6, 65),  ('ENC-5D64C1', 7, 60),  ('ENC-5D64C1', 8, 55),  ('ENC-5D64C1', 9, 40),  ('ENC-5D64C1', 10, 45),
  ('ENC-E07B39', 1, 100), ('ENC-E07B39', 2, 100), ('ENC-E07B39', 3, 100), ('ENC-E07B39', 4, 95),  ('ENC-E07B39', 5, 90),
  ('ENC-E07B39', 6, 95),  ('ENC-E07B39', 7, 85),  ('ENC-E07B39', 8, 90),  ('ENC-E07B39', 9, 80),  ('ENC-E07B39', 10, 90),
  ('ENC-19FA82', 1, 75),  ('ENC-19FA82', 2, 80),  ('ENC-19FA82', 3, 70),  ('ENC-19FA82', 4, 65),  ('ENC-19FA82', 5, 60),
  ('ENC-19FA82', 6, 70),  ('ENC-19FA82', 7, 50),  ('ENC-19FA82', 8, 45),  ('ENC-19FA82', 9, 55),  ('ENC-19FA82', 10, 40),
  ('ENC-6C4E50', 1, 95),  ('ENC-6C4E50', 2, 90),  ('ENC-6C4E50', 3, 85),  ('ENC-6C4E50', 4, 80),  ('ENC-6C4E50', 5, 85),
  ('ENC-6C4E50', 6, 75),  ('ENC-6C4E50', 7, 75),  ('ENC-6C4E50', 8, 65),  ('ENC-6C4E50', 9, 60),  ('ENC-6C4E50', 10, 70),
  ('ENC-B829D3', 1, 100), ('ENC-B829D3', 2, 85),  ('ENC-B829D3', 3, 90),  ('ENC-B829D3', 4, 80),  ('ENC-B829D3', 5, 70),
  ('ENC-B829D3', 6, 85),  ('ENC-B829D3', 7, 75),  ('ENC-B829D3', 8, 60),  ('ENC-B829D3', 9, 65),  ('ENC-B829D3', 10, 55),
  ('ENC-3F70A5', 1, 90),  ('ENC-3F70A5', 2, 95),  ('ENC-3F70A5', 3, 85),  ('ENC-3F70A5', 4, 90),  ('ENC-3F70A5', 5, 80),
  ('ENC-3F70A5', 6, 80),  ('ENC-3F70A5', 7, 70),  ('ENC-3F70A5', 8, 75),  ('ENC-3F70A5', 9, 65),  ('ENC-3F70A5', 10, 60),
  ('ENC-D418E9', 1, 80),  ('ENC-D418E9', 2, 75),  ('ENC-D418E9', 3, 85),  ('ENC-D418E9', 4, 70),  ('ENC-D418E9', 5, 65),
  ('ENC-D418E9', 6, 60),  ('ENC-D418E9', 7, 65),  ('ENC-D418E9', 8, 50),  ('ENC-D418E9', 9, 45),  ('ENC-D418E9', 10, 50),
  ('ENC-0A95C7', 1, 100), ('ENC-0A95C7', 2, 95),  ('ENC-0A95C7', 3, 95),  ('ENC-0A95C7', 4, 85),  ('ENC-0A95C7', 5, 90),
  ('ENC-0A95C7', 6, 85),  ('ENC-0A95C7', 7, 80),  ('ENC-0A95C7', 8, 70),  ('ENC-0A95C7', 9, 75),  ('ENC-0A95C7', 10, 65),
  ('ENC-F631B4', 1, 85),  ('ENC-F631B4', 2, 90),  ('ENC-F631B4', 3, 80),  ('ENC-F631B4', 4, 75),  ('ENC-F631B4', 5, 70),
  ('ENC-F631B4', 6, 75),  ('ENC-F631B4', 7, 65),  ('ENC-F631B4', 8, 60),  ('ENC-F631B4', 9, 50),  ('ENC-F631B4', 10, 55);

INSERT INTO evaluasi (nrp, id_asdos, penjelasan) VALUES
  ('ENC-7F3A19', 2, 'AES-256-GCM: 9f4c2a7e1b80d3a5c6e1f2094a7b8d12'),
  ('ENC-2B9C04', 2, 'AES-256-GCM: 3a81e04f7c92b615d804e3a71f5c29b0'),
  ('ENC-91D4E2', 2, 'AES-256-GCM: 6d19b5c80e47a3f291c6d0e84b7a51f3'),
  ('ENC-4E8A77', 2, 'AES-256-GCM: c207f4a91d63e8b50a4f9c27e1d6b834'),
  ('ENC-C305B8', 2, 'AES-256-GCM: 5e93d1b48a06f7c23e58a9d14c0b72e6'),
  ('ENC-8A12F6', 2, 'AES-256-GCM: 1b74e8c20f95a3d648c1e7b02a9f53d8'),
  ('ENC-5D64C1', 2, 'AES-256-GCM: 84c0f3a17e29b6d50c84a1f93e6b27d4'),
  ('ENC-E07B39', 2, 'AES-256-GCM: 4f28a9d63c71e0b58a3d7f126c9e40b1'),
  ('ENC-19FA82', 2, 'AES-256-GCM: a761c4e92d08f5b31e96c2a47d0b83f5'),
  ('ENC-6C4E50', 2, 'AES-256-GCM: 70e5b2f84a13c9d62f81e4b70a3c65d9'),
  ('ENC-B829D3', 2, 'AES-256-GCM: d934f6a08b52e1c74d09b3f61e8a24c0'),
  ('ENC-3F70A5', 2, 'AES-256-GCM: 2c87d1e59f40a6b38e15c7d20f94a6b8'),
  ('ENC-D418E9', 2, 'AES-256-GCM: f159a3c70e84b2d69a40f8c13e7b52d0'),
  ('ENC-0A95C7', 2, 'AES-256-GCM: 06b2e8d41c79f3a50b68d2e94c1f73a2'),
  ('ENC-F631B4', 2, 'AES-256-GCM: e340c9f15a62d8b71c53a9e06f2b48d1');