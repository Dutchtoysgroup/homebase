"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { FileSearch, Camera, Ellipsis, FileSpreadsheet, X } from "lucide-react";
import { Popover } from "@/components/database/Popover";
import type { DbSchema, Option } from "@/lib/db-model";
import { t } from "@/lib/teksten";

const ProductChecker = dynamic(() => import("../ProductChecker"));
const PhotoShots = dynamic(() => import("./PhotoShots"));
const ExcelCompare = dynamic(() => import("./ExcelCompare"));

export interface ToolProps {
  boardId: string; schema: DbSchema; locked: string[]; groups: Option[]; editable: boolean; reload: () => void;
}

export function BoardTools(props: ToolProps) {
  const [tool, open] = useState<"excel" | "shots" | "product" | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (tool) ref.current?.showModal(); }, [tool]);
  const canImport = props.editable && props.groups.length > 0;
  return <>
    <Popover label={t("hulpmiddel.meer")} triggerClassName="btn ghost small" width={255} trigger={<Ellipsis aria-hidden />}>
      {close => <div className="menu">
        {canImport && <button className="menu-item" onClick={() => { close(); open("excel"); }}><FileSpreadsheet />{t("excel.titel")}</button>}
        <button className="menu-item" onClick={() => { close(); open("shots"); }}><Camera />{t("foto.titel")}</button>
        <button className="menu-item" onClick={() => { close(); open("product"); }}><FileSearch />{t("product.titel")}</button>
      </div>}
    </Popover>
    {tool && <dialog ref={ref} className="mb-dialog mb-tool" aria-labelledby="tool-title" onClose={() => open(null)}>
      <header><h2 id="tool-title">{t(tool === "product" ? "product.titel" : tool === "shots" ? "foto.titel" : "excel.titel")}</h2><button className="icon-btn" aria-label={t("snel.sluit")} onClick={() => ref.current?.close()}><X /></button></header>
      {tool === "product" && <ProductChecker />}
      {tool === "shots" && <PhotoShots {...props} />}
      {tool === "excel" && <ExcelCompare {...props} />}
    </dialog>}
  </>;
}
