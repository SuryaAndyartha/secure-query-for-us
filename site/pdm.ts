// Renderer PDM (Physical Data Model) dinamis & interaktif berbasis SVG.
// Membaca struktur tabel, kolom, PK, FK, dan UNIQUE langsung dari database SQLite aktif.

export interface SqlJsQueryResult {
  columns: string[];
  values: unknown[][];
}

export interface SqlJsDatabase {
  run(sql: string): SqlJsDatabase;
  exec(sql: string): SqlJsQueryResult[];
  close(): void;
}

interface ColumnInfo {
  name: string;
  type: string;
  notNull: boolean;
  isPk: boolean;
  isFk: boolean;
  isUnique: boolean;
}

interface TableInfo {
  name: string;
  columns: ColumnInfo[];
}

interface RelationInfo {
  id: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  isOneToOne: boolean;
  fromNotNull: boolean;
}

interface BoxPosition {
  x: number;
  y: number;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const TABLE_WIDTH = 228;
const HEADER_HEIGHT = 32;
const ROW_HEIGHT = 25;
const TABLE_BOTTOM_PAD = 6;

// Tata letak default lurus & rapi sesuai struktur relasi 5 tabel:
// Kiri (atas -> bawah): penilaian -> mahasiswa -> evaluasi
// Kanan (sejajar):      soal (sejajar penilaian), asdos (sejajar evaluasi)
const DEFAULT_POSITIONS: Record<string, BoxPosition> = {
  penilaian: { x: 24, y: 24 },
  soal: { x: 316, y: 24 },
  mahasiswa: { x: 24, y: 214 },
  evaluasi: { x: 24, y: 379 },
  asdos: { x: 316, y: 392 },
};

// Label tipe data bergaya SQL standar kampus (hanya untuk tampilan PDM,
// tidak mengubah struktur atau perilaku SQLite di belakang layar).
const DISPLAY_TYPE_OVERRIDES: Record<string, string> = {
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
  "evaluasi.penjelasan": "VARCHAR(500)",
};

function formatDisplayType(tableName: string, colName: string, sqliteType: string): string {
  const override = DISPLAY_TYPE_OVERRIDES[`${tableName}.${colName}`];
  if (override) return override;

  const upper = sqliteType.toUpperCase();
  if (upper === "INTEGER") return "INT";
  if (upper === "REAL") return "DECIMAL";
  if (upper === "TEXT") return "VARCHAR";
  return upper;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function readSchemaFromDb(db: SqlJsDatabase): {
  tables: TableInfo[];
  relations: RelationInfo[];
} {
  const tableRes = db.exec(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid;",
  );
  const tableNames = (tableRes[0]?.values ?? []).map((row) => String(row[0]));

  const tables: TableInfo[] = [];
  const relations: RelationInfo[] = [];

  for (const tableName of tableNames) {
    // 1. Baca kolom UNIQUE tunggal (untuk bedakan relasi 1:1 vs 1:N)
    const uniqueSingleCols = new Set<string>();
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

    // 2. Baca kolom tabel lebih dulu agar tahu status NOT NULL pada kolom FK
    const colRes = db.exec(`PRAGMA table_info(${quoteIdent(tableName)});`);
    const notNullCols = new Set<string>();
    const rawCols = (colRes[0]?.values ?? []).map((row) => {
      const name = String(row[1]);
      const type = String(row[2] || "").toUpperCase();
      const notNull = Number(row[3]) === 1;
      const isPk = Number(row[5]) > 0;
      if (notNull || isPk) notNullCols.add(name);
      return { name, type, notNull, isPk };
    });

    // 3. Baca foreign keys
    const fkCols = new Set<string>();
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
        fromNotNull: notNullCols.has(fromColumn),
      });
    }

    const columns: ColumnInfo[] = rawCols.map((c) => ({
      ...c,
      isFk: fkCols.has(c.name),
      isUnique: uniqueSingleCols.has(c.name),
    }));

    tables.push({ name: tableName, columns });
  }

  return { tables, relations };
}

export class PdmViewer {
  private container: HTMLElement;
  private onInsert: (text: string) => void;

  private svg: SVGSVGElement;
  private viewportGroup: SVGGElement;
  private edgesLayer: SVGGElement;
  private tablesLayer: SVGGElement;
  private tooltipGroup: SVGGElement;
  private tooltipBg: SVGRectElement;
  private tooltipText: SVGTextElement;
  private feedbackTimer: number | null = null;

  private tables: TableInfo[] = [];
  private relations: RelationInfo[] = [];
  private positions = new Map<string, BoxPosition>();
  private tableGroups = new Map<string, SVGGElement>();
  private edgeGroups = new Map<string, SVGGElement>();

  // State pan & zoom
  private panX = 0;
  private panY = 0;
  private scale = 0.92;

  // State drag
  private draggingTable: {
    name: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null = null;

  private panning: {
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
  } | null = null;

  constructor(container: HTMLElement, onInsert: (text: string) => void) {
    this.container = container;
    this.onInsert = onInsert;

    this.svg = svgEl("svg", { class: "pdm-svg" });
    this.viewportGroup = svgEl("g", { class: "pdm-viewport" });
    this.edgesLayer = svgEl("g", { class: "pdm-edges" });
    this.tablesLayer = svgEl("g", { class: "pdm-tables" });

    // Popup tooltip SVG (muncul instan saat hover tabel/kolom, 100% aman CSP)
    this.tooltipGroup = svgEl("g", { class: "pdm-tooltip is-hidden" });
    this.tooltipBg = svgEl("rect", {
      class: "pdm-tooltip-bg",
      x: 0,
      y: 0,
      width: 100,
      height: 24,
      rx: 6,
      ry: 6,
    });
    this.tooltipText = svgEl("text", {
      class: "pdm-tooltip-text",
      x: 9,
      y: 16,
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

  public renderFromDb(db: SqlJsDatabase, resetPositions = false): void {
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
          this.positions.set(table.name, { ...preset });
        } else {
          this.positions.set(table.name, {
            x: 304,
            y: 214 + extraIdx * 150,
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

  public clear(): void {
    this.hideTooltip();
    this.tables = [];
    this.relations = [];
    this.positions.clear();
    this.tableGroups.clear();
    this.edgeGroups.clear();
    this.edgesLayer.replaceChildren();
    this.tablesLayer.replaceChildren();
  }

  public zoomBy(factor: number): void {
    this.scale = Math.min(1.8, Math.max(0.55, this.scale * factor));
    this.applyTransform();
  }

  public resetView(): void {
    for (const table of this.tables) {
      const preset = DEFAULT_POSITIONS[table.name];
      if (preset) {
        this.positions.set(table.name, { ...preset });
      }
    }
    this.panX = 0;
    this.panY = 0;
    this.scale = 0.92;
    this.applyTransform();
    this.updateTableTransforms();
    this.drawEdges();
  }

  private applyTransform(): void {
    this.viewportGroup.setAttribute(
      "transform",
      `translate(${this.panX}, ${this.panY}) scale(${this.scale})`,
    );
  }

  private showTooltip(label: string, x: number, y: number, isFeedback = false): void {
    if (this.feedbackTimer !== null && !isFeedback) {
      return;
    }
    this.tooltipText.textContent = label;
    this.tooltipGroup.classList.remove("is-hidden");
    this.tooltipGroup.classList.toggle("is-feedback", isFeedback);

    // Hitung lebar teks agar kotak pas
    const bbox = this.tooltipText.getBBox();
    const width = Math.ceil(bbox.width) + 18;
    const height = 24;
    this.tooltipBg.setAttribute("width", String(width));
    this.tooltipBg.setAttribute("height", String(height));

    const tx = Math.max(4, Math.round(x - width / 2));
    const ty = Math.round(y - height - 6);
    this.tooltipGroup.setAttribute("transform", `translate(${tx}, ${ty})`);
  }

  private showInsertedFeedback(snippet: string, x: number, y: number): void {
    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
    }
    this.showTooltip(`✓ "${snippet}" ditambahkan`, x, y, true);
    this.feedbackTimer = window.setTimeout(() => {
      this.feedbackTimer = null;
      this.hideTooltip();
    }, 800);
  }

  private hideTooltip(): void {
    if (this.feedbackTimer !== null) return;
    this.tooltipGroup.classList.add("is-hidden");
    this.tooltipGroup.classList.remove("is-feedback");
  }

  private tableHeight(table: TableInfo): number {
    return HEADER_HEIGHT + table.columns.length * ROW_HEIGHT + TABLE_BOTTOM_PAD;
  }

  private drawAll(): void {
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

  private createTableNode(table: TableInfo): SVGGElement {
    const pos = this.positions.get(table.name) ?? { x: 20, y: 20 };
    const height = this.tableHeight(table);

    const g = svgEl("g", {
      class: "pdm-table",
      transform: `translate(${pos.x}, ${pos.y})`,
      "data-table": table.name,
    });

    g.appendChild(
      svgEl("rect", {
        class: "pdm-table-bg",
        x: 0,
        y: 0,
        width: TABLE_WIDTH,
        height,
        rx: 8,
        ry: 8,
      }),
    );

    // Header tabel (drag untuk geser, klik untuk sisip nama tabel)
    const headerGroup = svgEl("g", { class: "pdm-table-header" });
    headerGroup.appendChild(
      svgEl("rect", {
        class: "pdm-header-bg",
        x: 0,
        y: 0,
        width: TABLE_WIDTH,
        height: HEADER_HEIGHT,
        rx: 8,
        ry: 8,
      }),
    );
    headerGroup.appendChild(
      svgEl("rect", {
        class: "pdm-header-bg",
        x: 0,
        y: HEADER_HEIGHT - 8,
        width: TABLE_WIDTH,
        height: 8,
      }),
    );

    const title = svgEl("text", {
      class: "pdm-table-title",
      x: 12,
      y: 21,
    });
    title.textContent = table.name;
    headerGroup.appendChild(title);

    headerGroup.addEventListener("mouseenter", () => {
      if (this.draggingTable) return;
      const p = this.positions.get(table.name) ?? { x: 0, y: 0 };
      this.showTooltip(`Tambahkan "${table.name}" ke query`, p.x + TABLE_WIDTH / 2, p.y);
    });
    headerGroup.addEventListener("mouseleave", () => {
      this.hideTooltip();
    });

    headerGroup.addEventListener("pointerdown", (e: PointerEvent) => {
      e.stopPropagation();
      this.hideTooltip();
      const current = this.positions.get(table.name) ?? { x: 0, y: 0 };
      this.draggingTable = {
        name: table.name,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: current.x,
        origY: current.y,
        moved: false,
      };
      this.tablesLayer.appendChild(g);
      this.svg.setPointerCapture(e.pointerId);
    });

    g.appendChild(headerGroup);

    // Daftar kolom
    table.columns.forEach((col, index) => {
      const rowY = HEADER_HEIGHT + index * ROW_HEIGHT;
      const rowGroup = svgEl("g", {
        class: "pdm-col-row",
        "data-col": col.name,
      });

      rowGroup.appendChild(
        svgEl("rect", {
          class: "pdm-col-bg",
          x: 1,
          y: rowY,
          width: TABLE_WIDTH - 2,
          height: ROW_HEIGHT,
        }),
      );

      const badgeLabel = col.isPk && col.isFk
        ? "PF"
        : col.isPk
        ? "PK"
        : col.isFk
        ? "FK"
        : "";

      if (badgeLabel) {
        const badgeClass = col.isPk ? "pdm-badge-pk" : "pdm-badge-fk";
        const badge = svgEl("text", {
          class: `pdm-badge ${badgeClass}`,
          x: 10,
          y: rowY + 17,
        });
        badge.textContent = badgeLabel;
        rowGroup.appendChild(badge);
      }

      const nameText = svgEl("text", {
        class: col.isPk ? "pdm-col-name pdm-col-pk" : "pdm-col-name",
        x: 34,
        y: rowY + 17,
      });
      nameText.textContent = col.name;
      rowGroup.appendChild(nameText);

      const typeText = svgEl("text", {
        class: "pdm-col-type",
        x: TABLE_WIDTH - 10,
        y: rowY + 17,
        "text-anchor": "end",
      });
      typeText.textContent = formatDisplayType(table.name, col.name, col.type);
      rowGroup.appendChild(typeText);

      // Hover kolom -> tampilkan popup instan "Tambahkan ke query" + sorot relasi jika FK
      rowGroup.addEventListener("mouseenter", () => {
        if (this.draggingTable) return;
        const p = this.positions.get(table.name) ?? { x: 0, y: 0 };
        this.showTooltip(
          `Tambahkan "${table.name}.${col.name}" ke query`,
          p.x + TABLE_WIDTH / 2,
          p.y + rowY,
        );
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

      // Klik kolom -> sisipkan tabel.kolom ke editor SQL
      rowGroup.addEventListener("pointerdown", (e: PointerEvent) => {
        // Cegah kanvas memulai pan saat user mengklik kolom
        e.stopPropagation();
      });

      rowGroup.addEventListener("click", (e: MouseEvent) => {
        e.stopPropagation();
        const snippet = `${table.name}.${col.name}`;
        this.onInsert(snippet);
        const p = this.positions.get(table.name) ?? { x: 0, y: 0 };
        this.showInsertedFeedback(snippet, p.x + TABLE_WIDTH / 2, p.y + rowY);
      });

      g.appendChild(rowGroup);
    });

    // Hover tabel -> sorot semua relasi yang terhubung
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
  private appendCardinalitySymbol(
    edgeGroup: SVGGElement,
    bx: number,
    by: number,
    ux: number,
    uy: number,
    isMany: boolean,
    isMandatory: boolean,
  ): void {
    // Vektor tegak lurus garis
    const px = -uy;
    const py = ux;

    if (isMany) {
      // Kaki gagak (3 cabang menempel ke tepi kotak)
      const baseX = bx + ux * 12;
      const baseY = by + uy * 12;
      const w = 7;
      edgeGroup.appendChild(
        svgEl("path", {
          class: "pdm-edge-marker",
          d: `M ${baseX} ${baseY} L ${bx + px * w} ${by + py * w} M ${baseX} ${baseY} L ${bx - px * w} ${by - py * w}`,
        }),
      );

      // Partisipasi minimal di belakang kaki gagak: 1 = garis "|", 0 = lingkaran "o"
      const minOffset = 16;
      if (isMandatory) {
        edgeGroup.appendChild(
          svgEl("line", {
            class: "pdm-edge-marker",
            x1: bx + ux * minOffset + px * w,
            y1: by + uy * minOffset + py * w,
            x2: bx + ux * minOffset - px * w,
            y2: by + uy * minOffset - py * w,
          }),
        );
      } else {
        edgeGroup.appendChild(
          svgEl("circle", {
            class: "pdm-edge-circle",
            cx: bx + ux * (minOffset + 2),
            cy: by + uy * (minOffset + 2),
            r: 4,
          }),
        );
      }
    } else if (isMandatory) {
      // Konvensi kampus: kardinalitas 1 & partisipasi 1 cukup 1 garis tegak "|"
      const d = 10;
      const w = 7;
      edgeGroup.appendChild(
        svgEl("line", {
          class: "pdm-edge-marker",
          x1: bx + ux * d + px * w,
          y1: by + uy * d + py * w,
          x2: bx + ux * d - px * w,
          y2: by + uy * d - py * w,
        }),
      );
    } else {
      // Opsional satu (0..1): 1 garis tegak "|" + lingkaran "o"
      const w = 7;
      const dLine = 8;
      edgeGroup.appendChild(
        svgEl("line", {
          class: "pdm-edge-marker",
          x1: bx + ux * dLine + px * w,
          y1: by + uy * dLine + py * w,
          x2: bx + ux * dLine - px * w,
          y2: by + uy * dLine - py * w,
        }),
      );
      edgeGroup.appendChild(
        svgEl("circle", {
          class: "pdm-edge-circle",
          cx: bx + ux * 16,
          cy: by + uy * 16,
          r: 4,
        }),
      );
    }
  }

  private drawEdges(): void {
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

      let x1: number;
      let y1: number;
      let x2: number;
      let y2: number;
      let u1x: number;
      let u1y: number;
      let u2x: number;
      let u2y: number;
      let pathData: string;

      // Pilih sisi tengah-tengah kotak (horizontal vs vertikal) dan gambar garis lurus / siku-siku
      if (Math.abs(dx) >= Math.abs(dy)) {
        // Koneksi horizontal: tengah kanan <-> tengah kiri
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
        // Koneksi vertikal: tengah bawah <-> tengah atas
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
        "data-rel": rel.id,
      });

      edgeGroup.appendChild(
        svgEl("path", {
          class: "pdm-edge-hit",
          d: pathData,
        }),
      );

      edgeGroup.appendChild(
        svgEl("path", {
          class: "pdm-edge-line",
          d: pathData,
        }),
      );

      // Ujung Child (sisi FK): Many (crow's foot) atau One (jika UNIQUE), minimal 1 (atau 0 jika nullable)
      this.appendCardinalitySymbol(
        edgeGroup,
        x1,
        y1,
        u1x,
        u1y,
        !rel.isOneToOne,
        rel.fromNotNull,
      );

      // Ujung Parent (sisi PK): selalu maksimal 1, minimal 1 jika FK NOT NULL (atau 0 jika FK nullable)
      this.appendCardinalitySymbol(
        edgeGroup,
        x2,
        y2,
        u2x,
        u2y,
        false,
        rel.fromNotNull,
      );

      edgeGroup.addEventListener("mouseenter", () => {
        this.highlightRelation(rel);
        const midX = (x1 + x2) / 2;
        const midY = Math.min(y1, y2);
        const card = rel.isOneToOne ? "1 : 1" : "N : 1";
        this.showTooltip(
          `${rel.fromTable}.${rel.fromColumn} → ${rel.toTable}.${rel.toColumn} (${card})`,
          midX,
          midY,
        );
      });
      edgeGroup.addEventListener("mouseleave", () => {
        this.clearHighlight();
        this.hideTooltip();
      });

      this.edgeGroups.set(rel.id, edgeGroup);
      this.edgesLayer.appendChild(edgeGroup);
    }
  }

  private updateTableTransforms(): void {
    for (const [name, g] of this.tableGroups) {
      const pos = this.positions.get(name);
      if (pos) {
        g.setAttribute("transform", `translate(${pos.x}, ${pos.y})`);
      }
    }
  }

  private highlightByTable(tableName: string): void {
    const activeTables = new Set<string>([tableName]);
    const activeEdges = new Set<string>();

    for (const rel of this.relations) {
      if (rel.fromTable === tableName || rel.toTable === tableName) {
        activeEdges.add(rel.id);
        activeTables.add(rel.fromTable);
        activeTables.add(rel.toTable);
      }
    }
    this.applyHighlight(activeTables, activeEdges);
  }

  private highlightByColumn(tableName: string, colName: string): void {
    const matching = this.relations.filter(
      (r) => r.fromTable === tableName && r.fromColumn === colName,
    );
    if (matching.length === 0) return;

    const activeTables = new Set<string>([tableName]);
    const activeEdges = new Set<string>();
    for (const rel of matching) {
      activeEdges.add(rel.id);
      activeTables.add(rel.toTable);
    }
    this.applyHighlight(activeTables, activeEdges);
  }

  private highlightRelation(rel: RelationInfo): void {
    this.applyHighlight(
      new Set([rel.fromTable, rel.toTable]),
      new Set([rel.id]),
    );
  }

  private applyHighlight(
    activeTables: Set<string>,
    activeEdges: Set<string>,
  ): void {
    for (const [name, g] of this.tableGroups) {
      g.classList.toggle("is-active", activeTables.has(name));
      g.classList.toggle("is-dimmed", !activeTables.has(name));
    }
    for (const [id, g] of this.edgeGroups) {
      g.classList.toggle("is-active", activeEdges.has(id));
      g.classList.toggle("is-dimmed", !activeEdges.has(id));
    }
  }

  private clearHighlight(): void {
    for (const g of this.tableGroups.values()) {
      g.classList.remove("is-active", "is-dimmed");
    }
    for (const g of this.edgeGroups.values()) {
      g.classList.remove("is-active", "is-dimmed");
    }
  }

  private bindCanvasEvents(): void {
    this.svg.addEventListener("pointerdown", (e: PointerEvent) => {
      if (this.draggingTable) return;
      this.panning = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: this.panX,
        origPanY: this.panY,
      };
      this.svg.classList.add("is-panning");
      this.svg.setPointerCapture(e.pointerId);
    });

    this.svg.addEventListener("pointermove", (e: PointerEvent) => {
      if (this.draggingTable) {
        const dx = (e.clientX - this.draggingTable.startClientX) / this.scale;
        const dy = (e.clientY - this.draggingTable.startClientY) / this.scale;
        if (Math.hypot(dx, dy) > 3) {
          this.draggingTable.moved = true;
        }
        const nextPos = {
          x: Math.round(this.draggingTable.origX + dx),
          y: Math.round(this.draggingTable.origY + dy),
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

    const endPointer = (e: PointerEvent) => {
      if (this.draggingTable) {
        const dragged = this.draggingTable;
        this.draggingTable = null;
        if (!dragged.moved) {
          this.onInsert(dragged.name);
          const p = this.positions.get(dragged.name) ?? { x: 0, y: 0 };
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
}
