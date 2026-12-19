"use client";

import { useState } from "react";
import { readWorkbookAction, compareExcelAction, applyExcelAction } from "@/app/excel-compare";
import type { Sheet } from "@/lib/xlsx";
import type { Difference } from "@/lib/excel-compare";
import { excelFields } from "@/lib/excel-fields";
import { t } from "@/lib/teksten";
import type { ToolProps } from "./BoardTools";

export default function ExcelCompare({ boardId, schema, locked, groups, reload }: ToolProps) {
  const fields = excelFields(schema, locked);
  const [book, setBook] = useState<Sheet[]>([]);
  const [index, setIndex] = useState(0);
  const [map, setMap] = useState<string[]>([]);
  const [key, setKey] = useState("title");
  const [groupId, setGroup] = useState(groups[0]?.id ?? "");
  const [diff, setDiff] = useState<Difference[]>();
  const [choices, setChoices] = useState<string[]>([]);
  const [limit, setLimit] = useState(100);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const rows = book[index]?.rows ?? [];
  const mapping = map.flatMap((field, column) => field ? [{ field, column }] : []);
  const spec = { boardId, groupId, key, rows, mapping };
  const reset = () => { setDiff(undefined); setChoices([]); setMessage(""); setLimit(100); };
  const choose = (sheets: Sheet[], i: number) => {
    reset();
    setIndex(i);
    const assigned = new Set<string>();
    const next = sheets[i].rows[0].map(header => {
      const field = fields.find(f => f.name.toLowerCase() === String(header).trim().toLowerCase());
      if (!field || assigned.has(field.id)) return "";
      assigned.add(field.id);
      return field.id;
    });
    setMap(next);
    setKey(fields.find(f => f.key && assigned.has(f.id))?.id ?? "title");
  };
  async function load(file?: File) {
    setBook([]); reset();
    if (!file) return;
    if (file.size > 8 * 1024 ** 2) return setMessage(t("excel.limiet"));
    setBusy(true);
    try {
      const data = new FormData();
      data.set("file", file);
      const sheets = await readWorkbookAction(data);
      if (!sheets.length) return setMessage(t("excel.limiet"));
      setBook(sheets); choose(sheets, 0);
    } catch { setMessage(t("excel.limiet")); }
    finally { setBusy(false); }
  }
  async function run(apply: boolean) {
    setBusy(true);
    reset();
    try {
      if (apply) {
        const result = await applyExcelAction({ ...spec, choices });
        setMessage(t("excel.klaar", { aantal: result.applied, mislukt: result.failed.length }));
      }
      setDiff(await compareExcelAction(spec));
    } catch { setMessage(t(apply ? "excel.gewijzigd" : "excel.koppeling")); }
    finally { setBusy(false); if (apply) reload(); }
  }
  return <div className="pop-form" aria-busy={busy}>
    <p className="muted pop-note">{t("excel.uitleg")}</p>
    <input aria-label={t("excel.titel")} type="file" accept=".xlsx" disabled={busy} onChange={e => load(e.target.files?.[0])} />
    {book.length > 0 && !diff && !busy && <>
      <div className="tool-pair">
        <label>{t("excel.blad")}<select className="pop-input" value={index} onChange={e => choose(book, +e.target.value)}>
          {book.map((s, i) => <option key={i} value={i}>{s.name}</option>)}
        </select></label>
        <label>{t("excel.groep")}<select className="pop-input" value={groupId} onChange={e => setGroup(e.target.value)}>
          {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select></label>
      </div>
      <fieldset><legend>{t("excel.velden")}</legend>
        {rows[0].map((header, i) => <label className="tool-pair" key={i}>
          <span>{i + 1} · {header}</span>
          <select className="pop-input" value={map[i]} onChange={e => setMap(map.map((f, j) => i === j ? e.target.value : f))}>
            <option value="">{t("excel.overslaan")}</option>
            {fields.map(f => <option key={f.id} value={f.id} disabled={map.includes(f.id) && map[i] !== f.id}>{f.name}</option>)}
          </select>
        </label>)}
      </fieldset>
      <label>{t("excel.sleutel")}<select className="pop-input" value={key} onChange={e => setKey(e.target.value)}>
        {fields.filter(f => f.key).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select></label>
      {!map.includes(key) && <small className="muted">{t("excel.tip")}</small>}
      <button className="btn primary" disabled={!map.includes(key)} onClick={() => run(false)}>{t("excel.vergelijk")}</button>
    </>}
    {busy && <span role="status">{t("hulpmiddel.bezig")}</span>}
    {message && <strong role="status">{message}</strong>}
    {diff && <>
      <div className="tool-pair">
        <button className="btn ghost" onClick={reset}>{t("excel.terug")}</button>
        <button className="btn primary" disabled={!choices.length || busy} onClick={() => run(true)}>{t("excel.toepassen", { aantal: choices.length })}</button>
      </div>
      {!diff.length ? <p>{t("excel.gelijk")}</p> : <div className="tool-list">
        {diff.slice(0, limit).map(({ line, key, kind, field, before, after, id }, i) => <label className="row-check" key={i}>
          {id && <input type="checkbox" checked={choices.includes(id)} disabled={choices.length >= 200 && !choices.includes(id)}
            onChange={e => setChoices(e.target.checked ? [...choices, id] : choices.filter(c => c !== id))} />}
          <span><small>{t("excel.regel", { nummer: line })} · {key}</small><br />
            <strong>{kind === "new" ? t("excel.nieuw") : field}</strong>
            {kind === "changed" && <> · <del>{before || "—"}</del> → </>}{kind === "new" && " · "}{after}</span>
        </label>)}
        {diff.length > limit && <button className="btn ghost" onClick={() => setLimit(limit + 100)}>{t("hulpmiddel.verder")}</button>}
      </div>}
    </>}
  </div>;
}
