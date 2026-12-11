import { decrypt, fileId } from "../generator/crypto.ts";
import { PdmViewer, type SqlJsDatabase, type SqlJsQueryResult } from "./pdm.ts";

interface SqlJsStatic {
  Database: new () => SqlJsDatabase;
}

declare global {
  interface Window {
    initSqlJs?: (config: { locateFile: (file: string) => string }) => Promise<SqlJsStatic>;
  }
}

const SQL_JS_CDN = "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.12.0/";
const GENERIC_AUTH_ERROR = "NRP atau token salah.";

// Elemen DOM
const loginSection = document.getElementById("login-section") as HTMLElement;
const workspaceSection = document.getElementById("workspace-section") as HTMLElement;
const workspaceGrid = document.getElementById("workspace-grid") as HTMLElement;
const pdmPanel = document.getElementById("pdm-panel") as HTMLElement;
const pdmCanvas = document.getElementById("pdm-canvas") as HTMLElement;

const loginForm = document.getElementById("login-form") as HTMLFormElement;
const nrpInput = document.getElementById("nrp-input") as HTMLInputElement;
const tokenInput = document.getElementById("token-input") as HTMLInputElement;
const loginBtn = document.getElementById("login-btn") as HTMLButtonElement;
const loginError = document.getElementById("login-error") as HTMLElement;

const sqlInput = document.getElementById("sql-input") as HTMLTextAreaElement;
const hintBtn = document.getElementById("hint-btn") as HTMLButtonElement;
const runBtn = document.getElementById("run-btn") as HTMLButtonElement;
const clearBtn = document.getElementById("clear-btn") as HTMLButtonElement;
const resetDbBtn = document.getElementById("reset-db-btn") as HTMLButtonElement;
const togglePdmBtn = document.getElementById("toggle-pdm-btn") as HTMLButtonElement;
const logoutBtn = document.getElementById("logout-btn") as HTMLButtonElement;
const zoomInBtn = document.getElementById("pdm-zoom-in") as HTMLButtonElement;
const zoomOutBtn = document.getElementById("pdm-zoom-out") as HTMLButtonElement;
const zoomResetBtn = document.getElementById("pdm-zoom-reset") as HTMLButtonElement;

const hintDialog = document.getElementById("hint-dialog") as HTMLDialogElement;
const hintConfirmView = document.getElementById("hint-confirm-view") as HTMLElement;
const hintContentView = document.getElementById("hint-content-view") as HTMLElement;
const hintCancelBtn = document.getElementById("hint-cancel-btn") as HTMLButtonElement;
const hintConfirmBtn = document.getElementById("hint-confirm-btn") as HTMLButtonElement;
const hintNextBtn = document.getElementById("hint-next-btn") as HTMLButtonElement;
const hintCloseBtn = document.getElementById("hint-close-btn") as HTMLButtonElement;
const hintItems = Array.from(
  document.querySelectorAll<HTMLLIElement>("#hint-list li[data-hint-step]"),
);

const queryStatus = document.getElementById("query-status") as HTMLElement;
const resultContainer = document.getElementById("result-container") as HTMLElement;

const goalIdentityPill = document.getElementById("goal-identity") as HTMLElement;
const goalScorePill = document.getElementById("goal-score") as HTMLElement;
const goalExplanationPill = document.getElementById("goal-explanation") as HTMLElement;
const goalSingleRowPill = document.getElementById("goal-single-row") as HTMLElement;
const goalFeedback = document.getElementById("goal-feedback") as HTMLElement;
const personalNote = document.getElementById("personal-note") as HTMLElement;
const personalNoteCloseBtn = document.getElementById("personal-note-close") as HTMLButtonElement;

interface StudentTarget {
  nrp: string;
  nama: string;
  nilaiAkhir: number;
  penjelasan: string;
}

let sqlPromise: Promise<SqlJsStatic> | null = null;
let activeDb: SqlJsDatabase | null = null;
let cachedSchemaSql: string | null = null;
let cachedStudentDml: string | null = null;
let activeNrp: string | null = null;
let studentTarget: StudentTarget | null = null;
let unlockedHintStep = 0;

function insertIntoSqlEditor(snippet: string): void {
  const start = sqlInput.selectionStart ?? sqlInput.value.length;
  const end = sqlInput.selectionEnd ?? sqlInput.value.length;
  const before = sqlInput.value.slice(0, start);
  const after = sqlInput.value.slice(end);

  const needsLeadingSpace = before.length > 0 && !/[\s,(]$/.test(before);
  const insertion = (needsLeadingSpace ? " " : "") + snippet;

  sqlInput.value = before + insertion + after;
  const nextCursor = start + insertion.length;
  sqlInput.focus();
  sqlInput.setSelectionRange(nextCursor, nextCursor);
}

const pdmViewer = new PdmViewer(pdmCanvas, insertIntoSqlEditor);

function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    if (typeof window.initSqlJs !== "function") {
      return Promise.reject(new Error("Pustaka sql.js gagal dimuat."));
    }
    sqlPromise = window.initSqlJs({
      locateFile: (file: string) => `${SQL_JS_CDN}${file}`,
    });
  }
  return sqlPromise;
}

function showLoginError(message: string): void {
  loginError.textContent = message;
  loginError.hidden = false;
}

function clearLoginError(): void {
  loginError.textContent = "";
  loginError.hidden = true;
}

function setLoading(loading: boolean): void {
  loginBtn.disabled = loading;
  nrpInput.disabled = loading;
  tokenInput.disabled = loading;
  loginBtn.textContent = loading ? "Membuka..." : "Buka";
}

function computeStudentTarget(db: SqlJsDatabase, nrp: string): StudentTarget | null {
  const safeNrp = nrp.replaceAll("'", "''");
  const res = db.exec(`
    SELECT
      m.nrp,
      m.nama,
      SUM(p.skor * s.bobot) / SUM(s.bobot) AS nilai_akhir,
      e.penjelasan
    FROM mahasiswa m
    JOIN penilaian p ON m.nrp = p.nrp
    JOIN soal s ON p.id_soal = s.id_soal
    JOIN evaluasi e ON m.nrp = e.nrp
    WHERE m.nrp = '${safeNrp}'
    GROUP BY m.nrp, m.nama, e.penjelasan;
  `);

  const row = res[0]?.values?.[0];
  if (!row) return null;

  return {
    nrp: String(row[0] ?? "").trim(),
    nama: String(row[1] ?? "").trim(),
    nilaiAkhir: Number(row[2]),
    penjelasan: String(row[3] ?? "").trim(),
  };
}

function resetGoalUi(hidePersonalNote = true): void {
  goalIdentityPill.classList.remove("is-done");
  goalScorePill.classList.remove("is-done");
  goalExplanationPill.classList.remove("is-done");
  goalSingleRowPill.classList.remove("is-done");
  goalFeedback.textContent = "";
  goalFeedback.hidden = true;
  if (hidePersonalNote) {
    personalNote.hidden = true;
  }
}

function rowMatchesIdentity(row: unknown[], target: StudentTarget): boolean {
  const targetNameLower = target.nama.toLowerCase();
  return row.some((cell) => {
    if (cell === null || cell === undefined) return false;
    const text = String(cell).trim();
    return text === target.nrp || text.toLowerCase() === targetNameLower;
  });
}

function rowMatchesScore(row: unknown[], target: StudentTarget): boolean {
  if (!Number.isFinite(target.nilaiAkhir)) return false;
  return row.some((cell) => {
    if (cell === null || cell === undefined || cell === "") return false;
    const num = Number(cell);
    return Number.isFinite(num) && Math.abs(num - target.nilaiAkhir) <= 0.5;
  });
}

function rowMatchesExplanation(row: unknown[], target: StudentTarget): boolean {
  if (!target.penjelasan) return false;
  return row.some((cell) => {
    if (cell === null || cell === undefined) return false;
    return String(cell).trim() === target.penjelasan;
  });
}

function evaluateQueryGoal(results: SqlJsQueryResult[]): void {
  if (!studentTarget || results.length === 0) {
    resetGoalUi(false);
    return;
  }

  const last = results[results.length - 1];
  if (last.values.length === 0) {
    resetGoalUi(false);
    return;
  }

  const studentRow = last.values.find((row) => rowMatchesIdentity(row, studentTarget!));
  const checkRow = studentRow ?? (last.values.length === 1 ? last.values[0] : null);

  const hasIdentity = Boolean(studentRow);
  const hasScore = checkRow ? rowMatchesScore(checkRow, studentTarget) : false;
  const hasExplanation = checkRow ? rowMatchesExplanation(checkRow, studentTarget) : false;
  const hasSingleRow = last.values.length === 1 && (hasIdentity || hasExplanation);

  goalIdentityPill.classList.toggle("is-done", hasIdentity);
  goalScorePill.classList.toggle("is-done", hasScore);
  goalExplanationPill.classList.toggle("is-done", hasExplanation);
  goalSingleRowPill.classList.toggle("is-done", hasSingleRow);

  const doneCount = [hasIdentity, hasScore, hasExplanation, hasSingleRow].filter(Boolean).length;

  if (doneCount === 4) {
    goalFeedback.textContent = "";
    goalFeedback.hidden = true;
    personalNote.hidden = false;
    return;
  }

  // Tampilkan umpan balik dinamis hanya jika mahasiswa sudah mulai mendekati target
  if (doneCount >= 1) {
    let hintMsg = "";
    if (!hasSingleRow && last.values.length > 1) {
      hintMsg =
        "Masih tampil lebih dari 1 baris. Kita butuh datamu sendiri! Bisa lihat HINT.";
    } else if (!hasIdentity) {
      hintMsg = "Kolom identitas (NRP atau nama) belum ikut ditampilkan. Bisa lihat HINT.";
    } else if (!hasScore) {
      hintMsg =
        "Nilai akhir hasil perhitungan belum ditampilkan atau perhitungannya belum sesuai. Bisa lihat HINT.";
    } else if (!hasExplanation) {
      hintMsg = "Kolom penjelasan dari tabel evaluasi belum ikut ditampilkan. Bisa lihat HINT.";
    }

    goalFeedback.textContent = hintMsg;
    goalFeedback.hidden = hintMsg === "";
  } else {
    goalFeedback.textContent = "";
    goalFeedback.hidden = true;
  }
}

async function initDatabase(
  schemaSql: string,
  studentDml: string,
  nrp: string,
  resetPdm = true,
): Promise<void> {
  const SQL = await getSqlJs();
  if (activeDb) {
    activeDb.close();
  }
  const db = new SQL.Database();
  db.run(schemaSql);
  db.run(studentDml);
  activeDb = db;
  studentTarget = computeStudentTarget(db, nrp);
  pdmViewer.renderFromDb(db, resetPdm);
}

/**
 * Merender hasil query SQL menjadi tabel HTML secara aman (memakai textContent).
 */
function renderResults(results: SqlJsQueryResult[], elapsedMs: number): void {
  resultContainer.replaceChildren();

  if (results.length === 0) {
    queryStatus.textContent = `Berhasil (${elapsedMs.toFixed(1)} ms).`;
    queryStatus.className = "status-info";
    return;
  }

  let totalRows = 0;

  for (const res of results) {
    totalRows += res.values.length;

    const wrapper = document.createElement("div");
    wrapper.className = "table-wrapper";

    const table = document.createElement("table");
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    for (const col of res.columns) {
      const th = document.createElement("th");
      th.textContent = col;
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (const row of res.values) {
      const tr = document.createElement("tr");
      for (const cell of row) {
        const td = document.createElement("td");
        if (cell === null || cell === undefined) {
          td.textContent = "NULL";
          td.className = "cell-null";
        } else {
          td.textContent = String(cell);
        }
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrapper.appendChild(table);
    resultContainer.appendChild(wrapper);
  }

  queryStatus.textContent = `${totalRows} baris (${elapsedMs.toFixed(1)} ms).`;
  queryStatus.className = "status-ok";
}

function runQuery(): void {
  if (!activeDb) return;

  const query = sqlInput.value.trim();
  if (!query) {
    queryStatus.textContent = "";
    queryStatus.className = "";
    return;
  }

  const start = performance.now();
  try {
    const results = activeDb.exec(query);
    const elapsed = performance.now() - start;
    renderResults(results, elapsed);
    evaluateQueryGoal(results);

    // Jika query mengubah skema (CREATE/ALTER/DROP), perbarui PDM otomatis
    if (/\b(CREATE|ALTER|DROP)\s+TABLE\b/i.test(query)) {
      pdmViewer.renderFromDb(activeDb, false);
    }
  } catch (err) {
    resultContainer.replaceChildren();
    const message = err instanceof Error ? err.message : String(err);
    queryStatus.textContent = `SQL Error: ${message}`;
    queryStatus.className = "status-error";
  }
}

function updateHintDialogView(): void {
  const showConfirm = unlockedHintStep === 0;
  hintConfirmView.hidden = !showConfirm;
  hintContentView.hidden = showConfirm;

  hintItems.forEach((item, idx) => {
    item.hidden = idx + 1 > unlockedHintStep;
  });

  hintNextBtn.hidden = unlockedHintStep >= hintItems.length;
}

function lockWorkspace(): void {
  if (activeDb) {
    activeDb.close();
    activeDb = null;
  }
  cachedSchemaSql = null;
  cachedStudentDml = null;
  activeNrp = null;
  studentTarget = null;
  unlockedHintStep = 0;
  resetGoalUi(true);
  if (hintDialog.open) {
    hintDialog.close();
  }
  pdmViewer.clear();
  resultContainer.replaceChildren();
  queryStatus.textContent = "";
  queryStatus.className = "";
  tokenInput.value = "";
  workspaceSection.hidden = true;
  loginSection.hidden = false;
  nrpInput.focus();
}

loginForm.addEventListener("submit", async (event: Event) => {
  event.preventDefault();
  clearLoginError();

  const nrp = nrpInput.value.trim();
  const token = tokenInput.value.trim();

  if (!nrp || !token) {
    showLoginError("NRP dan token wajib diisi.");
    return;
  }

  if (!globalThis.crypto?.subtle) {
    showLoginError(
      "WebCrypto tidak aktif di alamat ini. Buka melalui HTTPS atau http://localhost:8000.",
    );
    return;
  }

  setLoading(true);
  try {
    const id = await fileId(nrp, token);

    const [binResp, schemaResp] = await Promise.all([
      fetch(`data/${id}.bin`, { cache: "no-store" }),
      fetch("schema.sql", { cache: "no-store" }),
    ]);

    if (!binResp.ok) {
      throw new Error("AUTH_FAILED");
    }
    if (!schemaResp.ok) {
      throw new Error("SCHEMA_FAILED");
    }

    const [binBuffer, schemaSql] = await Promise.all([
      binResp.arrayBuffer(),
      schemaResp.text(),
    ]);

    let studentDml: string;
    try {
      studentDml = await decrypt(new Uint8Array(binBuffer), nrp, token);
    } catch {
      throw new Error("AUTH_FAILED");
    }

    cachedSchemaSql = schemaSql;
    cachedStudentDml = studentDml;
    activeNrp = nrp;
    resetGoalUi(true);

    try {
      await initDatabase(schemaSql, studentDml, nrp, true);
    } catch (dbErr) {
      console.error("Gagal menginisialisasi SQLite:", dbErr);
      throw new Error("DB_INIT_FAILED");
    }

    loginSection.hidden = true;
    workspaceSection.hidden = false;
    runQuery();
    sqlInput.focus();
  } catch (err) {
    if (err instanceof Error && err.message === "SCHEMA_FAILED") {
      showLoginError("Gagal memuat skema database.");
    } else if (err instanceof Error && err.message === "DB_INIT_FAILED") {
      showLoginError("Gagal memuat database. Cek konsol browser untuk detailnya.");
    } else {
      showLoginError(GENERIC_AUTH_ERROR);
    }
  } finally {
    setLoading(false);
  }
});

runBtn.addEventListener("click", runQuery);

hintBtn.addEventListener("click", () => {
  updateHintDialogView();
  hintDialog.showModal();
});

hintCancelBtn.addEventListener("click", () => {
  hintDialog.close();
});

hintConfirmBtn.addEventListener("click", () => {
  unlockedHintStep = 1;
  updateHintDialogView();
});

hintNextBtn.addEventListener("click", () => {
  if (unlockedHintStep < hintItems.length) {
    unlockedHintStep++;
    updateHintDialogView();
  }
});

hintCloseBtn.addEventListener("click", () => {
  hintDialog.close();
});

clearBtn.addEventListener("click", () => {
  sqlInput.value = "";
  resultContainer.replaceChildren();
  queryStatus.textContent = "";
  queryStatus.className = "";
  sqlInput.focus();
});

resetDbBtn.addEventListener("click", async () => {
  if (!cachedSchemaSql || !cachedStudentDml || !activeNrp) return;
  await initDatabase(cachedSchemaSql, cachedStudentDml, activeNrp, true);
  resetGoalUi(true);
  resultContainer.replaceChildren();
  queryStatus.textContent = "Database dikembalikan ke kondisi awal.";
  queryStatus.className = "status-info";
});

personalNoteCloseBtn.addEventListener("click", () => {
  personalNote.hidden = true;
});

togglePdmBtn.addEventListener("click", () => {
  const willHide = !pdmPanel.hidden;
  pdmPanel.hidden = willHide;
  workspaceGrid.classList.toggle("pdm-hidden", willHide);
  togglePdmBtn.textContent = willHide ? "Tampilkan PDM" : "Sembunyikan PDM";
});

zoomInBtn.addEventListener("click", () => pdmViewer.zoomBy(1.15));
zoomOutBtn.addEventListener("click", () => pdmViewer.zoomBy(0.87));
zoomResetBtn.addEventListener("click", () => pdmViewer.resetView());

logoutBtn.addEventListener("click", lockWorkspace);

sqlInput.addEventListener("keydown", (event: KeyboardEvent) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    runQuery();
  }
});
