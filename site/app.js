// generator/crypto.ts
var FORMAT_VERSION = 1;
var SALT_LENGTH = 16;
var IV_LENGTH = 12;
var GCM_TAG_LENGTH = 16;
var PBKDF2_ITERATIONS = 6e5;
var encoder = new TextEncoder();
var decoder = new TextDecoder("utf-8", {
  fatal: true
});
function normalizeToken(token) {
  return token.trim().toUpperCase().replace(/[\s-]+/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
}
function normalizeNrp(nrp) {
  return nrp.trim();
}
async function fileId(nrp, token) {
  const material = `file:${normalizeNrp(nrp)}:${normalizeToken(token)}`;
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(material));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function deriveKey(nrp, token, salt, iterations = PBKDF2_ITERATIONS) {
  const material = `key:${normalizeNrp(nrp)}:${normalizeToken(token)}`;
  const baseKey = await crypto.subtle.importKey("raw", encoder.encode(material), "PBKDF2", false, [
    "deriveKey"
  ]);
  return await crypto.subtle.deriveKey({
    name: "PBKDF2",
    salt,
    iterations,
    hash: "SHA-256"
  }, baseKey, {
    name: "AES-GCM",
    length: 256
  }, false, [
    "encrypt",
    "decrypt"
  ]);
}
function unpad(padded) {
  if (padded.byteLength < 4) {
    throw new Error("Buffer padding tidak valid.");
  }
  const view = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
  const length = view.getUint32(0, false);
  if (length > padded.byteLength - 4) {
    throw new Error("Panjang data pada padding tidak valid.");
  }
  return padded.slice(4, 4 + length);
}
async function decrypt(blob, nrp, token) {
  const minSize = 1 + SALT_LENGTH + IV_LENGTH + GCM_TAG_LENGTH;
  if (blob.byteLength < minSize) {
    throw new Error("Data terenkripsi tidak valid.");
  }
  const version = blob[0];
  if (version !== FORMAT_VERSION) {
    throw new Error(`Versi format tidak didukung: ${version}`);
  }
  const salt = new Uint8Array(blob.slice(1, 1 + SALT_LENGTH).buffer);
  const iv = new Uint8Array(blob.slice(1 + SALT_LENGTH, 1 + SALT_LENGTH + IV_LENGTH).buffer);
  const ciphertext = new Uint8Array(blob.slice(1 + SALT_LENGTH + IV_LENGTH).buffer);
  const key = await deriveKey(nrp, token, salt);
  const aad = new Uint8Array([
    version
  ]);
  const paddedBuffer = await crypto.subtle.decrypt({
    name: "AES-GCM",
    iv,
    additionalData: aad,
    tagLength: GCM_TAG_LENGTH * 8
  }, key, ciphertext);
  const rawBytes = unpad(new Uint8Array(paddedBuffer));
  return decoder.decode(rawBytes);
}

// site/app.ts
var SQL_JS_CDN = "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.12.0/";
var GENERIC_AUTH_ERROR = "NRP atau token salah. Periksa kembali masukanmu.";
var loginSection = document.getElementById("login-section");
var workspaceSection = document.getElementById("workspace-section");
var loginForm = document.getElementById("login-form");
var nrpInput = document.getElementById("nrp-input");
var tokenInput = document.getElementById("token-input");
var loginBtn = document.getElementById("login-btn");
var loginError = document.getElementById("login-error");
var sqlInput = document.getElementById("sql-input");
var runBtn = document.getElementById("run-btn");
var clearBtn = document.getElementById("clear-btn");
var logoutBtn = document.getElementById("logout-btn");
var queryStatus = document.getElementById("query-status");
var resultContainer = document.getElementById("result-container");
var sqlPromise = null;
var activeDb = null;
function getSqlJs() {
  if (!sqlPromise) {
    if (typeof window.initSqlJs !== "function") {
      return Promise.reject(new Error("Pustaka sql.js gagal dimuat."));
    }
    sqlPromise = window.initSqlJs({
      locateFile: (file) => `${SQL_JS_CDN}${file}`
    });
  }
  return sqlPromise;
}
function showLoginError(message) {
  loginError.textContent = message;
  loginError.hidden = false;
}
function clearLoginError() {
  loginError.textContent = "";
  loginError.hidden = true;
}
function setLoading(loading) {
  loginBtn.disabled = loading;
  nrpInput.disabled = loading;
  tokenInput.disabled = loading;
  loginBtn.textContent = loading ? "Mendekripsi data..." : "Buka Database Nilai";
}
function renderResults(results, elapsedMs) {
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
        if (cell === null || cell === void 0) {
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
function runQuery() {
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
function lockWorkspace() {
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
loginForm.addEventListener("submit", async (event) => {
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
    const id = await fileId(nrp, token);
    const [binResp, schemaResp] = await Promise.all([
      fetch(`data/${id}.bin`, {
        cache: "no-store"
      }),
      fetch("schema.sql", {
        cache: "no-store"
      })
    ]);
    if (!binResp.ok) {
      throw new Error("AUTH_FAILED");
    }
    if (!schemaResp.ok) {
      throw new Error("SCHEMA_FAILED");
    }
    const [binBuffer, schemaSql] = await Promise.all([
      binResp.arrayBuffer(),
      schemaResp.text()
    ]);
    let studentDml;
    try {
      studentDml = await decrypt(new Uint8Array(binBuffer), nrp, token);
    } catch {
      throw new Error("AUTH_FAILED");
    }
    const SQL = await getSqlJs();
    if (activeDb) {
      activeDb.close();
    }
    const db = new SQL.Database();
    db.run(schemaSql);
    db.run(studentDml);
    activeDb = db;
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
sqlInput.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    runQuery();
  }
});
