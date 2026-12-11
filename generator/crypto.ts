// Modul kriptografi bersama untuk generator (Deno) dan web client (browser).
// Hanya memakai WebCrypto API standar agar 100% kompatibel di kedua sisi.

export const FORMAT_VERSION = 1;
export const SALT_LENGTH = 16; // 128 bit
export const IV_LENGTH = 12; // 96 bit (standar optimal untuk AES-GCM)
export const GCM_TAG_LENGTH = 16; // 128 bit authentication tag
export const PBKDF2_ITERATIONS = 600_000;
export const PADDED_SIZE = 4096; // Ukuran tetap plaintext (byte) untuk cegah length leakage
export const TOKEN_LENGTH = 10; // 10 karakter Crockford Base32 = 50 bit entropi

// Alfabet Crockford Base32: 32 karakter tanpa I, L, O, U agar tidak tertukar saat dibaca/diketik
const CROCKFORD_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Membuat token acak 10 karakter Crockford Base32 memakai CSPRNG,
 * diformat dengan tanda hubung di tengah (contoh: "K7QM8-2XDPA").
 */
export function generateToken(): string {
  const randomBytes = new Uint8Array(TOKEN_LENGTH);
  crypto.getRandomValues(randomBytes);

  let raw = "";
  for (let i = 0; i < TOKEN_LENGTH; i++) {
    // 256 habis dibagi 32 (256 = 8 * 32), jadi operasi & 31 bebas dari modulo bias
    raw += CROCKFORD_ALPHABET[randomBytes[i] & 31];
  }
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/**
 * Menormalisasi token masukan mahasiswa agar ramah typo sesuai aturan Crockford Base32:
 * - hapus spasi dan tanda hubung
 * - ubah ke huruf besar
 * - petakan O -> 0, serta I/L -> 1
 */
export function normalizeToken(token: string): string {
  return token
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
}

/**
 * Menormalisasi NRP (menghapus spasi berlebih di awal/akhir).
 */
export function normalizeNrp(nrp: string): string {
  return nrp.trim();
}

/**
 * Menghasilkan ID nama file `.bin` secara deterministik:
 * hex(SHA-256("file:" + nrp + ":" + normalizedToken)).
 * Awalan "file:" adalah domain separation agar nilainya terpisah dari turunan kunci.
 */
export async function fileId(nrp: string, token: string): Promise<string> {
  const material = `file:${normalizeNrp(nrp)}:${normalizeToken(token)}`;
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(material));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Menurunkan kunci AES-256-GCM dari kombinasi NRP + token + salt
 * memakai PBKDF2-HMAC-SHA256 sebanyak 600.000 iterasi.
 */
export async function deriveKey(
  nrp: string,
  token: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const material = `key:${normalizeNrp(nrp)}:${normalizeToken(token)}`;
  const baseKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(material),
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Mem-pad data menjadi tepat `targetSize` byte (default 4096 byte)
 * untuk mencegah kebocoran informasi lewat ukuran file (length leakage).
 * Format: [panjang asli 4B big-endian][data asli][byte 0x00 hingga targetSize].
 */
export function pad(
  data: Uint8Array,
  targetSize: number = PADDED_SIZE,
): Uint8Array<ArrayBuffer> {
  if (data.byteLength > targetSize - 4) {
    throw new Error(
      `Data terlalu besar (${data.byteLength} byte), maksimum ${targetSize - 4} byte.`,
    );
  }

  const padded = new Uint8Array(new ArrayBuffer(targetSize));
  const view = new DataView(padded.buffer);
  view.setUint32(0, data.byteLength, false); // big-endian
  padded.set(data, 4);
  return padded;
}

/**
 * Mengembalikan data asli dari buffer hasil `pad()`.
 */
export function unpad(padded: Uint8Array): Uint8Array {
  if (padded.byteLength < 4) {
    throw new Error("Buffer padding tidak valid.");
  }

  const view = new DataView(
    padded.buffer,
    padded.byteOffset,
    padded.byteLength,
  );
  const length = view.getUint32(0, false);

  if (length > padded.byteLength - 4) {
    throw new Error("Panjang data pada padding tidak valid.");
  }

  return padded.slice(4, 4 + length);
}

/**
 * Mengenkripsi plaintext UTF-8 menjadi paket biner `.bin`:
 * [versi 1B][salt 16B][iv 12B][ciphertext + tag GCM 16B]
 */
export async function encrypt(
  plaintext: string,
  nrp: string,
  token: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const salt = new Uint8Array(new ArrayBuffer(SALT_LENGTH));
  const iv = new Uint8Array(new ArrayBuffer(IV_LENGTH));
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveKey(nrp, token, salt);
  const paddedPlaintext = pad(encoder.encode(plaintext));
  const aad = new Uint8Array([FORMAT_VERSION]);

  const ciphertextBuffer = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: aad,
      tagLength: GCM_TAG_LENGTH * 8,
    },
    key,
    paddedPlaintext,
  );
  const ciphertext = new Uint8Array(ciphertextBuffer);

  const output = new Uint8Array(
    new ArrayBuffer(1 + SALT_LENGTH + IV_LENGTH + ciphertext.byteLength),
  );
  output[0] = FORMAT_VERSION;
  output.set(salt, 1);
  output.set(iv, 1 + SALT_LENGTH);
  output.set(ciphertext, 1 + SALT_LENGTH + IV_LENGTH);

  return output;
}

/**
 * Mendekripsi paket biner `.bin` kembali menjadi plaintext UTF-8.
 * Melempar error jika NRP/token salah atau data telah dimodifikasi.
 */
export async function decrypt(
  blob: Uint8Array,
  nrp: string,
  token: string,
): Promise<string> {
  const minSize = 1 + SALT_LENGTH + IV_LENGTH + GCM_TAG_LENGTH;
  if (blob.byteLength < minSize) {
    throw new Error("Data terenkripsi tidak valid.");
  }

  const version = blob[0];
  if (version !== FORMAT_VERSION) {
    throw new Error(`Versi format tidak didukung: ${version}`);
  }

  const salt = new Uint8Array(
    blob.slice(1, 1 + SALT_LENGTH).buffer,
  );
  const iv = new Uint8Array(
    blob.slice(1 + SALT_LENGTH, 1 + SALT_LENGTH + IV_LENGTH).buffer,
  );
  const ciphertext = new Uint8Array(
    blob.slice(1 + SALT_LENGTH + IV_LENGTH).buffer,
  );

  const key = await deriveKey(nrp, token, salt);
  const aad = new Uint8Array([version]);

  const paddedBuffer = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: aad,
      tagLength: GCM_TAG_LENGTH * 8,
    },
    key,
    ciphertext,
  );

  const rawBytes = unpad(new Uint8Array(paddedBuffer));
  return decoder.decode(rawBytes);
}
