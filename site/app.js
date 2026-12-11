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

// site/pdm.ts
var SVG_NS = "http://www.w3.org/2000/svg";
var TABLE_WIDTH = 228;
var HEADER_HEIGHT = 32;
var ROW_HEIGHT = 25;
var TABLE_BOTTOM_PAD = 6;
var DEFAULT_POSITIONS = {
  penilaian: {
    x: 24,
    y: 24
  },
  soal: {
    x: 316,
    y: 24
  },
  mahasiswa: {
    x: 24,
    y: 214
  },
  evaluasi: {
    x: 24,
    y: 379
  },
  asdos: {
    x: 316,
    y: 392
  }
};
var DISPLAY_TYPE_OVERRIDES = {
  "mahasiswa.nrp": "CHAR(10)",
  "mahasiswa.nama": "VARCHAR(100)",
  "mahasiswa.kelas": "VARCHAR(10)",
  "asdos.id_asdos": "INT",
  "asdos.kode_asdos": "CHAR(6)",
  "asdos.nama_asdos": "VARCHAR(100)",
  "soal.id_soal": "INT",
  "soal.nomor": "INT",
  "soal.tipe": "VARCHAR(10)",
  "soal.bobot": "DECIMAL(5,2)",
  "penilaian.id_penilaian": "INT",
  "penilaian.nrp": "CHAR(10)",
  "penilaian.id_soal": "INT",
  "penilaian.skor": "DECIMAL(5,2)",
  "evaluasi.id_evaluasi": "INT",
  "evaluasi.nrp": "CHAR(10)",
  "evaluasi.id_asdos": "INT",
  "evaluasi.penjelasan": "VARCHAR(500)"
};
function formatDisplayType(tableName, colName, sqliteType) {
  const override = DISPLAY_TYPE_OVERRIDES[`${tableName}.${colName}`];
  if (override) return override;
  const upper = sqliteType.toUpperCase();
  if (upper === "INTEGER") return "INT";
  if (upper === "REAL") return "DECIMAL";
  if (upper === "TEXT") return "VARCHAR";
  return upper;
}
function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}
function quoteIdent(name) {
  return `"${name.replaceAll('"', '""')}"`;
}
function readSchemaFromDb(db) {
  const tableRes = db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid;");
  const tableNames = (tableRes[0]?.values ?? []).map((row) => String(row[0]));
  const tables = [];
  const relations = [];
  for (const tableName of tableNames) {
    const uniqueSingleCols = /* @__PURE__ */ new Set();
    const idxList = db.exec(`PRAGMA index_list(${quoteIdent(tableName)});`);
    for (const row of idxList[0]?.values ?? []) {
      const idxName = String(row[1]);
      const isUnique = Number(row[2]) === 1;
      if (!isUnique) continue;
      const idxInfo = db.exec(`PRAGMA index_info(${quoteIdent(idxName)});`);
      const cols = idxInfo[0]?.values ?? [];
      if (cols.length === 1 && cols[0][2] != null) {
        uniqueSingleCols.add(String(cols[0][2]));
      }
    }
    const colRes = db.exec(`PRAGMA table_info(${quoteIdent(tableName)});`);
    const notNullCols = /* @__PURE__ */ new Set();
    const rawCols = (colRes[0]?.values ?? []).map((row) => {
      const name = String(row[1]);
      const type = String(row[2] || "").toUpperCase();
      const notNull = Number(row[3]) === 1;
      const isPk = Number(row[5]) > 0;
      if (notNull || isPk) notNullCols.add(name);
      return {
        name,
        type,
        notNull,
        isPk
      };
    });
    const fkCols = /* @__PURE__ */ new Set();
    const fkRes = db.exec(`PRAGMA foreign_key_list(${quoteIdent(tableName)});`);
    for (const row of fkRes[0]?.values ?? []) {
      const toTable = String(row[2]);
      const fromColumn = String(row[3]);
      const toColumn = String(row[4]);
      fkCols.add(fromColumn);
      relations.push({
        id: `${tableName}.${fromColumn}->${toTable}.${toColumn}`,
        fromTable: tableName,
        fromColumn,
        toTable,
        toColumn,
        isOneToOne: uniqueSingleCols.has(fromColumn),
        fromNotNull: notNullCols.has(fromColumn)
      });
    }
    const columns = rawCols.map((c) => ({
      ...c,
      isFk: fkCols.has(c.name),
      isUnique: uniqueSingleCols.has(c.name)
    }));
    tables.push({
      name: tableName,
      columns
    });
  }
  return {
    tables,
    relations
  };
}
var PdmViewer = class {
  container;
  onInsert;
  svg;
  viewportGroup;
  edgesLayer;
  tablesLayer;
  tooltipGroup;
  tooltipBg;
  tooltipText;
  feedbackTimer = null;
  tables = [];
  relations = [];
  positions = /* @__PURE__ */ new Map();
  tableGroups = /* @__PURE__ */ new Map();
  edgeGroups = /* @__PURE__ */ new Map();
  // State pan & zoom
  panX = 0;
  panY = 0;
  scale = 0.92;
  // State drag
  draggingTable = null;
  panning = null;
  constructor(container, onInsert) {
    this.container = container;
    this.onInsert = onInsert;
    this.svg = svgEl("svg", {
      class: "pdm-svg"
    });
    this.viewportGroup = svgEl("g", {
      class: "pdm-viewport"
    });
    this.edgesLayer = svgEl("g", {
      class: "pdm-edges"
    });
    this.tablesLayer = svgEl("g", {
      class: "pdm-tables"
    });
    this.tooltipGroup = svgEl("g", {
      class: "pdm-tooltip is-hidden"
    });
    this.tooltipBg = svgEl("rect", {
      class: "pdm-tooltip-bg",
      x: 0,
      y: 0,
      width: 100,
      height: 24,
      rx: 6,
      ry: 6
    });
    this.tooltipText = svgEl("text", {
      class: "pdm-tooltip-text",
      x: 9,
      y: 16
    });
    this.tooltipGroup.appendChild(this.tooltipBg);
    this.tooltipGroup.appendChild(this.tooltipText);
    this.viewportGroup.appendChild(this.edgesLayer);
    this.viewportGroup.appendChild(this.tablesLayer);
    this.viewportGroup.appendChild(this.tooltipGroup);
    this.svg.appendChild(this.viewportGroup);
    this.container.replaceChildren(this.svg);
    this.bindCanvasEvents();
  }
  renderFromDb(db, resetPositions = false) {
    const schema = readSchemaFromDb(db);
    this.tables = schema.tables;
    this.relations = schema.relations;
    if (resetPositions) {
      this.positions.clear();
    }
    let extraIdx = 0;
    for (const table of this.tables) {
      if (!this.positions.has(table.name)) {
        const preset = DEFAULT_POSITIONS[table.name];
        if (preset) {
          this.positions.set(table.name, {
            ...preset
          });
        } else {
          this.positions.set(table.name, {
            x: 304,
            y: 214 + extraIdx * 150
          });
          extraIdx++;
        }
      }
    }
    this.drawAll();
    if (resetPositions) {
      this.resetView();
    }
  }
  clear() {
    this.hideTooltip();
    this.tables = [];
    this.relations = [];
    this.positions.clear();
    this.tableGroups.clear();
    this.edgeGroups.clear();
    this.edgesLayer.replaceChildren();
    this.tablesLayer.replaceChildren();
  }
  zoomBy(factor) {
    this.scale = Math.min(1.8, Math.max(0.55, this.scale * factor));
    this.applyTransform();
  }
  resetView() {
    for (const table of this.tables) {
      const preset = DEFAULT_POSITIONS[table.name];
      if (preset) {
        this.positions.set(table.name, {
          ...preset
        });
      }
    }
    this.panX = 0;
    this.panY = 0;
    this.scale = 0.92;
    this.applyTransform();
    this.updateTableTransforms();
    this.drawEdges();
  }
  applyTransform() {
    this.viewportGroup.setAttribute("transform", `translate(${this.panX}, ${this.panY}) scale(${this.scale})`);
  }
  showTooltip(label, x, y, isFeedback = false) {
    if (this.feedbackTimer !== null && !isFeedback) {
      return;
    }
    this.tooltipText.textContent = label;
    this.tooltipGroup.classList.remove("is-hidden");
    this.tooltipGroup.classList.toggle("is-feedback", isFeedback);
    const bbox = this.tooltipText.getBBox();
    const width = Math.ceil(bbox.width) + 18;
    const height = 24;
    this.tooltipBg.setAttribute("width", String(width));
    this.tooltipBg.setAttribute("height", String(height));
    const tx = Math.max(4, Math.round(x - width / 2));
    const ty = Math.round(y - height - 6);
    this.tooltipGroup.setAttribute("transform", `translate(${tx}, ${ty})`);
  }
  showInsertedFeedback(snippet, x, y) {
    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
    }
    this.showTooltip(`\u2713 "${snippet}" ditambahkan`, x, y, true);
    this.feedbackTimer = window.setTimeout(() => {
      this.feedbackTimer = null;
      this.hideTooltip();
    }, 800);
  }
  hideTooltip() {
    if (this.feedbackTimer !== null) return;
    this.tooltipGroup.classList.add("is-hidden");
    this.tooltipGroup.classList.remove("is-feedback");
  }
  tableHeight(table) {
    return HEADER_HEIGHT + table.columns.length * ROW_HEIGHT + TABLE_BOTTOM_PAD;
  }
  drawAll() {
    this.tableGroups.clear();
    this.tablesLayer.replaceChildren();
    for (const table of this.tables) {
      const group = this.createTableNode(table);
      this.tableGroups.set(table.name, group);
      this.tablesLayer.appendChild(group);
    }
    this.drawEdges();
    this.applyTransform();
  }
  createTableNode(table) {
    const pos = this.positions.get(table.name) ?? {
      x: 20,
      y: 20
    };
    const height = this.tableHeight(table);
    const g = svgEl("g", {
      class: "pdm-table",
      transform: `translate(${pos.x}, ${pos.y})`,
      "data-table": table.name
    });
    g.appendChild(svgEl("rect", {
      class: "pdm-table-bg",
      x: 0,
      y: 0,
      width: TABLE_WIDTH,
      height,
      rx: 8,
      ry: 8
    }));
    const headerGroup = svgEl("g", {
      class: "pdm-table-header"
    });
    headerGroup.appendChild(svgEl("rect", {
      class: "pdm-header-bg",
      x: 0,
      y: 0,
      width: TABLE_WIDTH,
      height: HEADER_HEIGHT,
      rx: 8,
      ry: 8
    }));
    headerGroup.appendChild(svgEl("rect", {
      class: "pdm-header-bg",
      x: 0,
      y: HEADER_HEIGHT - 8,
      width: TABLE_WIDTH,
      height: 8
    }));
    const title = svgEl("text", {
      class: "pdm-table-title",
      x: 12,
      y: 21
    });
    title.textContent = table.name;
    headerGroup.appendChild(title);
    headerGroup.addEventListener("mouseenter", () => {
      if (this.draggingTable) return;
      const p = this.positions.get(table.name) ?? {
        x: 0,
        y: 0
      };
      this.showTooltip(`Tambahkan "${table.name}" ke query`, p.x + TABLE_WIDTH / 2, p.y);
    });
    headerGroup.addEventListener("mouseleave", () => {
      this.hideTooltip();
    });
    headerGroup.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      this.hideTooltip();
      const current = this.positions.get(table.name) ?? {
        x: 0,
        y: 0
      };
      this.draggingTable = {
        name: table.name,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: current.x,
        origY: current.y,
        moved: false
      };
      this.tablesLayer.appendChild(g);
      this.svg.setPointerCapture(e.pointerId);
    });
    g.appendChild(headerGroup);
    table.columns.forEach((col, index) => {
      const rowY = HEADER_HEIGHT + index * ROW_HEIGHT;
      const rowGroup = svgEl("g", {
        class: "pdm-col-row",
        "data-col": col.name
      });
      rowGroup.appendChild(svgEl("rect", {
        class: "pdm-col-bg",
        x: 1,
        y: rowY,
        width: TABLE_WIDTH - 2,
        height: ROW_HEIGHT
      }));
      const badgeLabel = col.isPk && col.isFk ? "PF" : col.isPk ? "PK" : col.isFk ? "FK" : "";
      if (badgeLabel) {
        const badgeClass = col.isPk ? "pdm-badge-pk" : "pdm-badge-fk";
        const badge = svgEl("text", {
          class: `pdm-badge ${badgeClass}`,
          x: 10,
          y: rowY + 17
        });
        badge.textContent = badgeLabel;
        rowGroup.appendChild(badge);
      }
      const nameText = svgEl("text", {
        class: col.isPk ? "pdm-col-name pdm-col-pk" : "pdm-col-name",
        x: 34,
        y: rowY + 17
      });
      nameText.textContent = col.name;
      rowGroup.appendChild(nameText);
      const typeText = svgEl("text", {
        class: "pdm-col-type",
        x: TABLE_WIDTH - 10,
        y: rowY + 17,
        "text-anchor": "end"
      });
      typeText.textContent = formatDisplayType(table.name, col.name, col.type);
      rowGroup.appendChild(typeText);
      rowGroup.addEventListener("mouseenter", () => {
        if (this.draggingTable) return;
        const p = this.positions.get(table.name) ?? {
          x: 0,
          y: 0
        };
        this.showTooltip(`Tambahkan "${table.name}.${col.name}" ke query`, p.x + TABLE_WIDTH / 2, p.y + rowY);
        if (col.isFk) {
          this.highlightByColumn(table.name, col.name);
        }
      });
      rowGroup.addEventListener("mouseleave", () => {
        this.hideTooltip();
        if (col.isFk) {
          this.highlightByTable(table.name);
        }
      });
      rowGroup.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
      });
      rowGroup.addEventListener("click", (e) => {
        e.stopPropagation();
        const snippet = `${table.name}.${col.name}`;
        this.onInsert(snippet);
        const p = this.positions.get(table.name) ?? {
          x: 0,
          y: 0
        };
        this.showInsertedFeedback(snippet, p.x + TABLE_WIDTH / 2, p.y + rowY);
      });
      g.appendChild(rowGroup);
    });
    g.addEventListener("mouseenter", () => {
      if (!this.draggingTable) {
        this.highlightByTable(table.name);
      }
    });
    g.addEventListener("mouseleave", () => {
      if (!this.draggingTable) {
        this.clearHighlight();
      }
    });
    return g;
  }
  /**
   * Menggambar simbol kardinalitas IE (Crow's Foot) di satu ujung relasi:
   * - `ux, uy`: vektor satuan dari tepi kotak menuju keluar ke arah garis.
   * - `isMany`: true = kaki gagak (N), false = garis tegak (1).
   * - `isMandatory`: true = minimal 1 (garis tegak "|"), false = minimal 0 (lingkaran "o").
   */
  appendCardinalitySymbol(edgeGroup, bx, by, ux, uy, isMany, isMandatory) {
    const px = -uy;
    const py = ux;
    if (isMany) {
      const baseX = bx + ux * 12;
      const baseY = by + uy * 12;
      const w = 7;
      edgeGroup.appendChild(svgEl("path", {
        class: "pdm-edge-marker",
        d: `M ${baseX} ${baseY} L ${bx + px * w} ${by + py * w} M ${baseX} ${baseY} L ${bx - px * w} ${by - py * w}`
      }));
      const minOffset = 16;
      if (isMandatory) {
        edgeGroup.appendChild(svgEl("line", {
          class: "pdm-edge-marker",
          x1: bx + ux * minOffset + px * w,
          y1: by + uy * minOffset + py * w,
          x2: bx + ux * minOffset - px * w,
          y2: by + uy * minOffset - py * w
        }));
      } else {
        edgeGroup.appendChild(svgEl("circle", {
          class: "pdm-edge-circle",
          cx: bx + ux * (minOffset + 2),
          cy: by + uy * (minOffset + 2),
          r: 4
        }));
      }
    } else if (isMandatory) {
      const d = 10;
      const w = 7;
      edgeGroup.appendChild(svgEl("line", {
        class: "pdm-edge-marker",
        x1: bx + ux * d + px * w,
        y1: by + uy * d + py * w,
        x2: bx + ux * d - px * w,
        y2: by + uy * d - py * w
      }));
    } else {
      const w = 7;
      const dLine = 8;
      edgeGroup.appendChild(svgEl("line", {
        class: "pdm-edge-marker",
        x1: bx + ux * dLine + px * w,
        y1: by + uy * dLine + py * w,
        x2: bx + ux * dLine - px * w,
        y2: by + uy * dLine - py * w
      }));
      edgeGroup.appendChild(svgEl("circle", {
        class: "pdm-edge-circle",
        cx: bx + ux * 16,
        cy: by + uy * 16,
        r: 4
      }));
    }
  }
  drawEdges() {
    this.edgeGroups.clear();
    this.edgesLayer.replaceChildren();
    for (const rel of this.relations) {
      const fromPos = this.positions.get(rel.fromTable);
      const toPos = this.positions.get(rel.toTable);
      const fromTable = this.tables.find((t) => t.name === rel.fromTable);
      const toTable = this.tables.find((t) => t.name === rel.toTable);
      if (!fromPos || !toPos || !fromTable || !toTable) continue;
      const fromH = this.tableHeight(fromTable);
      const toH = this.tableHeight(toTable);
      const fromCx = fromPos.x + TABLE_WIDTH / 2;
      const fromCy = fromPos.y + fromH / 2;
      const toCx = toPos.x + TABLE_WIDTH / 2;
      const toCy = toPos.y + toH / 2;
      const dx = toCx - fromCx;
      const dy = toCy - fromCy;
      let x1;
      let y1;
      let x2;
      let y2;
      let u1x;
      let u1y;
      let u2x;
      let u2y;
      let pathData;
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (dx >= 0) {
          x1 = fromPos.x + TABLE_WIDTH;
          y1 = fromCy;
          x2 = toPos.x;
          y2 = toCy;
          u1x = 1;
          u1y = 0;
          u2x = -1;
          u2y = 0;
        } else {
          x1 = fromPos.x;
          y1 = fromCy;
          x2 = toPos.x + TABLE_WIDTH;
          y2 = toCy;
          u1x = -1;
          u1y = 0;
          u2x = 1;
          u2y = 0;
        }
        if (Math.abs(y1 - y2) <= 2) {
          const midY = Math.round((y1 + y2) / 2);
          y1 = midY;
          y2 = midY;
          pathData = `M ${x1} ${y1} L ${x2} ${y2}`;
        } else {
          const midX = Math.round((x1 + x2) / 2);
          pathData = `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
        }
      } else {
        if (dy >= 0) {
          x1 = fromCx;
          y1 = fromPos.y + fromH;
          x2 = toCx;
          y2 = toPos.y;
          u1x = 0;
          u1y = 1;
          u2x = 0;
          u2y = -1;
        } else {
          x1 = fromCx;
          y1 = fromPos.y;
          x2 = toCx;
          y2 = toPos.y + toH;
          u1x = 0;
          u1y = -1;
          u2x = 0;
          u2y = 1;
        }
        if (Math.abs(x1 - x2) <= 2) {
          const midX = Math.round((x1 + x2) / 2);
          x1 = midX;
          x2 = midX;
          pathData = `M ${x1} ${y1} L ${x2} ${y2}`;
        } else {
          const midY = Math.round((y1 + y2) / 2);
          pathData = `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`;
        }
      }
      const edgeGroup = svgEl("g", {
        class: "pdm-edge",
        "data-rel": rel.id
      });
      edgeGroup.appendChild(svgEl("path", {
        class: "pdm-edge-hit",
        d: pathData
      }));
      edgeGroup.appendChild(svgEl("path", {
        class: "pdm-edge-line",
        d: pathData
      }));
      this.appendCardinalitySymbol(edgeGroup, x1, y1, u1x, u1y, !rel.isOneToOne, rel.fromNotNull);
      this.appendCardinalitySymbol(edgeGroup, x2, y2, u2x, u2y, false, rel.fromNotNull);
      edgeGroup.addEventListener("mouseenter", () => {
        this.highlightRelation(rel);
        const midX = (x1 + x2) / 2;
        const midY = Math.min(y1, y2);
        const card = rel.isOneToOne ? "1 : 1" : "N : 1";
        this.showTooltip(`${rel.fromTable}.${rel.fromColumn} \u2192 ${rel.toTable}.${rel.toColumn} (${card})`, midX, midY);
      });
      edgeGroup.addEventListener("mouseleave", () => {
        this.clearHighlight();
        this.hideTooltip();
      });
      this.edgeGroups.set(rel.id, edgeGroup);
      this.edgesLayer.appendChild(edgeGroup);
    }
  }
  updateTableTransforms() {
    for (const [name, g] of this.tableGroups) {
      const pos = this.positions.get(name);
      if (pos) {
        g.setAttribute("transform", `translate(${pos.x}, ${pos.y})`);
      }
    }
  }
  highlightByTable(tableName) {
    const activeTables = /* @__PURE__ */ new Set([
      tableName
    ]);
    const activeEdges = /* @__PURE__ */ new Set();
    for (const rel of this.relations) {
      if (rel.fromTable === tableName || rel.toTable === tableName) {
        activeEdges.add(rel.id);
        activeTables.add(rel.fromTable);
        activeTables.add(rel.toTable);
      }
    }
    this.applyHighlight(activeTables, activeEdges);
  }
  highlightByColumn(tableName, colName) {
    const matching = this.relations.filter((r) => r.fromTable === tableName && r.fromColumn === colName);
    if (matching.length === 0) return;
    const activeTables = /* @__PURE__ */ new Set([
      tableName
    ]);
    const activeEdges = /* @__PURE__ */ new Set();
    for (const rel of matching) {
      activeEdges.add(rel.id);
      activeTables.add(rel.toTable);
    }
    this.applyHighlight(activeTables, activeEdges);
  }
  highlightRelation(rel) {
    this.applyHighlight(/* @__PURE__ */ new Set([
      rel.fromTable,
      rel.toTable
    ]), /* @__PURE__ */ new Set([
      rel.id
    ]));
  }
  applyHighlight(activeTables, activeEdges) {
    for (const [name, g] of this.tableGroups) {
      g.classList.toggle("is-active", activeTables.has(name));
      g.classList.toggle("is-dimmed", !activeTables.has(name));
    }
    for (const [id, g] of this.edgeGroups) {
      g.classList.toggle("is-active", activeEdges.has(id));
      g.classList.toggle("is-dimmed", !activeEdges.has(id));
    }
  }
  clearHighlight() {
    for (const g of this.tableGroups.values()) {
      g.classList.remove("is-active", "is-dimmed");
    }
    for (const g of this.edgeGroups.values()) {
      g.classList.remove("is-active", "is-dimmed");
    }
  }
  bindCanvasEvents() {
    this.svg.addEventListener("pointerdown", (e) => {
      if (this.draggingTable) return;
      this.panning = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: this.panX,
        origPanY: this.panY
      };
      this.svg.classList.add("is-panning");
      this.svg.setPointerCapture(e.pointerId);
    });
    this.svg.addEventListener("pointermove", (e) => {
      if (this.draggingTable) {
        const dx = (e.clientX - this.draggingTable.startClientX) / this.scale;
        const dy = (e.clientY - this.draggingTable.startClientY) / this.scale;
        if (Math.hypot(dx, dy) > 3) {
          this.draggingTable.moved = true;
        }
        const nextPos = {
          x: Math.round(this.draggingTable.origX + dx),
          y: Math.round(this.draggingTable.origY + dy)
        };
        this.positions.set(this.draggingTable.name, nextPos);
        const g = this.tableGroups.get(this.draggingTable.name);
        if (g) {
          g.setAttribute("transform", `translate(${nextPos.x}, ${nextPos.y})`);
        }
        this.drawEdges();
      } else if (this.panning) {
        this.panX = this.panning.origPanX + (e.clientX - this.panning.startClientX);
        this.panY = this.panning.origPanY + (e.clientY - this.panning.startClientY);
        this.applyTransform();
      }
    });
    const endPointer = (e) => {
      if (this.draggingTable) {
        const dragged = this.draggingTable;
        this.draggingTable = null;
        if (!dragged.moved) {
          this.onInsert(dragged.name);
          const p = this.positions.get(dragged.name) ?? {
            x: 0,
            y: 0
          };
          this.showInsertedFeedback(dragged.name, p.x + TABLE_WIDTH / 2, p.y);
        }
      }
      if (this.panning) {
        this.panning = null;
        this.svg.classList.remove("is-panning");
      }
      if (this.svg.hasPointerCapture(e.pointerId)) {
        this.svg.releasePointerCapture(e.pointerId);
      }
    };
    this.svg.addEventListener("pointerup", endPointer);
    this.svg.addEventListener("pointercancel", endPointer);
  }
};

// site/app.ts
var SQL_JS_CDN = "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.12.0/";
var GENERIC_AUTH_ERROR = "NRP atau token salah.";
var loginSection = document.getElementById("login-section");
var workspaceSection = document.getElementById("workspace-section");
var workspaceGrid = document.getElementById("workspace-grid");
var pdmPanel = document.getElementById("pdm-panel");
var pdmCanvas = document.getElementById("pdm-canvas");
var loginForm = document.getElementById("login-form");
var nrpInput = document.getElementById("nrp-input");
var tokenInput = document.getElementById("token-input");
var loginBtn = document.getElementById("login-btn");
var loginError = document.getElementById("login-error");
var sqlInput = document.getElementById("sql-input");
var hintBtn = document.getElementById("hint-btn");
var runBtn = document.getElementById("run-btn");
var clearBtn = document.getElementById("clear-btn");
var resetDbBtn = document.getElementById("reset-db-btn");
var togglePdmBtn = document.getElementById("toggle-pdm-btn");
var logoutBtn = document.getElementById("logout-btn");
var zoomInBtn = document.getElementById("pdm-zoom-in");
var zoomOutBtn = document.getElementById("pdm-zoom-out");
var zoomResetBtn = document.getElementById("pdm-zoom-reset");
var hintDialog = document.getElementById("hint-dialog");
var hintConfirmView = document.getElementById("hint-confirm-view");
var hintContentView = document.getElementById("hint-content-view");
var hintCancelBtn = document.getElementById("hint-cancel-btn");
var hintConfirmBtn = document.getElementById("hint-confirm-btn");
var hintNextBtn = document.getElementById("hint-next-btn");
var hintCloseBtn = document.getElementById("hint-close-btn");
var hintItems = Array.from(document.querySelectorAll("#hint-list li[data-hint-step]"));
var queryStatus = document.getElementById("query-status");
var resultContainer = document.getElementById("result-container");
var goalIdentityPill = document.getElementById("goal-identity");
var goalScorePill = document.getElementById("goal-score");
var goalExplanationPill = document.getElementById("goal-explanation");
var goalSingleRowPill = document.getElementById("goal-single-row");
var goalFeedback = document.getElementById("goal-feedback");
var personalNote = document.getElementById("personal-note");
var personalNoteCloseBtn = document.getElementById("personal-note-close");
var sqlPromise = null;
var activeDb = null;
var cachedSchemaSql = null;
var cachedStudentDml = null;
var activeNrp = null;
var studentTarget = null;
var unlockedHintStep = 0;
function insertIntoSqlEditor(snippet) {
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
var pdmViewer = new PdmViewer(pdmCanvas, insertIntoSqlEditor);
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
  loginBtn.textContent = loading ? "Membuka..." : "Buka";
}
function computeStudentTarget(db, nrp) {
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
    penjelasan: String(row[3] ?? "").trim()
  };
}
function resetGoalUi(hidePersonalNote = true) {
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
function rowMatchesIdentity(row, target) {
  const targetNameLower = target.nama.toLowerCase();
  return row.some((cell) => {
    if (cell === null || cell === void 0) return false;
    const text = String(cell).trim();
    return text === target.nrp || text.toLowerCase() === targetNameLower;
  });
}
function rowMatchesScore(row, target) {
  if (!Number.isFinite(target.nilaiAkhir)) return false;
  return row.some((cell) => {
    if (cell === null || cell === void 0 || cell === "") return false;
    const num = Number(cell);
    return Number.isFinite(num) && Math.abs(num - target.nilaiAkhir) <= 0.5;
  });
}
function rowMatchesExplanation(row, target) {
  if (!target.penjelasan) return false;
  return row.some((cell) => {
    if (cell === null || cell === void 0) return false;
    return String(cell).trim() === target.penjelasan;
  });
}
function evaluateQueryGoal(results) {
  if (!studentTarget || results.length === 0) {
    resetGoalUi(false);
    return;
  }
  const last = results[results.length - 1];
  if (last.values.length === 0) {
    resetGoalUi(false);
    return;
  }
  const studentRow = last.values.find((row) => rowMatchesIdentity(row, studentTarget));
  const checkRow = studentRow ?? (last.values.length === 1 ? last.values[0] : null);
  const hasIdentity = Boolean(studentRow);
  const hasScore = checkRow ? rowMatchesScore(checkRow, studentTarget) : false;
  const hasExplanation = checkRow ? rowMatchesExplanation(checkRow, studentTarget) : false;
  const hasSingleRow = last.values.length === 1 && (hasIdentity || hasExplanation);
  goalIdentityPill.classList.toggle("is-done", hasIdentity);
  goalScorePill.classList.toggle("is-done", hasScore);
  goalExplanationPill.classList.toggle("is-done", hasExplanation);
  goalSingleRowPill.classList.toggle("is-done", hasSingleRow);
  const doneCount = [
    hasIdentity,
    hasScore,
    hasExplanation,
    hasSingleRow
  ].filter(Boolean).length;
  if (doneCount === 4) {
    goalFeedback.textContent = "";
    goalFeedback.hidden = true;
    personalNote.hidden = false;
    return;
  }
  if (doneCount >= 1) {
    let hintMsg = "";
    if (!hasSingleRow && last.values.length > 1) {
      hintMsg = "Masih tampil lebih dari 1 baris. Kita butuh datamu sendiri! Bisa lihat HINT.";
    } else if (!hasIdentity) {
      hintMsg = "Kolom identitas (NRP atau nama) belum ikut ditampilkan. Bisa lihat HINT.";
    } else if (!hasScore) {
      hintMsg = "Nilai akhir hasil perhitungan belum ditampilkan atau perhitungannya belum sesuai. Bisa lihat HINT.";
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
async function initDatabase(schemaSql, studentDml, nrp, resetPdm = true) {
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
function renderResults(results, elapsedMs) {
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
  queryStatus.textContent = `${totalRows} baris (${elapsedMs.toFixed(1)} ms).`;
  queryStatus.className = "status-ok";
}
function runQuery() {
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
function updateHintDialogView() {
  const showConfirm = unlockedHintStep === 0;
  hintConfirmView.hidden = !showConfirm;
  hintContentView.hidden = showConfirm;
  hintItems.forEach((item, idx) => {
    item.hidden = idx + 1 > unlockedHintStep;
  });
  hintNextBtn.hidden = unlockedHintStep >= hintItems.length;
}
function lockWorkspace() {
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
loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearLoginError();
  const nrp = nrpInput.value.trim();
  const token = tokenInput.value.trim();
  if (!nrp || !token) {
    showLoginError("NRP dan token wajib diisi.");
    return;
  }
  if (!globalThis.crypto?.subtle) {
    showLoginError("WebCrypto tidak aktif di alamat ini. Buka melalui HTTPS atau http://localhost:8000.");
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
sqlInput.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    runQuery();
  }
});
