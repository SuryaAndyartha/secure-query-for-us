import {
  assertEquals,
  assertMatch,
  assertNotEquals,
  assertRejects,
  assertThrows,
} from "@std/assert";
import {
  decrypt,
  encrypt,
  fileId,
  GCM_TAG_LENGTH,
  generateToken,
  IV_LENGTH,
  normalizeToken,
  pad,
  PADDED_SIZE,
  SALT_LENGTH,
  unpad,
} from "./crypto.ts";

Deno.test("generateToken menghasilkan format Crockford Base32 XXXXX-XXXXX", () => {
  const token = generateToken();
  // Hanya boleh berisi karakter Crockford Base32 (tanpa I, L, O, U)
  assertMatch(token, /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);

  const token2 = generateToken();
  assertNotEquals(token, token2);
});

Deno.test("normalizeToken memetakan huruf kecil, spasi, tanda hubung, dan O/I/L", () => {
  assertEquals(normalizeToken("k7qm8-2xdpa"), "K7QM82XDPA");
  assertEquals(normalizeToken("  o0il1 - abcde "), "00111ABCDE");
});

Deno.test("fileId deterministik, 64 karakter hex, dan berubah jika NRP/token beda", async () => {
  const id1 = await fileId("5025231001", "K7QM8-2XDPA");
  const id2 = await fileId("5025231001", "k7qm82xdpa"); // format input beda, makna sama
  const idBedaNrp = await fileId("5025231002", "K7QM8-2XDPA");
  const idBedaToken = await fileId("5025231001", "K7QM8-2XDPB");

  assertMatch(id1, /^[0-9a-f]{64}$/);
  assertEquals(id1, id2);
  assertNotEquals(id1, idBedaNrp);
  assertNotEquals(id1, idBedaToken);
});

Deno.test("pad dan unpad mengembalikan data asli serta menolak data melebihi batas", () => {
  const sample = new TextEncoder().encode("INSERT INTO mahasiswa VALUES ('5025231001');");
  const padded = pad(sample);

  assertEquals(padded.byteLength, PADDED_SIZE);
  assertEquals(unpad(padded), sample);

  const tooBig = new Uint8Array(PADDED_SIZE - 3);
  assertThrows(() => pad(tooBig));
});

Deno.test("encrypt dan decrypt bolak-balik berhasil (termasuk format token fleksibel)", async () => {
  const nrp = "5025231001";
  const token = generateToken();
  const sql = "INSERT INTO mahasiswa (nrp, nama, kelas) VALUES ('5025231001', 'Budi', 'SBD A');";

  const blob = await encrypt(sql, nrp, token);
  const decrypted = await decrypt(blob, nrp, token.toLowerCase().replace("-", ""));

  assertEquals(decrypted, sql);
});

Deno.test("decrypt gagal jika token atau NRP salah", async () => {
  const nrp = "5025231001";
  const token = generateToken();
  const blob = await encrypt("SELECT 1;", nrp, token);

  await assertRejects(() => decrypt(blob, nrp, generateToken()));
  await assertRejects(() => decrypt(blob, "5025231002", token));
});

Deno.test("decrypt gagal jika 1 byte ciphertext diubah (integritas AES-GCM)", async () => {
  const nrp = "5025231001";
  const token = generateToken();
  const blob = await encrypt("INSERT INTO evaluasi VALUES (1, '5025231001', 1, 'Bagus');", nrp, token);

  // Balik 1 bit di tengah ciphertext
  const tampered = new Uint8Array(blob);
  tampered[50] ^= 0x01;

  await assertRejects(() => decrypt(tampered, nrp, token));
});

Deno.test("semua file .bin berukuran sama persis meskipun panjang plaintext berbeda jauh", async () => {
  const token = generateToken();
  const shortBlob = await encrypt("A", "5025231001", token);
  const longBlob = await encrypt("INSERT INTO evaluasi VALUES (1, '5025231002', 1, '" + "x".repeat(1500) + "');", "5025231002", token);

  const expectedSize = 1 + SALT_LENGTH + IV_LENGTH + PADDED_SIZE + GCM_TAG_LENGTH;
  assertEquals(shortBlob.byteLength, expectedSize);
  assertEquals(longBlob.byteLength, expectedSize);
  assertEquals(shortBlob.byteLength, longBlob.byteLength);
});
