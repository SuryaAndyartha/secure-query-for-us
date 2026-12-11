import { parse, stringify } from "@std/csv";
import { encrypt, fileId, generateToken, normalizeNrp } from "./crypto.ts";

const INPUT_CSV = "private/nilai.csv";
const TOKENS_CSV = "private/tokens.csv";
const OUTPUT_DIR = "site/data";
const DEFAULT_ASDOS_ID = 2;
const SOAL_COUNT = 10;

export interface NilaiRow {
  nrp: string;
  nama: string;
  kelas: string;
  skor: number[];
  penjelasan: string;
}

interface TokenRecord {
  nrp: string;
  nama: string;
  token: string;
  file: string;
}

/**
 * Meng-escape string untuk literal SQL SQLite agar aman terhadap tanda kutip tunggal
 * (misalnya nama "Ma'ruf" atau penjelasan yang mengandung apostrof).
 */
export function sqlQuote(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * Memvalidasi satu baris CSV nilai menjadi objek `NilaiRow`.
 */
function parseNilaiRow(raw: Record<string, string>, lineNumber: number): NilaiRow {
  const nrp = normalizeNrp(raw.nrp ?? "");
  const nama = (raw.nama ?? "").trim();
  const kelas = (raw.kelas ?? "").trim();
  const penjelasan = (raw.penjelasan ?? "").trim();

  if (!nrp || !nama || !kelas) {
    throw new Error(`Baris ${lineNumber}: kolom nrp, nama, dan kelas wajib diisi.`);
  }

  const skor: number[] = [];
  for (let i = 1; i <= SOAL_COUNT; i++) {
    const col = `s${i}`;
    const rawVal = (raw[col] ?? "").trim();
    const num = Number(rawVal);
    if (rawVal === "" || !Number.isFinite(num) || num < 0 || num > 100) {
      throw new Error(
        `Baris ${lineNumber} (NRP ${nrp}): nilai kolom '${col}' tidak valid ("${rawVal}"), harus angka 0..100.`,
      );
    }
    skor.push(num);
  }

  return { nrp, nama, kelas, skor, penjelasan };
}

/**
 * Membangun skrip DML SQL untuk satu mahasiswa:
 * - 1 baris ke `mahasiswa`
 * - 10 baris ke `penilaian`
 * - 1 baris ke `evaluasi`
 */
export function buildStudentDml(row: NilaiRow): string {
  const lines: string[] = [];

  lines.push(
    `INSERT INTO mahasiswa (nrp, nama, kelas) VALUES (${sqlQuote(row.nrp)}, ${sqlQuote(row.nama)}, ${sqlQuote(row.kelas)});`,
  );

  for (let i = 0; i < row.skor.length; i++) {
    const idSoal = i + 1;
    lines.push(
      `INSERT INTO penilaian (nrp, id_soal, skor) VALUES (${sqlQuote(row.nrp)}, ${idSoal}, ${row.skor[i]});`,
    );
  }

  lines.push(
    `INSERT INTO evaluasi (nrp, id_asdos, penjelasan) VALUES (${sqlQuote(row.nrp)}, ${DEFAULT_ASDOS_ID}, ${sqlQuote(row.penjelasan)});`,
  );

  return lines.join("\n") + "\n";
}

/**
 * Membaca token yang sudah ada di `private/tokens.csv` (jika file ada)
 * supaya token mahasiswa tidak berubah ketika nilai diperbarui.
 */
async function loadExistingTokens(path: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const content = await Deno.readTextFile(path);
    const records = parse(content, { skipFirstRow: true }) as Record<string, string>[];
    for (const rec of records) {
      const nrp = normalizeNrp(rec.nrp ?? "");
      const token = (rec.token ?? "").trim();
      if (nrp && token) {
        map.set(nrp, token);
      }
    }
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) {
      throw err;
    }
  }
  return map;
}

/**
 * Menghapus file `.bin` lama di `site/data/` agar tidak ada file usang tersisa
 * (file non-.bin seperti `.gitkeep` dibiarkan).
 */
async function cleanOldBinFiles(dir: string): Promise<void> {
  await Deno.mkdir(dir, { recursive: true });
  for await (const entry of Deno.readDir(dir)) {
    if (entry.isFile && entry.name.endsWith(".bin")) {
      await Deno.remove(`${dir}/${entry.name}`);
    }
  }
}

async function main(): Promise<void> {
  const csvText = await Deno.readTextFile(INPUT_CSV);
  const rawRows = parse(csvText, { skipFirstRow: true }) as Record<string, string>[];

  if (rawRows.length === 0) {
    throw new Error(`${INPUT_CSV} kosong atau tidak memiliki baris data.`);
  }

  // Validasi semua baris dulu sebelum menulis file apa pun (fail-fast)
  const seenNrp = new Set<string>();
  const rows: NilaiRow[] = [];
  for (let i = 0; i < rawRows.length; i++) {
    const row = parseNilaiRow(rawRows[i], i + 2); // +2 karena baris 1 adalah header
    if (seenNrp.has(row.nrp)) {
      throw new Error(`NRP duplikat ditemukan di ${INPUT_CSV}: ${row.nrp}`);
    }
    seenNrp.add(row.nrp);
    rows.push(row);
  }

  const existingTokens = await loadExistingTokens(TOKENS_CSV);
  await cleanOldBinFiles(OUTPUT_DIR);

  const tokenRecords: TokenRecord[] = [];
  let reusedCount = 0;
  let createdCount = 0;

  for (const row of rows) {
    let token = existingTokens.get(row.nrp);
    let status: string;
    if (token) {
      reusedCount++;
      status = "token lama";
    } else {
      token = generateToken();
      createdCount++;
      status = "token baru";
    }

    const dml = buildStudentDml(row);
    const id = await fileId(row.nrp, token);
    const encrypted = await encrypt(dml, row.nrp, token);

    const fileName = `${id}.bin`;
    await Deno.writeFile(`${OUTPUT_DIR}/${fileName}`, encrypted);

    tokenRecords.push({
      nrp: row.nrp,
      nama: row.nama,
      token,
      file: fileName,
    });

    console.log(
      `[OK] ${row.nrp} (${status}) -> ${OUTPUT_DIR}/${fileName} (${encrypted.byteLength} byte)`,
    );
  }

  const tokensCsvContent = stringify(tokenRecords, {
    columns: ["nrp", "nama", "token", "file"],
  });
  await Deno.writeTextFile(TOKENS_CSV, tokensCsvContent);

  console.log(
    `\nSelesai: ${rows.length} mahasiswa diproses (${createdCount} token baru, ${reusedCount} token lama dipakai ulang).`,
  );
  console.log(`Daftar token disimpan di ${TOKENS_CSV} (PRIVAT - jangan di-commit).`);
}

if (import.meta.main) {
  await main();
}
