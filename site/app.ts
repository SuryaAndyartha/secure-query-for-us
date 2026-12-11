import { decrypt, fileId } from "../generator/crypto.ts";

// Deklarasi tipe minimal untuk sql.js yang dimuat lewat <script> di index.html
interface SqlJsQueryResult {
  columns: string[];
  values: unknown[][];
}

interface SqlJsDatabase {
  run(sql: string): SqlJsDatabase;
  exec(sql: string): SqlJsQueryResult[];
  close(): void;
}

interface SqlJsStatic {
  Database: new () => SqlJsDatabase;
}

declare global {
  interface Window {
    initSqlJs?: (config: { locateFile: (file: string) => string }) => Promise<SqlJsStatic>;
  }
}

const SQL_JS_CDN = "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.12.0/";
const GENERIC_AUTH_ERROR = "NRP atau token salah. Periksa kembali masukanmu.";

// Elemen DOM
const loginSection = document.getElementById("login-section") as HTMLElement;
const workspaceSection = document.getElementById("workspace-section") as HTMLElement;
const loginForm = document.getElementById("login-form") as HTMLFormElement;
const nrpInput = document.getElementById("nrp-input") as HTMLInputElement;
const tokenInput = document.getElementById("token-input") as HTMLInputElement;
const loginBtn = document.getElementById("login-btn") as HTMLButtonElement;
const loginError = document.getElementById("login-error") as HTMLElement;

const sqlInput = document.getElementById("sql-input") as HTMLTextAreaElement;
const runBtn = document.getElementById("run-btn") as HTMLButtonElement;
const clearBtn = document.getElementById("clear-btn") as HTMLButtonElement;
const logoutBtn = document.getElementById("logout-btn") as HTMLButtonElement;
const queryStatus = document.getElementById("query-status") as HTMLElement;
const resultContainer = document.getElementById("result-container") as HTMLElement;

let sqlPromise: Promise<SqlJsStatic> | null = null;
let activeDb: SqlJsDatabase | null = null;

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
  loginBtn.textContent = loading ? "Mendekripsi data..." : "Buka Database Nilai";
}

/**
 * Merender hasil query SQL menjadi tabel HTML secara aman (memakai textContent,
 * bukan innerHTML, untuk mencegah XSS).
 */
function renderResults(results: SqlJsQueryResult[], elapsedMs: number): void {
  resultContainer.replaceChildren();

  if (results.length === 0) {
    queryStatus.textContent = `Query berhasil dijalankan tanpa baris hasil (${elapsedMs.toFixed(1)} ms).`;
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

  queryStatus.textContent = `${totalRows} baris ditampilkan (${elapsedMs.toFixed(1)} ms).`;
  queryStatus.className = "status-ok";
}

function runQuery(): void {
  if (!activeDb) return;

  const query = sqlInput.value.trim();
  if (!query) {
    queryStatus.textContent = "Tulis query SQL terlebih dahulu.";
    queryStatus.className = "status-info";
    return;
  }

  const start = performance.now();
  try {
    const results = activeDb.exec(query);
    const elapsed = performance.now() - start;
    renderResults(results, elapsed);
  } catch (err) {
    resultContainer.replaceChildren();
    const message = err instanceof Error ? err.message : String(err);
    queryStatus.textContent = `SQL Error: ${message}`;
    queryStatus.className = "status-error";
  }
}

function lockWorkspace(): void {
  if (activeDb) {
    activeDb.close();
    activeDb = null;
  }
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

  setLoading(true);
  try {
    // 1. Hitung nama file terenkripsi dari kombinasi NRP + token
    const id = await fileId(nrp, token);

    // 2. Unduh file .bin dan schema.sql secara paralel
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

    // 3. Dekripsi file .bin di browser (PBKDF2 600k iterasi + AES-256-GCM)
    let studentDml: string;
    try {
      studentDml = await decrypt(new Uint8Array(binBuffer), nrp, token);
    } catch {
      throw new Error("AUTH_FAILED");
    }

    // 4. Muat SQLite (sql.js) dan masukkan schema.sql + DML milik mahasiswa
    const SQL = await getSqlJs();
    if (activeDb) {
      activeDb.close();
    }
    const db = new SQL.Database();
    db.run(schemaSql);
    db.run(studentDml);
    activeDb = db;

    // 5. Pindah ke tampilan editor SQL
    loginSection.hidden = true;
    workspaceSection.hidden = false;
    runQuery();
    sqlInput.focus();
  } catch (err) {
    if (err instanceof Error && err.message === "SCHEMA_FAILED") {
      showLoginError("Gagal memuat skema database. Coba muat ulang halaman.");
    } else if (err instanceof Error && err.message === "AUTH_FAILED") {
      showLoginError(GENERIC_AUTH_ERROR);
    } else {
      // Tetap tampilkan pesan umum jika terjadi kegagalan dekripsi/jaringan tak terduga
      showLoginError(GENERIC_AUTH_ERROR);
    }
  } finally {
    setLoading(false);
  }
});

runBtn.addEventListener("click", runQuery);

clearBtn.addEventListener("click", () => {
  sqlInput.value = "";
  resultContainer.replaceChildren();
  queryStatus.textContent = "";
  queryStatus.className = "";
  sqlInput.focus();
});

logoutBtn.addEventListener("click", lockWorkspace);

// Pintasan Ctrl+Enter atau Cmd+Enter untuk menjalankan query
sqlInput.addEventListener("keydown", (event: KeyboardEvent) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    runQuery();
  }
});
