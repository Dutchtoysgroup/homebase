import "server-only";
import { getPageAccess, childPages, type CurrentUser } from "./access";
import { getDatabaseForExport } from "./databases";
import { computeRows } from "./db-compute";
import { TIME_ZONE } from "./automation-model";
import { readableProps } from "./api/props";

/**
 * Een pagina exporteren (bijvoorbeeld je stageverslag of logboek): als afdrukbare pagina (PDF via de browser), als
 * Word-bestand of als Markdown, eventueel met alle subpagina's erbij. Alleen wat je zelf mag lezen.
 */

export interface ExportSection {
  id: string;
  title: string;
  depth: number;
  html: string;
  markdown: string;
}

const MAX_PAGES = 60;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const text = (v: unknown): string => (v === null || v === undefined ? "" : Array.isArray(v) ? v.map(text).filter(Boolean).join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Gevaarlijke links en attributen eruit (de inhoud komt van gebruikers). */
function clean(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son\w+="[^"]*"/gi, "")
    .replace(/(href|src)="\s*(javascript|data|vbscript):[^"]*"/gi, '$1="#"');
}

async function section(user: CurrentUser, pageId: string, depth: number): Promise<ExportSection> {
  const { readContent } = await import("./api/content");
  const access = await getPageAccess(user, pageId);
  const title = access.page.title || "Naamloos";
  if (access.page.kind === "database") {
    const data = await getDatabaseForExport(user, pageId);
    // Op de server in Nederlandse tijd (de server draait in UTC): today(), now() en gemaakt/bewerkt om.
    const ctx = { people: Object.fromEntries(data.people.map((p) => [p.id, p.name])), related: data.related, timeZone: TIME_ZONE };
    const { rows } = computeRows(data.rows, data.schema, ctx);
    const cols = data.schema.properties.slice(0, 8);
    const table = rows.map((r) => ({ title: r.title || "Naamloos", values: readableProps(data.schema, r.props, ctx) }));
    const html = `<table><thead><tr><th>Naam</th>${cols.map((c) => `<th>${esc(c.name)}</th>`).join("")}</tr></thead><tbody>${table
      .map((r) => `<tr><td>${esc(r.title)}</td>${cols.map((c) => `<td>${esc(text(r.values[c.name]))}</td>`).join("")}</tr>`)
      .join("")}</tbody></table>`;
    const markdown = [`| Naam | ${cols.map((c) => c.name).join(" | ")} |`, `|${" --- |".repeat(cols.length + 1)}`, ...table.map((r) => `| ${r.title} | ${cols.map((c) => text(r.values[c.name]).replace(/\|/g, "/")).join(" | ")} |`)].join("\n");
    return { id: pageId, title, depth, html, markdown };
  }
  const blocks = (await readContent(user, pageId, "blocks")) as { blocks: unknown[] };
  const { editor } = await import("./api/content");
  const ed = await editor();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const html = clean(await ed.blocksToHTMLLossy(blocks.blocks as any));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markdown = await ed.blocksToMarkdownLossy(blocks.blocks as any);
  return { id: pageId, title, depth, html, markdown };
}

export async function buildExport(user: CurrentUser, pageId: string, opts: { subpages: boolean }): Promise<{ title: string; sections: ExportSection[]; truncated: boolean }> {
  const sections: ExportSection[] = [];
  let truncated = false;
  const visit = async (id: string, depth: number) => {
    if (sections.length >= MAX_PAGES) return void (truncated = true);
    sections.push(await section(user, id, depth));
    if (!opts.subpages) return;
    for (const c of await childPages(id)) {
      const ok = await getPageAccess(user, c.id).then(() => true, () => false);
      if (ok) await visit(c.id, depth + 1);
    }
  };
  await visit(pageId, 0);
  return { title: sections[0]?.title ?? "Export", sections, truncated };
}

const PRINT_CSS = `
  body { font: 11pt/1.55 -apple-system, "Segoe UI", Calibri, Arial, sans-serif; color: #161616; max-width: 760px; margin: 32px auto; padding: 0 24px; }
  h1 { font-size: 22pt; margin: 0 0 6pt; } h2 { font-size: 15pt; } h3 { font-size: 12.5pt; }
  .meta { color: #5f625c; font-size: 9.5pt; margin-bottom: 18pt; }
  section { margin-top: 24pt; } section.sub { page-break-before: always; }
  table { border-collapse: collapse; width: 100%; font-size: 9.5pt; margin: 6pt 0; } th, td { border: 1px solid #ccc; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { background: #f2f4ee; } img { max-width: 100%; } blockquote { border-left: 3px solid #ccc; margin-left: 0; padding-left: 10px; color: #555; }
  pre { background: #f4f4f4; padding: 8px; white-space: pre-wrap; }
  @media print { body { margin: 0 auto; } .no-print { display: none; } }
`;

/** Eén HTML-document: om af te drukken (PDF) of als .doc te openen in Word. */
export function exportHtml(exp: { title: string; sections: ExportSection[]; truncated: boolean }, opts: { author: string; printButton?: boolean }): string {
  const date = new Date().toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "long", year: "numeric" });
  const body = exp.sections
    .map((s, i) => {
      const level = Math.min(1 + s.depth, 3);
      const heading = i === 0 ? "" : `<h${level}>${esc(s.title)}</h${level}>`;
      return `<section class="${i > 0 && s.depth === 1 ? "sub" : ""}">${heading}${s.html}</section>`;
    })
    .join("\n");
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>${esc(exp.title)}</title><style>${PRINT_CSS}</style></head><body>
${opts.printButton ? `<p class="no-print"><button onclick="window.print()" style="font:inherit;padding:8px 14px;border-radius:8px;border:1px solid #ccc;background:#568100;color:#fff;cursor:pointer">Afdrukken of opslaan als PDF</button></p>` : ""}
<h1>${esc(exp.title)}</h1>
<p class="meta">${esc(opts.author)} · ${esc(date)}${exp.sections.length > 1 ? ` · ${exp.sections.length} pagina's` : ""}${exp.truncated ? ` (eerste ${MAX_PAGES})` : ""}</p>
${body}
</body></html>`;
}

export function exportMarkdown(exp: { title: string; sections: ExportSection[] }): string {
  return exp.sections.map((s, i) => `${i === 0 ? "# " : "#".repeat(Math.min(2 + s.depth - 1, 4)) + " "}${s.title}\n\n${s.markdown}`).join("\n\n");
}
