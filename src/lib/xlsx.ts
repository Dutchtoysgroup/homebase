import { deflateRawSync, inflateRawSync } from "node:zlib";

/**
 * Excel (.xlsx) lezen en schrijven, zonder extra pakket. Een xlsx is een zip met XML. Lezen: de bladen met hun cellen
 * als tekst of getal (datums als Excel-getal of tekst, zoals Monday ze zet). Schrijven: één of meer bladen met tekst,
 * getallen en een vette kopregel. Genoeg voor de import uit Monday (R3) en de export van een bord (R2).
 */

// ---------------------------------------------------------------------------------------------
// Zip
// ---------------------------------------------------------------------------------------------

const MAX_ENTRY = 200 * 1024 * 1024;

let crcTable: Uint32Array | null = null;
function crc32(buf: Buffer): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export class ZipError extends Error {}

/** De bestanden in een zip (naam → inhoud). Leest de centrale map, zodat ook zips met data descriptors werken. */
export function readZip(buf: Buffer, opts: { maxTotal?: number; only?: (name: string) => boolean } = {}): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError("Dit is geen geldig zip- of Excel-bestand.");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new ZipError("Het zip-bestand is beschadigd.");
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/") || (opts.only && !opts.only(name))) continue;
    if (size > MAX_ENTRY) throw new ZipError(`Het bestand ${name} in de zip is te groot.`);
    total += size;
    if (opts.maxTotal && total > opts.maxTotal) throw new ZipError("De zip is uitgepakt te groot.");
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new ZipError("Het zip-bestand is beschadigd.");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + compSize);
    if (method === 0) out.set(name, Buffer.from(data));
    else if (method === 8) out.set(name, inflateRawSync(data, { maxOutputLength: Math.max(size, 1) }));
    else throw new ZipError(`Onbekende compressie in ${name}.`);
  }
  return out;
}

/** Een zip maken (deflate). */
export function writeZip(files: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const comp = deflateRawSync(f.data);
    const crc = crc32(f.data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6); // utf-8 namen
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(0, 10); // tijd en datum
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(comp.length, 18);
    head.writeUInt32LE(f.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(0, 28);
    locals.push(head, name, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(0, 12);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20);
    c.writeUInt32LE(f.data.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + comp.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

// ---------------------------------------------------------------------------------------------
// Excel lezen
// ---------------------------------------------------------------------------------------------

export type Cell = string | number | null;
export interface Sheet {
  name: string;
  rows: Cell[][];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

/** Alle tekst in <t>-elementen (ook rich text met meerdere runs). */
function textOf(xml: string): string {
  let out = "";
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) out += unescapeXml(m[1] ?? "");
  return out;
}

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.toUpperCase().charCodeAt(0) - 64);
  return n - 1;
}

function attr(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
}

/** De bladen van een xlsx, met de cellen als tekst of getal. Lege rijen blijven lege rijen (Monday gebruikt ze als scheiding). */
export function readXlsx(buf: Buffer, limit?: { rows: number; columns: number; bytes: number; message: string }): Sheet[] {
  const zip = readZip(buf, { maxTotal: limit?.bytes ?? 300 * 1024 * 1024, only: (n) => (n.startsWith("xl/") && n.endsWith(".xml")) || n.endsWith(".rels") });
  const str = (n: string) => zip.get(n)?.toString("utf8");
  const workbook = str("xl/workbook.xml");
  if (!workbook) throw new ZipError("Dit is geen Excel-bestand (.xlsx).");
  const shared: string[] = [];
  const sst = str("xl/sharedStrings.xml");
  if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]!));

  const rels = new Map<string, string>();
  for (const m of (str("xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\b[^>]*>/g)) {
    const idv = attr(m[0], "Id");
    const target = attr(m[0], "Target");
    if (idv && target) rels.set(idv, target.replace(/^\/?xl\//, "").replace(/^\//, ""));
  }

  const sheets: Sheet[] = [];
  let i = 0;
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    i++;
    const name = unescapeXml(attr(m[0], "name") ?? `Blad${i}`);
    const rid = attr(m[0], "r:id");
    const target = (rid && rels.get(rid)) || `worksheets/sheet${i}.xml`;
    const xml = str(`xl/${target}`);
    if (!xml) continue;
    const rows: Cell[][] = [];
    for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rowNum = Number(attr(`<row ${r[1]}`, "r")) || rows.length + 1;
      if (!Number.isInteger(rowNum) || rowNum > (limit?.rows ?? 1048576) || rows.length >= (limit?.rows ?? 1048576)) throw new ZipError(limit?.message ?? "XLSX");
      const row: Cell[] = [];
      for (const c of (r[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = `<c ${c[1]}`;
        const ref = attr(tag, "r");
        const at = ref ? colIndex(ref) : row.length;
        if (!Number.isInteger(at) || at < 0 || at >= (limit?.columns ?? 16384)) throw new ZipError(limit?.message ?? "XLSX");
        const type = attr(tag, "t");
        const body = c[2] ?? "";
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let value: Cell = null;
        if (type === "s") value = v !== undefined ? (shared[Number(v)] ?? "") : null;
        else if (type === "inlineStr") value = textOf(body);
        else if (type === "str" || type === "e") value = v !== undefined ? unescapeXml(v) : null;
        else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
        else if (v !== undefined) value = Number.isFinite(Number(v)) ? Number(v) : unescapeXml(v);
        if (value === "") value = null;
        while (row.length < at) row.push(null);
        row[at] = value;
      }
      while (rows.length < rowNum - 1) rows.push([]);
      rows.push(row);
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

/** Een Excel-datum (dagen sinds 30-12-1899) als JJJJ-MM-DD, met tijd als die erin zit. */
export function excelDate(n: number): string {
  const ms = Math.round((n - 25569) * 86400000);
  const d = new Date(ms);
  const day = d.toISOString().slice(0, 10);
  const frac = n - Math.floor(n);
  return frac > 0.0001 ? `${day}T${d.toISOString().slice(11, 16)}` : day;
}

// ---------------------------------------------------------------------------------------------
// Excel schrijven
// ---------------------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

function colName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export interface OutSheet {
  name: string;
  rows: Cell[][];
  /** Rijnummers (0-based) die vet moeten (kopregels en groepnamen). */
  bold?: number[];
  /** Kolombreedtes in tekens. */
  widths?: number[];
}

/** Een xlsx met tekst en getallen; kopregels vet. Bladnamen worden ingekort tot de 31 tekens die Excel toestaat. */
export function writeXlsx(sheets: OutSheet[]): Buffer {
  const names = new Set<string>();
  const safeName = (n: string) => {
    let base = n.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Blad";
    for (let i = 2; names.has(base.toLowerCase()); i++) base = `${base.slice(0, 27)} (${i})`;
    names.add(base.toLowerCase());
    return base;
  };
  const sheetNames = sheets.map((s) => safeName(s.name));
  const files: { name: string; data: Buffer }[] = [];
  const add = (name: string, xml: string) => files.push({ name, data: Buffer.from(xml, "utf8") });
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  add(
    "[Content_Types].xml",
    head +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
      "</Types>",
  );
  add("_rels/.rels", head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  add(
    "xl/workbook.xml",
    head +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      sheetNames.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
      "</sheets></workbook>",
  );
  add(
    "xl/_rels/workbook.xml.rels",
    head +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  add(
    "xl/styles.xml",
    head +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  );
  sheets.forEach((s, si) => {
    const bold = new Set(s.bold ?? []);
    const cols = s.widths?.length ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(4, Math.min(80, w))}" customWidth="1"/>`).join("")}</cols>` : "";
    const rows = s.rows
      .map((row, ri) => {
        const style = bold.has(ri) ? ' s="1"' : "";
        const cells = row
          .map((v, ci) => {
            if (v === null || v === "") return "";
            const ref = `${colName(ci)}${ri + 1}`;
            if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${style}><v>${v}</v></c>`;
            return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${esc(String(v)).slice(0, 32_000)}</t></is></c>`;
          })
          .join("");
        return `<row r="${ri + 1}">${cells}</row>`;
      })
      .join("");
    add(`xl/worksheets/sheet${si + 1}.xml`, head + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${rows}</sheetData></worksheet>`);
  });
  return writeZip(files);
}
