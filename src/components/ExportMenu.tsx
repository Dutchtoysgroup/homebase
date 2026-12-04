"use client";

import { useState } from "react";
import { Download, FileDown, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { Popover } from "./database/Popover";

/** Exporteren: afdrukken of PDF, Word, of Markdown; met of zonder subpagina's (handig voor je stageverslag). Een database of bord ook als Excel (R2). */
export function ExportMenu({ pageId, hasChildren, isDatabase = false }: { pageId: string; hasChildren: boolean; isDatabase?: boolean }) {
  const [sub, setSub] = useState(hasChildren);
  const href = (format: string) => `/api/export/${pageId}?format=${format}${sub ? "&sub=1" : ""}`;
  return (
    <Popover label="Exporteren" trigger={<><Download aria-hidden /> <span className="btn-label">Exporteren</span></>} triggerClassName="btn ghost" width={260}>
      <div className="menu export-menu">
        {isDatabase && (
          <a className="menu-item" href={`/api/export/${pageId}?format=xlsx`} download>
            <FileSpreadsheet aria-hidden /> Excel (.xlsx), alle items
          </a>
        )}
        <a className="menu-item" href={href("pdf")} target="_blank" rel="noreferrer">
          <Printer aria-hidden /> Afdrukken of PDF
        </a>
        <a className="menu-item" href={href("doc")} download>
          <FileDown aria-hidden /> Word (.doc)
        </a>
        <a className="menu-item" href={href("md")} download>
          <FileText aria-hidden /> Markdown (.md)
        </a>
        {hasChildren && (
          <label className="row-check export-sub">
            <input type="checkbox" checked={sub} onChange={(e) => setSub(e.target.checked)} /> Met alle subpagina&apos;s
          </label>
        )}
      </div>
    </Popover>
  );
}
